<?php

namespace Tests\Feature;

use App\Models\User;
use App\Notifications\ResetPasswordNotification;
use App\Services\CompromisedPasswordChecker;
use Database\Seeders\AdminUserSeeder;
use Illuminate\Auth\Notifications\VerifyEmail;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Tests\TestCase;

class AuthTest extends TestCase
{
    use RefreshDatabase;

    private string $hibpResponseBody = '';

    protected function setUp(): void
    {
        parent::setUp();

        Http::fake(fn () => Http::response($this->hibpResponseBody, 200));
    }

    public function test_feature_tests_use_an_isolated_sqlite_database(): void
    {
        $this->assertSame('sqlite', config('database.default'));
        $this->assertSame(':memory:', config('database.connections.sqlite.database'));
    }

    public function test_authenticated_responses_are_not_cached(): void
    {
        $user = User::factory()->create(['email_verified_at' => now()]);

        $response = $this->actingAs($user, 'sanctum')
            ->getJson('/api/user')
            ->assertOk()
            ->assertHeader('Pragma', 'no-cache')
            ->assertHeader('Expires', '0');

        $this->assertStringContainsString(
            'no-store',
            $response->headers->get('Cache-Control')
        );
    }

    public function test_a_buyer_can_register_then_sign_in(): void
    {
        Notification::fake();

        $this->postJson('/api/auth/register', [
            'name' => 'Taylor Buyer',
            'email' => 'taylor@example.com',
            'phone' => '09123456789',
            'password' => 'Secure-pass-123!',
            'is_admin' => true,
        ])->assertCreated();

        $user = User::where('email', 'taylor@example.com')->firstOrFail();
        $this->assertSame('Taylor Buyer', $user->name);
        $this->assertSame('09123456789', $user->phone);
        $this->assertTrue(Hash::check('Secure-pass-123!', $user->password));
        $this->assertFalse($user->is_admin);
        $this->assertNull($user->email_verified_at);
        $this->assertFalse($user->is_verified);
        Notification::assertSentTo($user, VerifyEmail::class);

        $this->postJson('/api/auth/login', [
            'email' => 'taylor@example.com',
            'password' => 'Secure-pass-123!',
        ])->assertForbidden()
            ->assertJsonPath('message', 'Please verify your email address before signing in.');

        $verification = Notification::sent($user, VerifyEmail::class)->first();
        $this->get($verification->toMail($user)->actionUrl)
            ->assertRedirect(config('app.frontend_url').'/login?verified=verified');

        $this->assertNotNull($user->fresh()->email_verified_at);
        $this->postJson('/api/auth/login', [
            'email' => 'taylor@example.com',
            'password' => 'Secure-pass-123!',
        ])->assertOk()
            ->assertJsonStructure(['token', 'user' => ['id', 'name', 'email', 'is_admin']])
            ->assertJsonPath('user.is_admin', false)
            ->assertJsonPath('user.email_verified', true)
            ->assertJsonPath('user.phone', '09123456789');
    }

    public function test_a_buyer_can_register_without_a_phone_number(): void
    {
        Notification::fake();

        $this->postJson('/api/auth/register', [
            'name' => 'Taylor Maria Buyer',
            'email' => 'taylor.without.phone@example.com',
            'password' => 'Secure-pass-123!',
        ])->assertCreated();

        $this->assertDatabaseHas('users', [
            'name' => 'Taylor Maria Buyer',
            'email' => 'taylor.without.phone@example.com',
            'phone' => null,
        ]);
    }

    public function test_email_verification_links_are_single_use(): void
    {
        Notification::fake();
        $user = User::factory()->unverified()->create();
        $user->sendEmailVerificationNotification();
        $verification = Notification::sent($user, VerifyEmail::class)->first();
        $url = $verification->toMail($user)->actionUrl;

        $this->get($url)->assertRedirect(config('app.frontend_url').'/login?verified=verified');
        $this->get($url)->assertRedirect(config('app.frontend_url').'/login?verified=already-verified');
    }

    public function test_email_verification_rejects_expired_and_invalid_links(): void
    {
        $user = User::factory()->unverified()->create();
        $expiredUrl = URL::temporarySignedRoute(
            'verification.verify',
            now()->subMinute(),
            ['id' => $user->id, 'hash' => sha1($user->email)]
        );

        $this->get($expiredUrl)
            ->assertRedirect(config('app.frontend_url').'/login?verified=expired');

        $validUrl = URL::temporarySignedRoute(
            'verification.verify',
            now()->addMinute(),
            ['id' => $user->id, 'hash' => sha1($user->email)]
        );

        $this->get($validUrl.'&signature=invalid')
            ->assertRedirect(config('app.frontend_url').'/login?verified=invalid');
        $this->assertNull($user->fresh()->email_verified_at);
    }

    public function test_resend_verification_is_generic_and_rate_limited(): void
    {
        Notification::fake();
        $user = User::factory()->unverified()->create(['email' => 'pending@example.com']);

        $this->postJson('/api/auth/email/verification-notification', [
            'email' => $user->email,
        ])->assertOk()
            ->assertJsonPath('message', 'If the account exists and is not yet verified, a verification email has been sent.');
        Notification::assertSentTo($user, VerifyEmail::class);

        $this->postJson('/api/auth/email/verification-notification', [
            'email' => 'unknown@example.com',
        ])->assertExactJson([
            'message' => 'If the account exists and is not yet verified, a verification email has been sent.',
        ]);

        for ($attempt = 0; $attempt < 4; $attempt++) {
            $this->postJson('/api/auth/email/verification-notification', [
                'email' => 'unknown@example.com',
            ])->assertOk();
        }

        $this->postJson('/api/auth/email/verification-notification', [
            'email' => 'unknown@example.com',
        ])->assertStatus(429);
    }

    public function test_unverified_users_cannot_use_protected_api_routes(): void
    {
        $user = User::factory()->unverified()->create();
        $token = $user->createToken('test-session')->plainTextToken;

        $this->withToken($token)
            ->getJson('/api/user')
            ->assertForbidden()
            ->assertJsonPath('message', 'Your email address is not verified.');
    }

    public function test_a_buyer_can_update_personal_account_details_without_changing_email_or_role(): void
    {
        $user = User::factory()->create([
            'name' => 'Taylor Buyer',
            'email' => 'taylor@example.com',
            'phone' => '09123456789',
        ]);

        $this->actingAs($user, 'sanctum')
            ->patchJson('/api/user/profile', [
                'name' => "  N\u{0303}andú Buyer  ",
                'username' => 'taylor_buyer',
                'phone' => '09987654321',
                'email' => 'changed@example.com',
                'is_admin' => true,
            ])
            ->assertOk()
            ->assertJsonPath('name', 'Ñandú Buyer')
            ->assertJsonPath('username', 'taylor_buyer')
            ->assertJsonPath('email', 'taylor@example.com')
            ->assertJsonPath('phone', '09987654321')
            ->assertJsonPath('is_admin', false);

        $this->assertDatabaseHas('users', [
            'id' => $user->id,
            'name' => 'Ñandú Buyer',
            'username' => 'taylor_buyer',
            'email' => 'taylor@example.com',
            'phone' => '09987654321',
            'is_admin' => false,
        ]);
    }

    public function test_profile_updates_reject_invalid_phone_numbers(): void
    {
        $user = User::factory()->create(['phone' => '09123456789']);

        $this->actingAs($user, 'sanctum')
            ->patchJson('/api/user/profile', [
                'name' => 'Taylor Buyer',
                'phone' => '09123ABC789',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('phone');

        $this->assertSame('09123456789', $user->fresh()->phone);
    }

    public function test_profile_updates_reject_a_username_already_used_by_another_account(): void
    {
        User::factory()->create(['username' => 'taken_name']);
        $user = User::factory()->create();

        $this->actingAs($user, 'sanctum')
            ->patchJson('/api/user/profile', [
                'name' => 'Taylor Buyer',
                'username' => 'taken_name',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('username');
    }

    public function test_a_buyer_can_upload_a_profile_picture(): void
    {
        Storage::fake('public');
        $user = User::factory()->create();

        $response = $this->actingAs($user, 'sanctum')
            ->post('/api/user/profile', [
                '_method' => 'PATCH',
                'name' => 'Taylor Buyer',
                'username' => 'taylor_buyer',
                'avatar' => UploadedFile::fake()->image('profile.png'),
            ]);

        $response->assertOk()
            ->assertJsonPath('username', 'taylor_buyer');
        $avatarPath = $user->fresh()->avatar_path;
        $this->assertNotEmpty($avatarPath);
        Storage::disk('public')->assertExists($avatarPath);
    }

    public function test_a_buyer_can_change_their_password_after_confirming_the_current_password(): void
    {
        $user = User::factory()->create([
            'name' => 'Taylor Buyer',
            'email' => 'taylor@example.com',
            'password' => 'Current-pass-123!',
        ]);

        $this->actingAs($user, 'sanctum')
            ->putJson('/api/user/password', [
                'current_password' => 'Current-pass-123!',
                'password' => 'Mango!River7Linen?Orbit92',
                'password_confirmation' => 'Mango!River7Linen?Orbit92',
            ])
            ->assertOk()
            ->assertJsonPath('message', 'Your password has been updated.');

        $this->assertTrue(Hash::check('Mango!River7Linen?Orbit92', $user->fresh()->password));
    }

    public function test_changing_a_password_requires_the_correct_current_password(): void
    {
        $user = User::factory()->create(['password' => 'Current-pass-123!']);

        $this->actingAs($user, 'sanctum')
            ->putJson('/api/user/password', [
                'current_password' => 'incorrect-current-password',
                'password' => 'Mango!River7Linen?Orbit92',
                'password_confirmation' => 'Mango!River7Linen?Orbit92',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('current_password');

        $this->assertTrue(Hash::check('Current-pass-123!', $user->fresh()->password));
    }

    public function test_a_buyer_can_review_active_sessions_and_sign_out_other_sessions(): void
    {
        $user = User::factory()->create();
        $currentSession = $user->createToken('buyer-web: Current browser');
        $otherSession = $user->createToken('buyer-web: Other browser');

        $response = $this->withToken($currentSession->plainTextToken)
            ->getJson('/api/user/sessions')
            ->assertOk();

        $sessions = collect($response->json('data'));
        $this->assertTrue($sessions->firstWhere('id', $currentSession->accessToken->id)['is_current']);
        $this->assertFalse($sessions->firstWhere('id', $otherSession->accessToken->id)['is_current']);

        $this->withToken($currentSession->plainTextToken)
            ->deleteJson('/api/user/sessions/others')
            ->assertOk()
            ->assertJsonPath('deleted', 1);

        $this->assertDatabaseHas('personal_access_tokens', [
            'id' => $currentSession->accessToken->id,
        ]);
        $this->assertDatabaseMissing('personal_access_tokens', [
            'id' => $otherSession->accessToken->id,
        ]);
    }

    public function test_login_records_browser_information_for_session_activity(): void
    {
        $user = User::factory()->create([
            'email' => 'browser@example.com',
            'password' => 'Current-pass-123!',
        ]);

        $this->withHeaders([
            'User-Agent' => 'Firefox/140.0 (Windows NT 10.0)',
        ])->postJson('/api/auth/login', [
            'email' => $user->email,
            'password' => 'Current-pass-123!',
        ])->assertOk();

        $this->assertDatabaseHas('personal_access_tokens', [
            'tokenable_id' => $user->id,
            'name' => 'buyer-web: Firefox/140.0 (Windows NT 10.0)',
        ]);
    }

    public function test_changing_a_password_signs_out_other_sessions(): void
    {
        $user = User::factory()->create([
            'name' => 'Taylor Buyer',
            'email' => 'taylor@example.com',
            'password' => 'Current-pass-123!',
        ]);
        $currentSession = $user->createToken('buyer-web: Current browser');
        $otherSession = $user->createToken('buyer-web: Other browser');

        $this->withToken($currentSession->plainTextToken)
            ->putJson('/api/user/password', [
                'current_password' => 'Current-pass-123!',
                'password' => 'Mango!River7Linen?Orbit92',
                'password_confirmation' => 'Mango!River7Linen?Orbit92',
            ])
            ->assertOk();

        $this->assertDatabaseMissing('personal_access_tokens', [
            'id' => $otherSession->accessToken->id,
        ]);
        $this->assertDatabaseHas('personal_access_tokens', [
            'id' => $currentSession->accessToken->id,
        ]);
    }

    public function test_registration_rejects_an_invalid_phone_number_when_provided(): void
    {
        $this->postJson('/api/auth/register', [
            'name' => 'Taylor Buyer',
            'email' => 'taylor@example.com',
            'phone' => '09123ABC789',
            'password' => 'secret-pass-123',
        ])->assertUnprocessable()
            ->assertJsonValidationErrors('phone');
    }

    public function test_registration_accepts_unicode_names_and_normalizes_them_to_nfc(): void
    {
        $this->postJson('/api/auth/register', [
            'name' => "N\u{0303}andú María O'Ñandú-Santos",
            'email' => 'unicode@example.com',
            'phone' => '09123456789',
            'password' => 'Secure-pass-123!',
        ])->assertCreated();

        $this->assertDatabaseHas('users', [
            'email' => 'unicode@example.com',
            'name' => 'Ñandú María O\'Ñandú-Santos',
        ]);
    }

    public function test_registration_enforces_each_password_requirement(): void
    {
        foreach ([
            ['A!short', 'Password must contain at least 8 characters.'],
            ['lowercase-only!', 'Password must contain at least one uppercase letter.'],
            ['Uppercase123', 'Password must contain at least one special character.'],
        ] as $index => [$password, $message]) {
            $this->postJson('/api/auth/register', [
                'name' => 'Taylor Buyer',
                'email' => "weak-password-{$index}@example.com",
                'phone' => '09123456789',
                'password' => $password,
            ])->assertUnprocessable()
                ->assertJsonValidationErrors('password')
                ->assertJsonPath('errors.password.0', $message);
        }
    }

    public function test_registration_rejects_predictable_password_patterns(): void
    {
        foreach ([
            'Asdfghjkl_123!',
            'Password123!',
            'Qwerty123!',
            'Admin@123',
            'Abcd1234!',
            'QwertyQwerty123!QwertyQwerty123!',
        ] as $index => $password) {
            $this->withServerVariables(['REMOTE_ADDR' => '10.0.0.'.($index + 1)])
                ->postJson('/api/auth/register', [
                    'name' => 'Taylor Buyer',
                    'email' => "predictable-{$index}@example.com",
                    'phone' => '09123456789',
                    'password' => $password,
                ])->assertUnprocessable()
                ->assertJsonValidationErrors('password');
        }
    }

    public function test_registration_rejects_passwords_containing_the_users_name(): void
    {
        foreach ([
            'Taylor!Mango7River?Orbit92',
            'Mango!River7Linen?Buyer92',
        ] as $index => $password) {
            $this->postJson('/api/auth/register', [
                'name' => 'Taylor Buyer',
                'email' => "name-password-{$index}@example.com",
                'phone' => '09123456789',
                'password' => $password,
            ])->assertUnprocessable()
                ->assertJsonPath(
                    'errors.password.0',
                    'Password must not contain personal information such as your name.'
                );
        }
    }

    public function test_registration_accepts_a_long_unique_password(): void
    {
        $this->postJson('/api/auth/register', [
            'name' => 'Taylor Buyer',
            'email' => 'unique-password@example.com',
            'phone' => '09123456789',
            'password' => 'Mango!River7Linen?Orbit92',
        ])->assertCreated();
    }

    public function test_registration_rejects_passwords_found_in_known_breaches(): void
    {
        $password = 'Mango!River7Linen?Orbit92';
        $hashSuffix = strtoupper(substr(sha1($password), 5));
        $this->hibpResponseBody = "{$hashSuffix}:42\r\nOTHERHASH:2\r\n";

        $this->assertTrue(app(CompromisedPasswordChecker::class)->isCompromised($password));

        $this->postJson('/api/auth/register', [
            'name' => 'Taylor Buyer',
            'email' => 'breached-password@example.com',
            'phone' => '09123456789',
            'password' => $password,
        ])->assertUnprocessable()
            ->assertJsonPath(
                'errors.password.0',
                'This password has appeared in known data breaches. Please choose another password.'
            );

        Http::assertSent(function ($request) use ($password): bool {
            $hashPrefix = strtoupper(substr(sha1($password), 0, 5));

            return str_ends_with($request->url(), '/range/'.$hashPrefix)
                && ! str_contains($request->url(), $password)
                && $request->hasHeader('Add-Padding', 'true');
        });
    }

    public function test_birthday_information_does_not_bypass_password_requirements(): void
    {
        $this->postJson('/api/auth/register', [
            'name' => 'Taylor Buyer',
            'email' => 'birthday@example.com',
            'phone' => '09123456789',
            'birthday' => '2000-01-01',
            'password' => 'weakpassword',
        ])->assertUnprocessable()
            ->assertJsonValidationErrors('password');

        $this->assertDatabaseMissing('users', [
            'email' => 'birthday@example.com',
        ]);
    }

    public function test_sign_in_rejects_an_incorrect_password(): void
    {
        User::factory()->create([
            'email' => 'taylor@example.com',
            'password' => 'secret-pass-123',
        ]);

        $this->postJson('/api/auth/login', [
            'email' => 'taylor@example.com',
            'password' => 'incorrect-pass',
        ])->assertUnprocessable()
            ->assertJsonPath('errors.email.0', 'Invalid login credentials. Please try again.');
    }

    public function test_login_uses_the_same_error_for_unknown_emails_and_wrong_passwords(): void
    {
        User::factory()->create([
            'email' => 'known@example.com',
            'password' => 'Secure-pass-123!',
        ]);

        $knownEmailResponse = $this->postJson('/api/auth/login', [
            'email' => 'known@example.com',
            'password' => 'incorrect-pass',
        ]);
        $unknownEmailResponse = $this->postJson('/api/auth/login', [
            'email' => 'unknown@example.com',
            'password' => 'incorrect-pass',
        ]);

        $knownEmailResponse->assertUnprocessable();
        $unknownEmailResponse->assertUnprocessable();
        $this->assertSame(
            $knownEmailResponse->json('errors'),
            $unknownEmailResponse->json('errors')
        );
    }

    public function test_login_is_rate_limited_after_repeated_failed_attempts(): void
    {
        for ($attempt = 0; $attempt < 2; $attempt++) {
            $this->postJson('/api/auth/login', [
                'email' => 'unknown@example.com',
                'password' => 'incorrect-pass',
            ])->assertUnprocessable();
        }

        $this->postJson('/api/auth/login', [
            'email' => 'unknown@example.com',
            'password' => 'incorrect-pass',
        ])->assertStatus(429)
            ->assertJsonPath('retry_after', 30)
            ->assertHeader('Retry-After', '30');

        $this->postJson('/api/auth/login', [
            'email' => 'unknown@example.com',
            'password' => 'incorrect-pass',
        ])->assertStatus(429);
    }

    public function test_login_lockout_duration_progressively_increases_after_expiry(): void
    {
        $email = 'lockout@example.com';
        $password = 'incorrect-pass';
        $this->postJson('/api/auth/login', ['email' => $email, 'password' => $password])->assertUnprocessable();
        $this->postJson('/api/auth/login', ['email' => $email, 'password' => $password])->assertUnprocessable();
        $this->postJson('/api/auth/login', ['email' => $email, 'password' => $password])
            ->assertStatus(429)->assertJsonPath('retry_after', 30);

        $this->travel(31)->seconds();
        $this->postJson('/api/auth/login', ['email' => $email, 'password' => $password])
            ->assertStatus(429)->assertJsonPath('retry_after', 60);

        $this->travel(61)->seconds();
        $this->postJson('/api/auth/login', ['email' => $email, 'password' => $password])
            ->assertStatus(429)->assertJsonPath('retry_after', 60);

        $this->travel(61)->seconds();
        $this->postJson('/api/auth/login', ['email' => $email, 'password' => $password])
            ->assertStatus(429)->assertJsonPath('retry_after', 300);

        $this->travel(301)->seconds();
        $this->postJson('/api/auth/login', ['email' => $email, 'password' => $password])
            ->assertStatus(429)->assertJsonPath('retry_after', 300);

        $this->travel(301)->seconds();
        $this->postJson('/api/auth/login', ['email' => $email, 'password' => $password])
            ->assertStatus(429)->assertJsonPath('retry_after', 900);
    }

    public function test_successful_login_resets_consecutive_failed_attempts(): void
    {
        $user = User::factory()->create(['email' => 'reset-lockout@example.com']);

        foreach (range(1, 2) as $attempt) {
            $this->postJson('/api/auth/login', [
                'email' => $user->email,
                'password' => 'incorrect-pass',
            ])->assertUnprocessable();
        }

        $this->postJson('/api/auth/login', [
            'email' => $user->email,
            'password' => 'password',
        ])->assertOk();

        foreach (range(1, 2) as $attempt) {
            $this->postJson('/api/auth/login', [
                'email' => $user->email,
                'password' => 'incorrect-pass',
            ])->assertUnprocessable();
        }

        $this->postJson('/api/auth/login', [
            'email' => $user->email,
            'password' => 'incorrect-pass',
        ])->assertStatus(429)
            ->assertJsonPath('retry_after', 30);
    }

    public function test_personal_access_tokens_expire_after_the_configured_interval(): void
    {
        config(['sanctum.expiration' => 1]);
        $user = User::factory()->create();
        $token = $user->createToken('test-session')->plainTextToken;

        $this->travel(2)->minutes();

        $this->withToken($token)
            ->getJson('/api/user')
            ->assertUnauthorized();
    }

    public function test_registration_and_sign_in_normalize_email(): void
    {
        Notification::fake();
        $this->postJson('/api/auth/register', [
            'name' => 'Taylor Buyer',
            'email' => '  Taylor@Example.com ',
            'phone' => '09123456789',
            'password' => 'Secure-pass-123!',
        ])->assertCreated();

        $this->assertDatabaseHas('users', [
            'email' => 'taylor@example.com',
        ]);

        $user = User::where('email', 'taylor@example.com')->firstOrFail();
        $verification = Notification::sent($user, VerifyEmail::class)->first();
        $this->get($verification->toMail($user)->actionUrl)
            ->assertRedirect(config('app.frontend_url').'/login?verified=verified');

        $this->postJson('/api/auth/login', [
            'email' => ' TAYLOR@EXAMPLE.COM ',
            'password' => 'Secure-pass-123!',
        ])->assertOk()
            ->assertJsonStructure(['token', 'user' => ['id', 'name', 'email']]);
    }

    public function test_the_admin_account_is_bootstrapped_with_the_configured_password(): void
    {
        config([
            'admin.email' => 'admin_of_ecommerce@gmail.com',
            'admin.password' => 'admin-test-password',
        ]);

        $previousAdmin = User::factory()->create();
        $previousAdmin->forceFill(['is_admin' => true])->save();
        $this->seed(AdminUserSeeder::class);

        $this->assertFalse($previousAdmin->fresh()->is_admin);

        $admin = User::where('email', 'admin_of_ecommerce@gmail.com')->firstOrFail();
        $this->assertTrue($admin->is_admin);
        $this->assertTrue(Hash::check('admin-test-password', $admin->password));

        $login = $this->postJson('/api/auth/login', [
            'email' => 'admin_of_ecommerce@gmail.com',
            'password' => 'admin-test-password',
        ]);

        $login->assertOk()
            ->assertJsonPath('user.is_admin', true);

        $this->withToken($login->json('token'))
            ->getJson('/api/user')
            ->assertOk()
            ->assertJsonPath('is_admin', true);
    }

    public function test_registration_cannot_claim_the_reserved_admin_email(): void
    {
        $this->postJson('/api/auth/register', [
            'name' => 'Impersonator',
            'email' => 'admin_of_ecommerce@gmail.com',
            'phone' => '09123456789',
            'password' => 'secret-pass-123',
        ])->assertUnprocessable()
            ->assertJsonValidationErrors('email');
    }

    public function test_forgot_password_sends_a_reset_link_without_disclosing_unknown_emails(): void
    {
        Notification::fake();
        $user = User::factory()->create(['email' => 'taylor@example.com']);

        $response = $this->postJson('/api/auth/forgot-password', [
            'email' => ' TAYLOR@EXAMPLE.COM ',
        ])->assertOk()
            ->assertJsonPath('message', 'If an account exists for that email, a password reset link will be sent.');

        Notification::assertSentTo($user, ResetPasswordNotification::class, function (ResetPasswordNotification $notification): bool {
            $mail = $notification->toMail(new User(['email' => 'taylor@example.com']));

            return str_contains($mail->actionUrl, '/reset-password?')
                && str_contains($mail->actionUrl, 'email=taylor%40example.com');
        });

        $this->postJson('/api/auth/forgot-password', [
            'email' => 'not-registered@example.com',
        ])->assertOk()->assertExactJson($response->json());
    }

    public function test_password_reset_changes_the_password_and_revokes_existing_tokens(): void
    {
        $user = User::factory()->create([
            'email' => 'taylor@example.com',
            'password' => 'old-password-123',
        ]);
        $user->createToken('existing-session');
        $token = Password::createToken($user);

        $this->postJson('/api/auth/reset-password', [
            'token' => $token,
            'email' => $user->email,
            'password' => 'New-password-123!',
            'password_confirmation' => 'New-password-123!',
        ])->assertOk();

        $this->assertTrue(Hash::check('New-password-123!', $user->fresh()->password));
        $this->assertDatabaseMissing('personal_access_tokens', [
            'tokenable_id' => $user->id,
        ]);
        $this->assertDatabaseMissing('password_reset_tokens', [
            'email' => $user->email,
        ]);

        $this->postJson('/api/auth/login', [
            'email' => $user->email,
            'password' => 'old-password-123',
        ])->assertUnprocessable();
    }

    public function test_password_reset_rejects_passwords_that_do_not_meet_the_policy(): void
    {
        $user = User::factory()->create([
            'email' => 'taylor@example.com',
            'password' => 'Old-password-123!',
        ]);
        $token = Password::createToken($user);

        $this->postJson('/api/auth/reset-password', [
            'token' => $token,
            'email' => $user->email,
            'password' => 'weakpassword',
            'password_confirmation' => 'weakpassword',
        ])->assertUnprocessable()
            ->assertJsonValidationErrors('password');

        $this->assertTrue(Hash::check('Old-password-123!', $user->fresh()->password));
    }

    public function test_password_reset_rejects_an_invalid_token(): void
    {
        $user = User::factory()->create(['email' => 'taylor@example.com']);

        $this->postJson('/api/auth/reset-password', [
            'token' => 'invalid-reset-token',
            'email' => $user->email,
            'password' => 'New-password-123!',
            'password_confirmation' => 'New-password-123!',
        ])->assertUnprocessable()
            ->assertJsonValidationErrors('email');
    }
}
