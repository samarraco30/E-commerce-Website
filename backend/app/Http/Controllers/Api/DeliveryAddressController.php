<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\DeliveryAddress;
use App\Models\PhilippinePostalCode;
use App\Services\PhilippineAddressHierarchy;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class DeliveryAddressController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        return response()->json([
            'data' => $request->user()->deliveryAddresses()
                ->orderByDesc('is_default')
                ->orderBy('created_at')
                ->get()
                ->map(fn (DeliveryAddress $address) => $this->present($address)),
        ]);
    }

    public function store(Request $request, PhilippineAddressHierarchy $hierarchy): JsonResponse
    {
        $validated = $this->validatedAddress($request);
        $location = $hierarchy->resolve($validated, requireSelection: true);
        $validated = $this->withLocationNames($validated, $location);

        $user = $request->user();
        $address = DB::transaction(function () use ($validated, $user) {
            $isDefault = ! $user->deliveryAddresses()->exists()
                || ($validated['isDefault'] ?? false);

            if ($isDefault) {
                $user->deliveryAddresses()->update(['is_default' => false]);
            }

            return $user->deliveryAddresses()->create([
                'label' => $validated['label'],
                'full_name' => $validated['fullName'],
                'email' => $validated['email'],
                'phone' => $validated['phone'],
                'address' => $validated['address'],
                'house_number' => $validated['houseNumber'] ?? null,
                'street' => $validated['street'] ?? null,
                'building_subdivision' => $validated['buildingSubdivision'] ?? null,
                'barangay' => $validated['barangay'] ?? '',
                'city' => $validated['city'],
                'province' => $validated['province'] ?? '',
                'postal_code' => $validated['postalCode'] ?? '',
                'country' => $validated['country'] ?? 'Philippines',
                'region_code' => $validated['regionCode'] ?? null,
                'province_code' => $validated['provinceCode'] ?? null,
                'city_municipality_code' => $validated['cityMunicipalityCode'] ?? null,
                'submunicipality_code' => $validated['submunicipalityCode'] ?? null,
                'barangay_code' => $validated['barangayCode'] ?? null,
                'region_name' => $validated['regionName'] ?? '',
                'submunicipality_name' => $validated['submunicipalityName'] ?? '',
                'delivery_notes' => $validated['deliveryNotes'] ?? null,
                'latitude' => $validated['latitude'],
                'longitude' => $validated['longitude'],
                'location_accuracy' => $validated['locationAccuracy'],
                'is_default' => $isDefault,
            ]);
        });

        return response()->json([
            'data' => $this->present($address),
        ], 201);
    }

    public function update(Request $request, int $address, PhilippineAddressHierarchy $hierarchy): JsonResponse
    {
        $validated = $request->validate([
            'label' => ['sometimes', 'required', 'string', 'max:40'],
            'isDefault' => ['sometimes', 'boolean'],
        ]);

        $user = $request->user();
        $deliveryAddress = $user->deliveryAddresses()->findOrFail($address);
        $addressFieldsIncluded = $request->hasAny([
            'fullName', 'email', 'phone', 'address', 'houseNumber', 'street',
            'buildingSubdivision', 'country', 'regionCode', 'provinceCode',
            'cityMunicipalityCode', 'submunicipalityCode', 'barangayCode',
            'latitude', 'longitude',
        ]);
        if ($addressFieldsIncluded) {
            $validated = array_merge($validated, $this->validatedAddress($request));
            $location = $hierarchy->resolve($validated, requireSelection: true);
            $validated = $this->withLocationNames($validated, $location);
        }

        DB::transaction(function () use ($validated, $user, $deliveryAddress, $addressFieldsIncluded) {
            if (array_key_exists('label', $validated)) {
                $deliveryAddress->label = $validated['label'];
            }

            if ($addressFieldsIncluded) {
                $deliveryAddress->fill([
                    'full_name' => $validated['fullName'],
                    'email' => $validated['email'],
                    'phone' => $validated['phone'],
                    'address' => $validated['address'],
                    'house_number' => $validated['houseNumber'] ?? null,
                    'street' => $validated['street'] ?? null,
                    'building_subdivision' => $validated['buildingSubdivision'] ?? null,
                    'barangay' => $validated['barangay'] ?? '',
                    'city' => $validated['city'],
                    'province' => $validated['province'] ?? '',
                    'postal_code' => $validated['postalCode'] ?? '',
                    'country' => $validated['country'] ?? 'Philippines',
                    'region_code' => $validated['regionCode'] ?? null,
                    'province_code' => $validated['provinceCode'] ?? null,
                    'city_municipality_code' => $validated['cityMunicipalityCode'] ?? null,
                    'submunicipality_code' => $validated['submunicipalityCode'] ?? null,
                    'barangay_code' => $validated['barangayCode'] ?? null,
                    'region_name' => $validated['regionName'] ?? '',
                    'submunicipality_name' => $validated['submunicipalityName'] ?? '',
                    'delivery_notes' => $validated['deliveryNotes'] ?? null,
                    'latitude' => $validated['latitude'],
                    'longitude' => $validated['longitude'],
                    'location_accuracy' => $validated['locationAccuracy'],
                ]);
            }

            if (($validated['isDefault'] ?? false) === true) {
                $user->deliveryAddresses()->update(['is_default' => false]);
                $deliveryAddress->is_default = true;
            } elseif (array_key_exists('isDefault', $validated)) {
                $deliveryAddress->is_default = false;
            }

            $deliveryAddress->save();
        });

        return response()->json([
            'data' => $this->present($deliveryAddress->refresh()),
        ]);
    }

    public function destroy(Request $request, int $address): JsonResponse
    {
        $user = $request->user();
        $deliveryAddress = $user->deliveryAddresses()->findOrFail($address);
        $wasDefault = $deliveryAddress->is_default;

        DB::transaction(function () use ($deliveryAddress, $user, $wasDefault) {
            $deliveryAddress->delete();

            if ($wasDefault) {
                $nextAddress = $user->deliveryAddresses()
                    ->orderBy('created_at')
                    ->first();

                if ($nextAddress) {
                    $nextAddress->update(['is_default' => true]);
                }
            }
        });

        return response()->json([
            'data' => $user->deliveryAddresses()
                ->orderByDesc('is_default')
                ->orderBy('created_at')
                ->get()
                ->map(fn (DeliveryAddress $item) => $this->present($item)),
        ]);
    }

    private function present(DeliveryAddress $address): array
    {
        return [
            'id' => $address->id,
            'label' => $address->label,
            'fullName' => $address->full_name,
            'email' => $address->email,
            'phone' => $address->phone,
            'address' => $address->address,
            'houseNumber' => $address->house_number ?? '',
            'street' => $address->street ?? '',
            'buildingSubdivision' => $address->building_subdivision ?? '',
            'barangay' => $address->barangay,
            'city' => $address->city,
            'province' => $address->province ?? '',
            'postalCode' => $address->postal_code,
            'country' => $address->country ?? 'Philippines',
            'regionCode' => $address->region_code,
            'region' => $address->region_name ?? '',
            'provinceCode' => $address->province_code,
            'cityMunicipalityCode' => $address->city_municipality_code,
            'submunicipalityCode' => $address->submunicipality_code,
            'submunicipality' => $address->submunicipality_name ?? '',
            'barangayCode' => $address->barangay_code,
            'deliveryNotes' => $address->delivery_notes ?? '',
            'latitude' => $address->latitude,
            'longitude' => $address->longitude,
            'locationAccuracy' => $address->location_accuracy,
            'isDefault' => $address->is_default,
        ];
    }

    private function validatedAddress(Request $request): array
    {
        $request->mergeIfMissing(['country' => 'Philippines']);
        $validated = $request->validate([
            'label' => ['required', 'string', 'max:40'],
            'fullName' => ['required', 'string', 'max:120'],
            'email' => ['required', 'email', 'max:255'],
            'phone' => ['required', 'string', 'regex:/^[0-9]{11}$/'],
            'address' => ['nullable', 'string', 'max:255'],
            'houseNumber' => ['nullable', 'string', 'max:120'],
            'street' => ['nullable', 'string', 'max:180'],
            'buildingSubdivision' => ['nullable', 'string', 'max:180'],
            'barangay' => ['nullable', 'string', 'max:120'],
            'city' => ['required', 'string', 'max:120'],
            'province' => ['nullable', 'string', 'max:120'],
            'postalCode' => ['nullable', 'string', 'max:20'],
            'country' => ['required', 'string', 'in:Philippines'],
            'regionCode' => ['nullable', 'string', 'size:10'],
            'provinceCode' => ['nullable', 'string', 'size:10'],
            'cityMunicipalityCode' => ['nullable', 'string', 'size:10'],
            'submunicipalityCode' => ['nullable', 'string', 'size:10'],
            'barangayCode' => ['nullable', 'string', 'size:10'],
            'deliveryNotes' => ['nullable', 'string', 'max:500'],
            'latitude' => ['required', 'numeric', 'between:-90,90'],
            'longitude' => ['required', 'numeric', 'between:-180,180'],
            'locationAccuracy' => ['required', 'string', 'in:barangay,approximate,manual'],
            'locationConfirmed' => ['required', 'accepted'],
            'isDefault' => ['sometimes', 'boolean'],
        ]);
        $streetAddress = $this->formatStreetAddress($validated);
        if ($streetAddress === '') {
            throw ValidationException::withMessages([
                'houseNumber' => 'Enter a house number, street, building, or subdivision.',
            ]);
        }
        $validated['address'] = $streetAddress;

        return $validated;
    }

    private function withLocationNames(array $validated, array $location): array
    {
        if (! $location) {
            return $validated;
        }

        $postalCode = $validated['postalCode'] ?? '';
        if ($postalCode === '') {
            $codesQuery = PhilippinePostalCode::query()
                ->where('city_municipality_code', $location['cityMunicipalityCode'])
                ->where('is_active', true);
            $hasBarangayCodes = (clone $codesQuery)
                ->where('barangay_code', $location['barangayCode'])
                ->exists();
            $codes = $codesQuery
                ->where('barangay_code', $hasBarangayCodes ? $location['barangayCode'] : null)
                ->distinct()
                ->pluck('postal_code');
            if ($codes->count() === 1) {
                $postalCode = $codes->first();
            }
        }

        return [
            ...$validated,
            ...$location,
            'barangay' => $location['barangayName'],
            'city' => $location['cityName'],
            'province' => $location['provinceName'],
            'postalCode' => $postalCode,
        ];
    }

    private function formatStreetAddress(array $address): string
    {
        if (filled($address['address'] ?? null)) {
            return trim($address['address']);
        }

        return implode(', ', array_filter([
            trim((string) ($address['houseNumber'] ?? '')),
            trim((string) ($address['buildingSubdivision'] ?? '')),
            trim((string) ($address['street'] ?? '')),
        ]));
    }
}
