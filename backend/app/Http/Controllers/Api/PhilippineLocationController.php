<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\PhilippineBarangay;
use App\Models\PhilippineCityMunicipality;
use App\Models\PhilippinePostalCode;
use App\Models\PhilippineProvince;
use App\Models\PhilippineRegion;
use App\Models\PhilippineSubmunicipality;
use App\Services\PhilippineAddressHierarchy;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\RequestException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;

class PhilippineLocationController extends Controller
{
    public function mapSearch(Request $request, PhilippineAddressHierarchy $hierarchy): JsonResponse
    {
        $validated = $request->validate([
            'regionCode' => ['required', 'string', 'size:10'],
            'provinceCode' => ['nullable', 'string', 'size:10'],
            'cityMunicipalityCode' => ['required', 'string', 'size:10'],
            'submunicipalityCode' => ['nullable', 'string', 'size:10'],
            'barangayCode' => ['required', 'string', 'size:10'],
        ]);
        $location = $hierarchy->resolve([
            ...$validated,
            'country' => 'Philippines',
        ], requireSelection: true);
        $query = implode(', ', array_filter([
            $location['barangayName'],
            $location['submunicipalityName'],
            $location['cityName'],
            $location['provinceName'],
            $location['regionName'],
            'Philippines',
        ]));
        $cacheKey = 'psgc:map-search:'.sha1($query);

        try {
            $result = Cache::remember($cacheKey, now()->addDays(30), function () use ($query, $location) {
                $response = Http::acceptJson()
                    ->withUserAgent('TuklasMarketplace/1.0 ('.config('app.url').')')
                    ->timeout(8)
                    ->get('https://nominatim.openstreetmap.org/search', [
                        'q' => $query,
                        'format' => 'jsonv2',
                        'addressdetails' => 1,
                        'limit' => 5,
                    ])
                    ->throw();
                $barangayName = $this->normalizePlaceName($location['barangayName']);
                $barangayAddressKeys = [
                    'suburb', 'neighbourhood', 'quarter', 'village', 'hamlet',
                    'city_district', 'borough', 'locality',
                ];

                return collect($response->json())
                    ->filter(fn ($place) => is_array($place)
                        && is_numeric($place['lat'] ?? null)
                        && is_numeric($place['lon'] ?? null))
                    ->map(function (array $place) use ($barangayName, $barangayAddressKeys, $query) {
                        $address = (array) ($place['address'] ?? []);
                        $addressNames = collect($barangayAddressKeys)
                            ->map(fn (string $key) => $address[$key] ?? null)
                            ->filter()
                            ->map(fn (string $name) => $this->normalizePlaceName($name));
                        $precision = $addressNames->contains($barangayName)
                            ? 'barangay'
                            : 'approximate';

                        return [
                            'latitude' => (float) $place['lat'],
                            'longitude' => (float) $place['lon'],
                            'displayName' => $place['display_name'] ?? $query,
                            'precision' => $precision,
                        ];
                    })
                    ->sortBy(fn (array $place) => $place['precision'] === 'barangay' ? 0 : 1)
                    ->values()
                    ->all();
            });
        } catch (ConnectionException|RequestException $exception) {
            report($exception);

            return response()->json([
                'message' => 'Map search is temporarily unavailable. You can still locate and pin the address manually.',
            ], 503);
        }

        return response()->json(['data' => $result]);
    }

    private function normalizePlaceName(string $name): string
    {
        return Str::of($name)
            ->ascii()
            ->lower()
            ->replaceMatches('/[^a-z0-9]+/', ' ')
            ->replaceMatches('/^(barangay|brgy)\s+/', '')
            ->replaceMatches('/\s+(barangay|brgy)$/', '')
            ->trim()
            ->toString();
    }

    public function regions(): JsonResponse
    {
        return $this->cached('regions', fn () => PhilippineRegion::query()
            ->where('is_active', true)
            ->orderBy('name')
            ->get(['code', 'name']));
    }

    public function provinces(string $region): JsonResponse
    {
        abort_unless(PhilippineRegion::query()->where('is_active', true)->whereKey($region)->exists(), 404);

        return $this->cached("regions.{$region}.provinces", fn () => PhilippineProvince::query()
            ->where('region_code', $region)
            ->where('is_active', true)
            ->orderBy('name')
            ->get(['code', 'name']));
    }

    public function independentCities(string $region): JsonResponse
    {
        abort_unless(PhilippineRegion::query()->where('is_active', true)->whereKey($region)->exists(), 404);

        return $this->cached("regions.{$region}.independent-cities", fn () => $this->cityOptions(
            PhilippineCityMunicipality::query()
                ->where('region_code', $region)
                ->whereNull('province_code')
        ));
    }

    public function cities(string $province): JsonResponse
    {
        abort_unless(PhilippineProvince::query()->where('is_active', true)->whereKey($province)->exists(), 404);

        return $this->cached("provinces.{$province}.cities", fn () => $this->cityOptions(
            PhilippineCityMunicipality::query()->where('province_code', $province)
        ));
    }

    public function barangays(string $city): JsonResponse
    {
        abort_unless(PhilippineCityMunicipality::query()->where('is_active', true)->whereKey($city)->exists(), 404);
        $submunicipality = request()->query('submunicipality');
        if ($submunicipality && ! PhilippineSubmunicipality::query()
            ->where('is_active', true)
            ->where('city_municipality_code', $city)
            ->whereKey($submunicipality)
            ->exists()) {
            abort(404, 'The submunicipality does not belong to the selected city.');
        }

        $cacheKey = "cities.{$city}.barangays.".($submunicipality ?: 'direct');

        return $this->cached($cacheKey, fn () => PhilippineBarangay::query()
            ->where('city_municipality_code', $city)
            ->where('submunicipality_code', $submunicipality)
            ->where('is_active', true)
            ->orderBy('name')
            ->get(['code', 'name']));
    }

    public function submunicipalities(string $city): JsonResponse
    {
        abort_unless(PhilippineCityMunicipality::query()->where('is_active', true)->whereKey($city)->exists(), 404);

        return $this->cached("cities.{$city}.submunicipalities", fn () => PhilippineSubmunicipality::query()
            ->where('city_municipality_code', $city)
            ->where('is_active', true)
            ->orderBy('name')
            ->get(['code', 'name']));
    }

    public function postalCodes(string $city): JsonResponse
    {
        abort_unless(PhilippineCityMunicipality::query()->where('is_active', true)->whereKey($city)->exists(), 404);
        $barangay = request()->query('barangay');
        if ($barangay && ! PhilippineBarangay::query()
            ->where('is_active', true)
            ->where('city_municipality_code', $city)
            ->whereKey($barangay)
            ->exists()) {
            abort(404, 'The barangay does not belong to the selected city or municipality.');
        }

        $cacheKey = "cities.{$city}.postal-codes.".($barangay ?: 'all');

        return $this->cached($cacheKey, function () use ($city, $barangay) {
            $query = PhilippinePostalCode::query()
                ->where('city_municipality_code', $city)
                ->where('is_active', true);

            if ($barangay) {
                $hasBarangayCodes = (clone $query)->where('barangay_code', $barangay)->exists();
                $query->where('barangay_code', $hasBarangayCodes ? $barangay : null);
            }

            return $query->orderBy('postal_code')
                ->get(['postal_code'])
                ->unique('postal_code')
                ->values()
                ->map(fn (PhilippinePostalCode $postalCode) => ['code' => $postalCode->postal_code, 'name' => $postalCode->postal_code]);
        });
    }

    private function cityOptions(Builder $query): Collection
    {
        return $query->where('is_active', true)
            ->orderBy('name')
            ->get(['code', 'name', 'type', 'classification'])
            ->map(fn (PhilippineCityMunicipality $city) => [
                'code' => $city->code,
                'name' => $city->name,
                'label' => $city->classification === 'special_geographic_area'
                    ? $city->name.' (BARMM Special Geographic Area)'
                    : $city->name,
                'type' => $city->type,
                'classification' => $city->classification,
            ]);
    }

    private function cached(string $key, callable $callback): JsonResponse
    {
        $version = Cache::get('psgc:cache-version', 'initial');
        $data = Cache::remember("psgc:{$version}:{$key}", now()->addDay(), $callback);

        return response()->json(['data' => $data]);
    }
}
