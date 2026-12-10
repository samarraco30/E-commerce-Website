<?php

namespace App\Services;

use App\Models\SellerApplication;
use Illuminate\Support\Str;

class SellerPromotionEligibility
{
    public function allows(SellerApplication $application): bool
    {
        $details = $application->application_data ?? [];
        $city = Str::lower(preg_replace('/[^a-z]/i', '', (string) ($details['pickupCity'] ?? '')));
        $province = Str::lower(preg_replace('/[^a-z]/i', '', (string) ($details['pickupProvince'] ?? '')));

        return in_array($city, ['stamaria', 'santamaria'], true) && $province === 'bulacan';
    }
}
