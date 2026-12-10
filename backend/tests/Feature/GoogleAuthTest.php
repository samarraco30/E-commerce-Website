<?php

namespace Tests\Feature;

use App\Models\User;
use Firebase\JWT\JWT;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class GoogleAuthTest extends TestCase
{
    use RefreshDatabase;

    private string $privateKey;

    private array $jwk;

    private ?string $googleState = null;

    private ?string $googleNonce = null;

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'cache.default' => 'array',
            'services.google.client_id' => 'test-google-client.apps.googleusercontent.com',
            'services.google.client_secret' => 'test-google-client-secret',
            'services.google.redirect' => 'http://127.0.0.1:8000/auth/google/callback',
            'app.frontend_url' => 'http://localhost:5173',
        ]);
        Cache::flush();

        $this->privateKey = $this->fixturePrivateKey();
        $this->jwk = [
            'kty' => 'RSA',
            'kid' => 'test-google-key',
            'use' => 'sig',
            'alg' => 'RS256',
            'n' => 'sNSPekkrOh-68fR5u40tOVPrirfJFIwu0M_cAcp3XGeAaAQv8899NoYCvdxxNrohk9GCoH-GUkU6hGo3q_UjXBAt7schY_PH-hpnCUtcu2ahykaxwtds9BA0xucnanzzXbqjlktuIqLyTOBEjG-HGBCq7aVl3a2f5I0M4ckH6qAaYSE82fcBE6Jgqr07sfhgMGSduG-TPNvcVUdTm-TMCpIXRZoEgkaCGwLyvTw_DSj0GJpzgFXGO_a67Hry9OEeC5DXvqRDpGJiQevOBExAAFdJFYpBhYsZavSAyXpLwrRYJiw65WvV_C_DK1gqNJRg03F-57KQnKBdDRs_ayb0BQ',
            'e' => 'AQAB',
        ];
    }

    public function test_google_redirect_requests_openid_identity_and_account_selection(): void
    {
        $response = $this->get('/auth/google/redirect')->assertRedirect();
        $url = parse_url($response->headers->get('Location'));
        parse_str($url['query'], $query);

        $this->assertSame('https://accounts.google.com', $url['scheme'].'://'.$url['host']);
        $this->assertSame('openid email profile', $query['scope']);
        $this->assertArrayNotHasKey('prompt', $query);
        $this->assertSame('test-google-client.apps.googleusercontent.com', $query['client_id']);
        $this->assertSame('http://127.0.0.1:8000/auth/google/callback', $query['redirect_uri']);
        $this->assertSame(session('google_oauth_state'), $query['state']);
        $this->assertSame(session('google_oauth_nonce'), $query['nonce']);
    }

    public function test_first_google_sign_in_creates_verified_user_and_returns_single_use_handoff(): void
    {
        $this->fakeGoogleToken('google-user-123', 'google@example.com', 'Google Buyer');

        $handoff = $this->completeGoogleCallback();
        $this->assertStringStartsWith('http://localhost:5173/login#google_code=', $handoff);
        parse_str((string) parse_url($handoff, PHP_URL_FRAGMENT), $fragment);
        $code = $fragment['google_code'];

        $user = User::where('email', 'google@example.com')->firstOrFail();
        $this->assertSame('google-user-123', $user->google_id);
        $this->assertSame('Google Buyer', $user->name);
        $this->assertNotNull($user->email_verified_at);
        $this->assertNull($user->phone);
        $this->assertArrayNotHasKey('google_id', $user->toArray());

        $exchange = $this->postJson('/api/auth/google/exchange', ['code' => $code])
            ->assertOk()
            ->assertJsonStructure(['token', 'user' => ['id', 'name', 'email']])
            ->assertJsonPath('user.email', 'google@example.com');

        $this->withToken($exchange->json('token'))
            ->getJson('/api/user')
            ->assertOk()
            ->assertJsonPath('email', 'google@example.com');

        $this->postJson('/api/auth/google/exchange', ['code' => $code])
            ->assertUnprocessable();
        $this->assertDatabaseCount('users', 1);
    }

    public function test_returning_google_user_signs_in_without_creating_a_duplicate(): void
    {
        $user = User::factory()->create([
            'name' => 'Existing Google User',
            'email' => 'google@example.com',
        ]);
        $user->forceFill(['google_id' => 'google-user-123'])->save();
        $this->fakeGoogleToken('google-user-123', 'google@example.com', 'Existing Google User');

        $handoff = $this->completeGoogleCallback();
        parse_str((string) parse_url($handoff, PHP_URL_FRAGMENT), $fragment);

        $this->postJson('/api/auth/google/exchange', ['code' => $fragment['google_code']])
            ->assertOk()
            ->assertJsonPath('user.id', $user->id);
        $this->assertDatabaseCount('users', 1);
    }

    public function test_google_sign_in_links_a_verified_google_email_to_existing_account(): void
    {
        $user = User::factory()->create(['email' => 'google@example.com']);
        $this->fakeGoogleToken('google-user-123', 'google@example.com', 'Google Buyer');

        $handoff = $this->completeGoogleCallback();
        parse_str((string) parse_url($handoff, PHP_URL_FRAGMENT), $fragment);

        $this->postJson('/api/auth/google/exchange', ['code' => $fragment['google_code']])
            ->assertOk()
            ->assertJsonPath('user.id', $user->id);
        $this->assertSame('google-user-123', $user->fresh()->google_id);
        $this->assertDatabaseCount('users', 1);
    }

    public function test_google_sign_in_rejects_unverified_email_and_conflicting_account_links(): void
    {
        $this->fakeGoogleToken('google-user-123', 'google@example.com', 'Google Buyer', false);
        $handoff = $this->completeGoogleCallback();
        $this->assertStringContainsString('#google_error=failed', $handoff);
        $this->assertDatabaseCount('users', 0);

        $existing = User::factory()->create(['email' => 'google@example.com']);
        $existing->forceFill(['google_id' => 'another-google-id'])->save();
        $this->fakeGoogleToken('google-user-123', 'google@example.com', 'Google Buyer', true);
        $handoff = $this->completeGoogleCallback();
        $this->assertStringContainsString('#google_error=failed', $handoff);
        $this->assertDatabaseCount('users', 1);
    }

    public function test_google_sign_in_rejects_an_id_token_for_another_client(): void
    {
        $this->fakeGoogleToken(
            'google-user-123',
            'google@example.com',
            'Google Buyer',
            true,
            'another-google-client.apps.googleusercontent.com'
        );

        $handoff = $this->completeGoogleCallback();

        $this->assertStringContainsString('#google_error=failed', $handoff);
        $this->assertDatabaseCount('users', 0);
    }

    public function test_google_callback_handles_cancellation_and_invalid_state(): void
    {
        $this->get('/auth/google/callback?error=access_denied')
            ->assertRedirect('http://localhost:5173/login#google_error=cancelled');

        $this->get('/auth/google/callback?code=authorization-code&state=invalid')
            ->assertRedirect('http://localhost:5173/login#google_error=failed');
    }

    private function fakeGoogleToken(
        string $subject,
        string $email,
        string $name,
        bool $emailVerified = true,
        ?string $audience = null
    ): void {
        $this->beginGoogleAuthorization();
        $idToken = JWT::encode([
            'iss' => 'https://accounts.google.com',
            'aud' => $audience ?? config('services.google.client_id'),
            'sub' => $subject,
            'email' => $email,
            'email_verified' => $emailVerified,
            'name' => $name,
            'nonce' => $this->googleNonce,
            'iat' => now()->timestamp,
            'exp' => now()->addMinutes(5)->timestamp,
        ], $this->privateKey, 'RS256', 'test-google-key');

        Http::fake([
            'https://oauth2.googleapis.com/token' => Http::response([
                'access_token' => 'google-access-token',
                'id_token' => $idToken,
                'token_type' => 'Bearer',
                'expires_in' => 300,
            ]),
            'https://www.googleapis.com/oauth2/v3/certs' => Http::response([
                'keys' => [$this->jwk],
            ]),
        ]);
    }

    private function completeGoogleCallback(): string
    {
        $this->beginGoogleAuthorization();

        $handoff = $this->get('/auth/google/callback?'.http_build_query([
            'state' => $this->googleState,
            'code' => 'test-authorization-code',
        ]))->headers->get('Location');
        $this->googleState = null;
        $this->googleNonce = null;

        return $handoff;
    }

    private function beginGoogleAuthorization(): void
    {
        if ($this->googleState !== null) {
            return;
        }

        $this->get('/auth/google/redirect');
        $this->googleState = session('google_oauth_state');
        $this->googleNonce = session('google_oauth_nonce');
    }

    private function fixturePrivateKey(): string
    {
        return <<<'PEM'
-----BEGIN PRIVATE KEY-----
MIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQCw1I96SSs6H7rx
9Hm7jS05U+uKt8kUjC7Qz9wByndcZ4BoBC/zz302hgK93HE2uiGT0YKgf4ZSRTqE
ajer9SNcEC3uxyFj88f6GmcJS1y7ZqHKRrHC12z0EDTG5ydqfPNduqOWS24iovJM
4ESMb4cYEKrtpWXdrZ/kjQzhyQfqoBphITzZ9wETomCqvTux+GAwZJ24b5M829xV
R1Ob5MwKkhdFmgSCRoIbAvK9PD8NKPQYmnOAVcY79rrsevL04R4LkNe+pEOkYmJB
684ETEAAV0kVikGFixlq9IDJekvCtFgmLDrla9X8L8MrWCo0lGDTcX7nspCcoF0N
Gz9rJvQFAgMBAAECggEAIna7JAVAtIpcoC2a0C/6wXKWtKmPOj78HNx2L68rRkox
35P5WJZ2+/pwbFqbgiQSyUGLKQbRwhUWC5q8EPqtEpNgsGoFGvr3XcppjIkwoKGn
JMpUePoNlR/XeXCx4PJLaFgo6/D1nTCO8ua+1XQjK1CMT9btnJ/rStsmyJaqwVJx
keUasNZwRpg9s3lEApWkK1xb9aQsU/ikr1oD9X6zbVVZDwsOExC1ZmmYk732ttdj
G7z2Oz2GQTVCxtnGwm9M16DiArFByYIjCe5zUYHz0UIWPXVaz+7VdPWO+NarYJqt
9zZBgjNJQFiGGLz6zn+zk0gyEqourOFR82Yp8pKiXQKBgQDrzcmnosqJ/D1U95lE
d0b1i88hxjyXo4NOJB7HM2YeEe8hCM+U/CQ5v7GPRDZl6jJ42Y4yAv7FZ7jGgtmr
V2KMdke5cRpLgCJA60JKkRMIyGLg3yO6sg0IQuBIFyCkaW2//kmPmYuVCPIuXdGp
ieHVuYGRGnRmTDkiXQxK58sX4wKBgQC/+bl/aSLxXl/Exp9L1KovrbFL4nu8pLC/
k4gp+Ge7lEoWKC9dvnojfx0O8pvGeyq2bbmVAHD31eAJdGv0fuN+/D+QwLdvhKKl
qAEDVzgRGAyg0i1cVKwJQ5jDLkyAa9BQPwzDdU63umKXKZ495XijxhCcWkuWOG7J
4BjzA+X49wKBgHacz2D5rDP4o8lHutsLvK/rIcf1dak5YOU/mhPNsQJTNxxA2Foy
8u3xlRlh0JM3WSgdFz/k7c7Su8lvLJrZnALXxIBtejKcQ56wOGpVy2NRmRtQYyKY
SaHsMfFRYOQS/FflS49mRyYyl8/m9X34k5b0d05MJl0G3n6Am5xaOHjNAoGBALA7
zPlVB/nyfBJFkEjp0s3wMtmJ8bOssIE+K3r0Ci5eJGEQxOLXEILzlzZ4q15bBUvx
kLNjc1Fg6sljMhOCRM/3O1dkQ0FBzpoqj7uEXvj6TeV47KFdLY1Xm65aG2qtDtAM
AWiRkREDLqy8TQNfXA9krS0Li2Y9Kh9y9RRqWLzjAoGBALb8b0M/23i4FwiypkDO
NMw0iHoLzZzOvPI77YsOyofSzKSZLpIQg2Pov4Alr54n2Nlxyv9Cq7zLzG2l65ez
48PR2OFFZhITStbzmbg+wCZUQzcXsysa1of45WaInz2K03RJOm1XOSwE0CD80rTq
ZNPo3t7TlGatewIRgmb6Ierz
-----END PRIVATE KEY-----
PEM;
    }
}
