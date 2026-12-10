<?php

namespace App\Services;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use RuntimeException;

class HitPayGateway
{
    /**
     * @throws ConnectionException
     */
    public function createGcashPayment(array $data): array
    {
        $apiKey = (string) config('hitpay.api_key');
        if ($apiKey === '') {
            throw new RuntimeException('HitPay is not configured. Add HITPAY_API_KEY to the backend environment.');
        }

        $response = Http::asForm()
            ->acceptJson()
            ->withHeaders([
                'X-BUSINESS-API-KEY' => $apiKey,
                'X-Requested-With' => 'XMLHttpRequest',
            ])
            ->timeout((int) config('hitpay.timeout', 15))
            ->post(rtrim((string) config('hitpay.api_url'), '/').'/v1/payment-requests', [
                'amount' => number_format((float) $data['amount'], 2, '.', ''),
                'currency' => 'PHP',
                'email' => $data['email'],
                'name' => $data['name'],
                'purpose' => 'ALT F4 order payment',
                'reference_number' => $data['reference_number'],
                'redirect_url' => $data['redirect_url'],
                'allow_repeated_payments' => 'false',
                'payment_methods[]' => 'gcash',
            ]);

        if (! $response->successful()) {
            throw new RuntimeException('HitPay could not create the GCash payment request (HTTP '.$response->status().').');
        }

        $payment = $response->json();
        if (! is_array($payment)
            || ! is_string($payment['id'] ?? null)
            || ! is_string($payment['url'] ?? null)
            || ! $this->isHitPayCheckoutUrl($payment['url'])) {
            throw new RuntimeException('HitPay returned an invalid GCash checkout response.');
        }

        return [
            'id' => $payment['id'],
            'url' => $payment['url'],
        ];
    }

    public function verifyWebhook(string $rawBody, ?string $signature): bool
    {
        $salt = (string) config('hitpay.salt');
        if ($salt === '' || ! is_string($signature) || $signature === '') {
            return false;
        }

        return hash_equals(hash_hmac('sha256', $rawBody, $salt), $signature);
    }

    private function isHitPayCheckoutUrl(string $url): bool
    {
        $host = parse_url($url, PHP_URL_HOST);
        $scheme = parse_url($url, PHP_URL_SCHEME);

        return $scheme === 'https'
            && is_string($host)
            && in_array(strtolower($host), [
                'securecheckout.hit-pay.com',
                'securecheckout.sandbox.hit-pay.com',
            ], true);
    }
}
