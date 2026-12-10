<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\User;
use Firebase\JWT\JWK;
use Firebase\JWT\JWT;
use Illuminate\Database\QueryException;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\RequestException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

class GoogleAuthController extends Controller
{
    public function redirectToGoogle(Request $request)
    {
        if (! $this->googleIsConfigured()) {
            return $this->frontendRedirect('google_error', 'not_configured');
        }

        $state = Str::random(64);
        $nonce = Str::random(64);
        $request->session()->put('google_oauth_state', $state);
        $request->session()->put('google_oauth_nonce', $nonce);

        return redirect()->away('https://accounts.google.com/o/oauth2/v2/auth?'.http_build_query([
            'client_id' => config('services.google.client_id'),
            'redirect_uri' => config('services.google.redirect'),
            'response_type' => 'code',
            'scope' => 'openid email profile',
            'state' => $state,
            'nonce' => $nonce,
        ], '', '&', PHP_QUERY_RFC3986));
    }

    public function handleGoogleCallback(Request $request)
    {
        if ($request->filled('error')) {
            $status = $request->query('error') === 'access_denied' ? 'cancelled' : 'failed';

            return $this->frontendRedirect('google_error', $status);
        }

        $expectedState = $request->session()->pull('google_oauth_state');
        $expectedNonce = $request->session()->pull('google_oauth_nonce');
        $receivedState = $request->query('state');
        $authorizationCode = $request->query('code');

        if (
            ! is_string($expectedState)
            || ! is_string($expectedNonce)
            || ! is_string($receivedState)
            || ! hash_equals($expectedState, $receivedState)
            || ! is_string($authorizationCode)
            || $authorizationCode === ''
            || strlen($authorizationCode) > 2048
        ) {
            Log::notice('Google OAuth callback rejected', ['stage' => 'state_validation']);

            return $this->frontendRedirect('google_error', 'failed');
        }

        if (! $this->googleIsConfigured()) {
            Log::error('Google OAuth callback unavailable', ['stage' => 'configuration']);

            return $this->frontendRedirect('google_error', 'not_configured');
        }

        $stage = 'token_exchange';
        try {
            $tokenResponse = Http::asForm()
                ->acceptJson()
                ->timeout(10)
                ->post('https://oauth2.googleapis.com/token', [
                    'code' => $authorizationCode,
                    'client_id' => config('services.google.client_id'),
                    'client_secret' => config('services.google.client_secret'),
                    'redirect_uri' => config('services.google.redirect'),
                    'grant_type' => 'authorization_code',
                ])
                ->throw()
                ->json();

            $idToken = is_array($tokenResponse) ? ($tokenResponse['id_token'] ?? null) : null;
            if (! is_string($idToken) || $idToken === '') {
                Log::warning('Google OAuth callback returned no ID token', ['stage' => 'token_exchange']);

                return $this->frontendRedirect('google_error', 'failed');
            }

            $stage = 'id_token_validation';
            $claims = $this->validateGoogleIdToken($idToken, $expectedNonce);
            if (! $claims) {
                Log::warning('Google OAuth ID token was rejected', ['stage' => $stage]);

                return $this->frontendRedirect('google_error', 'failed');
            }

            $stage = 'account_lookup';
            $user = $this->findOrCreateGoogleUser($claims);
            if (! $user || (! $user->is_admin && $user->is_suspended)) {
                Log::warning('Google OAuth account could not be used', ['stage' => $stage]);

                return $this->frontendRedirect('google_error', 'failed');
            }

            $stage = 'handoff_creation';
            $request->session()->regenerate();
            $handoffCode = Str::random(64);
            Cache::put(
                $this->handoffKey($handoffCode),
                $user->id,
                now()->addMinutes(2)
            );

            return $this->frontendRedirect('google_code', $handoffCode);
        } catch (ConnectionException|RequestException|\UnexpectedValueException|\DomainException|\InvalidArgumentException|QueryException $exception) {
            Log::error('Google OAuth callback failed', [
                'stage' => $stage,
                'exception' => class_basename($exception),
            ]);

            return $this->frontendRedirect('google_error', 'failed');
        }
    }

    public function exchangeHandoffCode(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'code' => ['required', 'string', 'size:64'],
        ]);
        $handoffKey = $this->handoffKey($validated['code']);
        $lock = Cache::lock($handoffKey.':consume', 5);

        if (! $lock->get()) {
            return response()->json([
                'message' => 'Google sign-in expired or could not be completed. Please try again.',
            ], 422);
        }

        try {
            $userId = Cache::pull($handoffKey);
        } finally {
            $lock->release();
        }

        if (! is_int($userId) && ! ctype_digit((string) $userId)) {
            return response()->json([
                'message' => 'Google sign-in expired or could not be completed. Please try again.',
            ], 422);
        }

        $user = User::find($userId);
        if (! $user || (! $user->is_admin && $user->is_suspended) || ! $user->hasVerifiedEmail()) {
            return response()->json([
                'message' => 'Google sign-in could not be completed. Please try again.',
            ], 403);
        }

        return response()->json([
            'token' => $user->createToken(
                'buyer-web: '.mb_substr(trim((string) $request->userAgent()), 0, 220)
            )->plainTextToken,
            'user' => [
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
            ],
        ]);
    }

    private function validateGoogleIdToken(string $idToken, string $expectedNonce): ?array
    {
        $jwks = Cache::remember('google:oauth:jwks', now()->addHours(6), function (): array {
            $keys = Http::acceptJson()
                ->timeout(5)
                ->get('https://www.googleapis.com/oauth2/v3/certs')
                ->throw()
                ->json();

            if (! is_array($keys) || ! is_array($keys['keys'] ?? null)) {
                throw new \UnexpectedValueException('Google signing keys are unavailable.');
            }

            return $keys;
        });

        $claims = (array) JWT::decode($idToken, JWK::parseKeySet($jwks));
        $audiences = is_array($claims['aud'] ?? null)
            ? $claims['aud']
            : [$claims['aud'] ?? null];
        $issuerValid = in_array($claims['iss'] ?? null, [
            'https://accounts.google.com',
            'accounts.google.com',
        ], true);
        $audienceValid = in_array(config('services.google.client_id'), $audiences, true);
        $authorizedPartyValid = ! isset($claims['azp'])
            || hash_equals((string) config('services.google.client_id'), (string) $claims['azp']);
        $authorizedPartyValid = $authorizedPartyValid
            && (count($audiences) <= 1 || isset($claims['azp']));
        $nonceValid = is_string($claims['nonce'] ?? null)
            && hash_equals($expectedNonce, $claims['nonce']);
        $email = $claims['email'] ?? null;
        $emailVerified = ($claims['email_verified'] ?? false) === true
            || ($claims['email_verified'] ?? null) === 'true';

        if (
            ! $issuerValid
            || ! $audienceValid
            || ! $authorizedPartyValid
            || ! $nonceValid
            || ! $emailVerified
            || ! is_string($claims['sub'] ?? null)
            || ! is_string($email)
            || ! filter_var($email, FILTER_VALIDATE_EMAIL)
            || ! is_string($claims['name'] ?? null)
            || trim($claims['name']) === ''
        ) {
            return null;
        }

        return $claims;
    }

    private function findOrCreateGoogleUser(array $claims): ?User
    {
        return DB::transaction(function () use ($claims): ?User {
            $email = strtolower(trim($claims['email']));
            $googleId = $claims['sub'];

            $user = User::query()
                ->where('google_id', $googleId)
                ->lockForUpdate()
                ->first();

            $emailUser = User::query()
                ->whereRaw('LOWER(email) = ?', [$email])
                ->lockForUpdate()
                ->first();

            if ($user && $emailUser && $user->id !== $emailUser->id) {
                return null;
            }

            $user ??= $emailUser;

            if ($user) {
                if ($user->google_id !== null && ! hash_equals($user->google_id, $googleId)) {
                    return null;
                }

                $user->forceFill([
                    'google_id' => $googleId,
                    'email_verified_at' => $user->email_verified_at ?? now(),
                ])->save();

                return $user->fresh();
            }

            if (
                is_string(config('admin.email'))
                && strtolower(config('admin.email')) === $email
            ) {
                return null;
            }

            $user = User::create([
                'name' => trim($claims['name']),
                'email' => $email,
                'password' => Str::random(64),
            ]);
            $user->forceFill([
                'google_id' => $googleId,
                'email_verified_at' => now(),
            ])->save();

            return $user->fresh();
        });
    }

    private function googleIsConfigured(): bool
    {
        return filled(config('services.google.client_id'))
            && filled(config('services.google.client_secret'))
            && filled(config('services.google.redirect'));
    }

    private function handoffKey(string $code): string
    {
        return 'google:oauth:handoff:'.hash('sha256', $code);
    }

    private function frontendRedirect(string $key, string $value)
    {
        return redirect()->away(
            rtrim(config('app.frontend_url'), '/').'/login#'.http_build_query(
                [$key => $value],
                '',
                '&',
                PHP_QUERY_RFC3986
            )
        );
    }
}
