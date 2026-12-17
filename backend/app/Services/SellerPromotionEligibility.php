<?php

namespace App\Services;

use App\Models\SellerApplication;
use Illuminate\Support\Str;

class SellerPromotionEligibility
{
    public function allows(SellerApplication $application): bool
    {
        $details = $application->application_data ?? [];
        $city = $this->normalize((string) ($details['pickupCity'] ?? ''));
        $province = $this->normalize((string) ($details['pickupProvince'] ?? ''));

        $city = preg_replace('/^(?:municipalityof)|(?:municipality|city|bulacan)$/', '', $city) ?? $city;
        $province = preg_replace('/^(?:provinceof)|province$/', '', $province) ?? $province;

        if ($city === '' || $province === '') {
            $address = Str::ascii(Str::lower((string) ($details['pickupAddress'] ?? '')));
            if ($city === '' && preg_match('/\b(?:sta\.?\s*maria|santa\s*maria)\b/', $address)) {
                $city = 'stamaria';
            }
            if ($province === '' && preg_match('/\bbulacan\b/', $address)) {
                $province = 'bulacan';
            }
        }

        return in_array($city, ['stamaria', 'santamaria'], true) && $province === 'bulacan';
    }

    private function normalize(string $value): string
    {
        return preg_replace('/[^a-z]/', '', Str::ascii(Str::lower($value))) ?? '';
    }
}
