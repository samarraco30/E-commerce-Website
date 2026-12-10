<?php

namespace App\Services;

use App\Models\PhilippineBarangay;
use App\Models\PhilippineCityMunicipality;
use App\Models\PhilippineProvince;
use App\Models\PhilippineRegion;
use App\Models\PhilippineSubmunicipality;
use Illuminate\Validation\ValidationException;

class PhilippineAddressHierarchy
{
    public function resolve(array $address, string $prefix = '', bool $requireSelection = false): array
    {
        $codes = [
            'regionCode' => $address['regionCode'] ?? null,
            'provinceCode' => $address['provinceCode'] ?? null,
            'cityMunicipalityCode' => $address['cityMunicipalityCode'] ?? null,
            'submunicipalityCode' => $address['submunicipalityCode'] ?? null,
            'barangayCode' => $address['barangayCode'] ?? null,
        ];
        $selectedCodes = array_filter($codes, fn ($code) => filled($code));
        if (strcasecmp(trim((string) ($address['country'] ?? 'Philippines')), 'Philippines') !== 0) {
            if ($selectedCodes) {
                throw ValidationException::withMessages([
                    $prefix.'regionCode' => 'Select Philippine locations only for a Philippine address.',
                ]);
            }

            return [];
        }

        if (! $selectedCodes) {
            if ($requireSelection && strcasecmp(trim((string) ($address['country'] ?? 'Philippines')), 'Philippines') === 0) {
                throw ValidationException::withMessages([
                    $prefix.'regionCode' => 'Select a Philippine region, province where applicable, city/municipality, and barangay.',
                ]);
            }

            return [];
        }

        foreach (['regionCode', 'cityMunicipalityCode', 'barangayCode'] as $requiredField) {
            if (! filled($codes[$requiredField])) {
                throw ValidationException::withMessages([
                    $prefix.$requiredField => 'Complete the region, city/municipality, and barangay selections.',
                ]);
            }
        }

        $region = PhilippineRegion::query()->where('is_active', true)->find($codes['regionCode']);
        if (! $region) {
            throw ValidationException::withMessages([
                $prefix.'regionCode' => 'Select a valid Philippine region.',
            ]);
        }

        $city = PhilippineCityMunicipality::query()
            ->where('is_active', true)
            ->where('region_code', $region->code)
            ->find($codes['cityMunicipalityCode']);
        if (! $city) {
            throw ValidationException::withMessages([
                $prefix.'cityMunicipalityCode' => 'Select a city or municipality within the selected region.',
            ]);
        }

        $province = null;
        if ($city->province_code) {
            if (! filled($codes['provinceCode'])) {
                throw ValidationException::withMessages([
                    $prefix.'provinceCode' => 'Select the province for this city or municipality.',
                ]);
            }

            $province = PhilippineProvince::query()
                ->where('is_active', true)
                ->where('region_code', $region->code)
                ->find($codes['provinceCode']);
            if (! $province || $province->code !== $city->province_code) {
                throw ValidationException::withMessages([
                    $prefix.'provinceCode' => 'Select the province for this city or municipality.',
                ]);
            }
        } elseif (filled($codes['provinceCode'])) {
            throw ValidationException::withMessages([
                $prefix.'provinceCode' => 'This independent city does not belong to a province.',
            ]);
        }

        $submunicipality = null;
        if (filled($codes['submunicipalityCode'])) {
            $submunicipality = PhilippineSubmunicipality::query()
                ->where('is_active', true)
                ->where('city_municipality_code', $city->code)
                ->find($codes['submunicipalityCode']);
            if (! $submunicipality) {
                throw ValidationException::withMessages([
                    $prefix.'submunicipalityCode' => 'Select a submunicipality within the selected city.',
                ]);
            }
        } elseif ($city->submunicipalities()->where('is_active', true)->exists()) {
            throw ValidationException::withMessages([
                $prefix.'submunicipalityCode' => 'Select a submunicipality within the selected city.',
            ]);
        }

        $barangay = PhilippineBarangay::query()
            ->where('is_active', true)
            ->where('city_municipality_code', $city->code)
            ->where('submunicipality_code', $submunicipality?->code)
            ->find($codes['barangayCode']);
        if (! $barangay) {
            throw ValidationException::withMessages([
                $prefix.'barangayCode' => 'Select a barangay within the selected city or municipality.',
            ]);
        }

        return [
            'regionCode' => $region->code,
            'regionName' => $region->name,
            'provinceCode' => $province?->code,
            'provinceName' => $province?->name ?? '',
            'cityMunicipalityCode' => $city->code,
            'cityName' => $city->name,
            'submunicipalityCode' => $submunicipality?->code,
            'submunicipalityName' => $submunicipality?->name ?? '',
            'barangayCode' => $barangay->code,
            'barangayName' => $barangay->name,
        ];
    }
}
