<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Rules\StrongPassword;
use Illuminate\Auth\Events\Verified;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Laravel\Sanctum\PersonalAccessToken;

class AuthController extends Controller
{
    public function register(Request $request): JsonResponse
    {
        $name = $request->input('name');
        if (is_string($name)) {
            $normalizedName = \Normalizer::normalize(trim($name), \Normalizer::FORM_C);
            if ($normalizedName !== false) {
                $request->merge(['name' => $normalizedName]);
            }
        }

        $email = $request->input('email');
        if (is_string($email)) {
            $request->merge(['email' => strtolower(trim($email))]);
        }

        $registrationName = $request->input('name');
        $personalNames = is_string($registrationName)
            ? preg_split('/[^\p{L}\p{M}\p{N}]+/u', $registrationName, -1, PREG_SPLIT_NO_EMPTY) ?: []
            : [];

        $validated = $request->validate([
            'name' => [
                'required',
                'string',
                'max:255',
                'regex:/\A(?=.*\p{L})[\p{L}\p{M}\p{N}\p{Zs}\p{P}]+\z/u',
            ],
            'email' => [
                'required',
                'string',
                'email',
                'max:255',
                'unique:users,email',
                Rule::notIn([config('admin.email')]),
            ],
            'phone' => ['nullable', 'string', 'regex:/^[0-9]{11}$/'],
            'password' => ['required', 'string', new StrongPassword(array_values(array_filter([
                $request->input('name'),
                $request->input('email'),
                $request->input('phone'),
            ], 'is_string')), $personalNames)],
        ], [
            'name.regex' => 'Name must contain valid characters.',
        ]);

        $user = User::create($validated);
        $user->sendEmailVerificationNotification();

        return response()->json([
            'message' => 'Account created. Verify your email address before signing in.',
        ], 201);
    }

    public function login(Request $request): JsonResponse
    {
        $email = $request->input('email');
        if (is_string($email)) {
            $request->merge(['email' => strtolower(trim($email))]);
        }

        $credentials = $request->validate([
            'email' => ['required', 'string', 'email', 'max:255'],
            'password' => ['required', 'string'],
        ], [
            'email.required' => 'Please enter a valid email address.',
            'email.email' => 'Please enter a valid email address.',
            'password.required' => 'Please complete all required fields.',
        ]);

        $attemptKey = $this->loginAttemptKey($credentials['email'], (string) $request->ip());
        $lockoutKey = $attemptKey.':lockout';
        $lockoutUntil = Cache::get($lockoutKey);

        if (is_int($lockoutUntil) && $lockoutUntil > now()->timestamp) {
            return $this->loginLockoutResponse($lockoutUntil - now()->timestamp);
        }

        if ($lockoutUntil !== null) {
            Cache::forget($lockoutKey);
        }

        $user = User::whereRaw('LOWER(email) = ?', [$credentials['email']])->first();

        if (
            ! $user
            || ! Hash::check($credentials['password'], $user->password)
        ) {
            $failedAttempts = RateLimiter::hit($attemptKey, 86400);
            $lockoutSeconds = $this->loginLockoutDuration($failedAttempts);

            if ($lockoutSeconds > 0) {
                $lockoutUntil = now()->addSeconds($lockoutSeconds)->timestamp;
                Cache::put($lockoutKey, $lockoutUntil, $lockoutSeconds);

                return $this->loginLockoutResponse($lockoutSeconds);
            }

            throw ValidationException::withMessages([
                'email' => ['Invalid login credentials. Please try again.'],
            ]);
        }

        RateLimiter::clear($attemptKey);
        Cache::forget($lockoutKey);

        abort_if(! $user->is_admin && $user->is_suspended, 403, 'This account has been suspended. Contact marketplace support.');

        if (! $user->hasVerifiedEmail()) {
            return response()->json([
                'message' => 'Please verify your email address before signing in.',
            ], 403);
        }

        return response()->json([
            'token' => $user->createToken($this->sessionTokenName($request))->plainTextToken,
            'user' => $this->userData($user),
        ]);
    }

    private function sessionTokenName(Request $request): string
    {
        $userAgent = preg_replace('/[\x00-\x1F\x7F]/u', ' ', (string) $request->userAgent());
        $userAgent = trim(mb_substr($userAgent ?: '', 0, 220));

        return $userAgent === '' ? 'buyer-web' : 'buyer-web: '.$userAgent;
    }

    private function loginAttemptKey(string $email, string $ipAddress): string
    {
        return 'auth:login:'.hash('sha256', strtolower(trim($email)).'|'.$ipAddress);
    }

    private function loginLockoutDuration(int $failedAttempts): int
    {
        return match (true) {
            $failedAttempts >= 8 => 900,
            $failedAttempts >= 6 => 300,
            $failedAttempts >= 4 => 60,
            $failedAttempts >= 3 => 30,
            default => 0,
        };
    }

    private function loginLockoutResponse(int $retryAfter): JsonResponse
    {
        return response()->json([
            'message' => "Too many incorrect password attempts. Please try again in {$retryAfter} seconds.",
            'retry_after' => $retryAfter,
        ], 429)->header('Retry-After', (string) $retryAfter);
    }

    public function resendEmailVerification(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'email' => ['required', 'string', 'email', 'max:255'],
        ]);
        $email = strtolower(trim($validated['email']));

        $user = User::whereRaw('LOWER(email) = ?', [$email])->first();
        if ($user && ! $user->hasVerifiedEmail()) {
            $user->sendEmailVerificationNotification();
        }

        return response()->json([
            'message' => 'If the account exists and is not yet verified, a verification email has been sent.',
        ]);
    }

    public function verifyEmail(Request $request, int $id, string $hash)
    {
        if (! $request->hasValidSignature()) {
            $expires = $request->query('expires');
            $status = is_numeric($expires) && (int) $expires < now()->timestamp
                ? 'expired'
                : 'invalid';

            return $this->verificationRedirect($status);
        }

        $user = User::find($id);
        if (! $user || ! hash_equals(sha1($user->getEmailForVerification()), $hash)) {
            return $this->verificationRedirect('invalid');
        }

        if ($user->hasVerifiedEmail()) {
            return $this->verificationRedirect('already-verified');
        }

        $user->markEmailAsVerified();
        event(new Verified($user));

        return $this->verificationRedirect('verified');
    }

    public function sendPasswordResetLink(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'email' => ['required', 'string', 'email', 'max:255'],
        ]);

        Password::sendResetLink([
            'email' => strtolower(trim($validated['email'])),
        ]);

        return response()->json([
            'message' => 'If an account exists for that email, a password reset link will be sent.',
        ]);
    }

    public function resetPassword(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'token' => ['required', 'string'],
            'email' => ['required', 'string', 'email', 'max:255'],
            'password' => ['required', 'string', new StrongPassword],
            'password_confirmation' => ['required', 'string', 'same:password'],
        ]);

        $status = Password::reset(
            [
                'email' => strtolower(trim($validated['email'])),
                'password' => $validated['password'],
                'password_confirmation' => $validated['password_confirmation'],
                'token' => $validated['token'],
            ],
            function (User $user, string $password): void {
                $user->forceFill([
                    'password' => $password,
                    'remember_token' => Str::random(60),
                ])->save();
                $user->tokens()->delete();
            }
        );

        if ($status !== Password::PASSWORD_RESET) {
            throw ValidationException::withMessages([
                'email' => ['This password reset link is invalid or has expired. Request a new link and try again.'],
            ]);
        }

        return response()->json([
            'message' => 'Your password has been reset. You can now sign in with your new password.',
        ]);
    }

    public function user(Request $request): JsonResponse
    {
        return response()->json($this->userData($request->user()));
    }

    public function updateProfile(Request $request): JsonResponse
    {
        $name = $request->input('name');
        if (is_string($name)) {
            $normalizedName = \Normalizer::normalize(trim($name), \Normalizer::FORM_C);
            $request->merge([
                'name' => $normalizedName === false ? trim($name) : $normalizedName,
            ]);
        }

        $username = $request->input('username');
        if (is_string($username)) {
            $request->merge(['username' => strtolower(trim($username))]);
        }

        $user = $request->user();
        $validated = $request->validate([
            'name' => [
                'required',
                'string',
                'max:255',
                'regex:/\A(?=.*\p{L})[\p{L}\p{M}\p{N}\p{Zs}\p{P}]+\z/u',
            ],
            'username' => [
                'nullable',
                'string',
                'min:3',
                'max:30',
                'alpha_dash',
                Rule::unique('users', 'username')->ignore($user->id),
            ],
            'phone' => ['nullable', 'string', 'regex:/^[0-9]{11}$/'],
            'avatar' => ['nullable', 'image', 'mimes:jpg,jpeg,png,webp', 'max:2048'],
        ], [
            'name.regex' => 'Name must contain valid characters.',
            'username.alpha_dash' => 'Username may contain only letters, numbers, dashes, and underscores.',
        ]);

        $changes = [
            'name' => trim($validated['name']),
            'phone' => $validated['phone'] ?? null,
        ];
        if (array_key_exists('username', $validated)) {
            $changes['username'] = $validated['username'];
        }

        $previousAvatarPath = $user->avatar_path;
        if ($request->hasFile('avatar')) {
            $avatarPath = $request->file('avatar')->store('avatars', 'public');
            if ($avatarPath === false) {
                return response()->json([
                    'message' => 'We could not save your profile picture. Please try again.',
                ], 500);
            }
            $changes['avatar_path'] = $avatarPath;
        }

        $user->forceFill($changes)->save();

        if (isset($changes['avatar_path']) && $previousAvatarPath) {
            Storage::disk('public')->delete($previousAvatarPath);
        }

        return response()->json($this->userData($user->fresh()));
    }

    public function updatePassword(Request $request): JsonResponse
    {
        $user = $request->user();
        $personalNames = preg_split(
            '/[^\p{L}\p{M}\p{N}]+/u',
            $user->name,
            -1,
            PREG_SPLIT_NO_EMPTY
        ) ?: [];

        $validated = $request->validate([
            'current_password' => ['required', 'string', 'current_password:sanctum'],
            'password' => [
                'required',
                'string',
                'confirmed',
                'different:current_password',
                new StrongPassword(
                    array_values(array_filter([$user->name, $user->email, $user->phone], 'is_string')),
                    $personalNames
                ),
            ],
        ]);

        $user->forceFill(['password' => $validated['password']])->save();
        $currentToken = $user->currentAccessToken();
        if ($currentToken instanceof PersonalAccessToken) {
            $user->tokens()->where('id', '!=', $currentToken->getKey())->delete();
        }

        return response()->json([
            'message' => 'Your password has been updated.',
        ]);
    }

    public function sessions(Request $request): JsonResponse
    {
        $user = $request->user();
        $currentToken = $user->currentAccessToken();
        $currentTokenId = $currentToken instanceof PersonalAccessToken
            ? $currentToken->getKey()
            : null;
        $tokens = $user->tokens()
            ->where(function ($query) {
                $query->whereNull('expires_at')->orWhere('expires_at', '>', now());
            })
            ->when(config('sanctum.expiration'), function ($query, $expiration) {
                $query->where('created_at', '>=', now()->subMinutes($expiration));
            })
            ->orderByDesc('last_used_at')
            ->orderByDesc('created_at')
            ->get();

        return response()->json([
            'data' => $tokens->map(fn (PersonalAccessToken $token): array => [
                'id' => $token->getKey(),
                'name' => $token->name,
                'created_at' => $token->created_at?->toIso8601String(),
                'last_used_at' => $token->last_used_at?->toIso8601String(),
                'is_current' => $token->getKey() === $currentTokenId,
            ])->values(),
        ]);
    }

    public function logoutOtherSessions(Request $request): JsonResponse
    {
        $user = $request->user();
        $currentToken = $user->currentAccessToken();
        if (! $currentToken instanceof PersonalAccessToken) {
            return response()->json([
                'message' => 'This sign-in method cannot manage other sessions.',
            ], 409);
        }

        $deleted = $user->tokens()
            ->where('id', '!=', $currentToken->getKey())
            ->delete();

        return response()->json([
            'message' => 'Other sessions have been signed out.',
            'deleted' => $deleted,
        ]);
    }

    public function logout(Request $request): JsonResponse
    {
        $request->user()->currentAccessToken()->delete();

        return response()->json([
            'message' => 'Signed out successfully.',
        ]);
    }

    private function userData(User $user): array
    {
        return [
            'id' => $user->id,
            'name' => $user->name,
            'username' => $user->username,
            'email' => $user->email,
            'email_verified' => $user->hasVerifiedEmail(),
            'phone' => $user->phone,
            'avatar_url' => $user->avatar_path
                ? Storage::disk('public')->url($user->avatar_path)
                : null,
            'is_admin' => (bool) $user->is_admin,
            'is_verified' => (bool) $user->is_verified,
            'is_suspended' => (bool) $user->is_suspended,
        ];
    }

    private function verificationRedirect(string $status)
    {
        return redirect()->away(
            rtrim(config('app.frontend_url'), '/').'/login?verified='.$status
        );
    }
}
