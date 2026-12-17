<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ProductReview;
use App\Models\SellerDiscount;
use App\Models\SellerInventoryBatch;
use App\Services\SellerPromotionEligibility;
use App\Models\SellerApplication;
use App\Models\SellerProduct;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\StreamedResponse;

class SellerController extends Controller
{
    private const SANTA_MARIA_BARANGAYS = [
        'Bagbaguin',
        'Balasing',
        'Buenavista',
        'Bulac',
        'Camangyanan',
        'Catmon',
        'Caypombo',
        'Caysio',
        'Guyong',
        'Lalakhan',
        'Mag-asawang Sapa',
        'Mahabang Parang',
        'Manggahan',
        'Parada',
        'Poblacion',
        'Pulong Buhangin',
        'San Gabriel',
        'San Jose Patag',
        'San Vicente',
        'Santa Clara',
        'Santa Cruz',
        'Silangan',
        'Sto. Tomas',
        'Tumana',
    ];

    private const CATEGORIES = [
        'Agricultural Products',
        'Food & Beverages',
        'Local Delicacies',
        'Handicrafts',
        'Poultry & Livestock',
        'Pasalubong',
    ];

    private const GOVERNMENT_ID_TYPES = [
        'Philippine National ID (PhilSys)',
        "Driver's License (LTO)",
        'Philippine Passport',
        'UMID / SSS ID',
    ];

    private const DOCUMENT_FIELDS = [
        'governmentId',
        'proofBusinessAddress',
        'customerTransactionScreenshots',
        'leaseContract',
        'locationSketch',
        'businessRegistration',
        'mayorPermit',
        'barangayClearance',
        'zoningClearance',
        'fireSafetyCertificate',
        'occupancyPermit',
        'sanitaryPermit',
    ];

    public function application(Request $request): JsonResponse
    {
        $application = $request->user()->sellerApplication()->first();

        return response()->json([
            'data' => $application ? $this->applicationData($application) : null,
            'testingAvailable' => app()->environment('local'),
        ]);
    }

    public function saveProgressDraft(Request $request): JsonResponse
    {
        $stepInput = $request->validate([
            'completedStep' => ['required', 'integer', Rule::in([1, 4])],
        ]);
        $completedStep = (int) $stepInput['completedStep'];
        $user = $request->user();
        $existing = $user->sellerApplication()->first();
        abort_if(
            $existing && ! in_array($existing->status, ['draft', 'rejected'], true),
            409,
            'An application is already being reviewed or approved.'
        );

        if ($completedStep === 1) {
            $existingDocuments = $existing?->documents ?? [];
            $existingDetails = $existing?->application_data ?? [];
            $governmentIdStatus = $existingDetails['documentStatuses']['governmentId'] ?? '';
            $governmentIdTypeChanged = isset($existingDetails['governmentIdType'])
                && $existingDetails['governmentIdType'] !== $request->input('governmentIdType');
            $governmentIdRequired = empty($existingDocuments['governmentId'])
                || in_array($governmentIdStatus, ['rejected', 'resubmission_required'], true)
                || $governmentIdTypeChanged;
            $validated = $request->validate([
                'firstName' => ['required', 'string', 'max:80'],
                'middleName' => ['nullable', 'string', 'max:80'],
                'lastName' => ['required', 'string', 'max:80'],
                'dateOfBirth' => ['required', 'date', 'before_or_equal:'.now()->subYears(18)->toDateString()],
                'gender' => ['nullable', Rule::in(['male', 'female', 'prefer_not_to_say'])],
                'emailAddress' => ['required', 'email', 'max:255'],
                'contactNumber' => ['required', 'string', 'regex:/^[0-9]{11}$/'],
                'governmentIdType' => ['required', 'string', Rule::in(self::GOVERNMENT_ID_TYPES)],
                'governmentId' => [
                    $governmentIdRequired ? 'required' : 'nullable',
                    'file',
                    'mimes:pdf,jpg,jpeg,png',
                    'max:5120',
                ],
            ], [
                'dateOfBirth.before_or_equal' => 'You must be at least 18 years old to apply as a seller.',
                'contactNumber.regex' => 'Enter a contact number using exactly 11 digits.',
                'governmentId.required' => 'Please upload a photo or scan of your government ID.',
                'governmentId.mimes' => 'Unsupported government ID file format.',
                'governmentId.max' => 'Government ID file must not exceed 5 MB.',
            ]);
        } else {
            $existingDetails = $existing?->application_data ?? [];
            abort_unless(
                (int) ($existingDetails['registrationStep'] ?? 0) >= 4
                    && ! empty($existingDetails['businessType'])
                    && ! empty($existingDetails['pickupAddress']),
                409,
                'Complete the shop profile and verification steps before saving payout details.'
            );
            $validated = $request->validate([
                'payoutMethod' => ['required', Rule::in(['gcash'])],
                'payoutAccountName' => ['required', 'string', 'max:180'],
                'payoutBank' => ['required', Rule::in(['GCash'])],
                'payoutAccountNumber' => ['required', 'string', 'max:120'],
                'fulfillmentOptions' => ['required', 'array', 'min:1', 'max:1'],
                'fulfillmentOptions.*' => [
                    'required',
                    'string',
                    'distinct',
                    Rule::in(['delivery']),
                ],
            ], [
                'fulfillmentOptions.required' => 'Choose at least one fulfillment option.',
                'fulfillmentOptions.min' => 'Choose at least one fulfillment option.',
            ]);
        }

        $progressFields = $completedStep === 1
            ? [
                'firstName',
                'middleName',
                'lastName',
                'dateOfBirth',
                'gender',
                'emailAddress',
                'contactNumber',
                'governmentIdType',
            ]
            : [
                'payoutMethod',
                'payoutAccountName',
                'payoutBank',
                'payoutAccountNumber',
                'fulfillmentOptions',
            ];
        $progressData = collect($validated)
            ->only($progressFields)
            ->map(fn ($value) => is_string($value) ? trim($value) : $value)
            ->all();

        $application = DB::transaction(function () use ($user, $progressData, $completedStep) {
            $user->newQuery()->whereKey($user->getKey())->lockForUpdate()->firstOrFail();
            $application = $user->sellerApplication()->lockForUpdate()->first();
            abort_if(
                $application && ! in_array($application->status, ['draft', 'rejected'], true),
                409,
                'An application is already being reviewed or approved.'
            );

            $existingDetails = $application?->application_data ?? [];
            if ($completedStep === 4) {
                abort_unless(
                    (int) ($existingDetails['registrationStep'] ?? 0) >= 4
                        && ! empty($existingDetails['businessType'])
                        && ! empty($existingDetails['pickupAddress']),
                    409,
                    'Complete the shop profile and verification steps before saving payout details.'
                );
            }

            $details = array_replace($existingDetails, $progressData, [
                'registrationStatus' => 'in_progress',
                'registrationStep' => $completedStep + 1,
            ]);
            $attributes = [
                'shop_name' => $application?->shop_name ?? '',
                'category' => $application?->category ?? '',
                'status' => 'draft',
                'application_data' => $details,
            ];
            if ($application) {
                $application->update($attributes);

                return $application->fresh();
            }

            return SellerApplication::create([
                'user_id' => $user->id,
                ...$attributes,
                'documents' => [],
            ]);
        });

        if ($completedStep === 1 && $request->hasFile('governmentId')) {
            $documents = $application->documents ?? [];
            $previousGovernmentId = $documents['governmentId'] ?? null;
            $path = $request->file('governmentId')->store("seller-applications/{$application->id}");
            if (! $path) {
                abort(500, 'The government ID could not be saved.');
            }

            $documents['governmentId'] = $path;
            $details = $application->application_data ?? [];
            $details['documentStatuses']['governmentId'] = 'pending_verification';
            $details['documentNames']['governmentId'] = $request->file('governmentId')->getClientOriginalName();
            $application->update([
                'documents' => $documents,
                'application_data' => $details,
            ]);
            if ($previousGovernmentId) {
                Storage::disk('local')->delete($previousGovernmentId);
            }
        }

        return response()->json([
            'message' => 'Your seller registration progress has been saved.',
            'data' => $this->applicationData($application->fresh()),
        ], $existing ? 200 : 201);
    }

    public function activateTestSeller(Request $request): JsonResponse
    {
        abort_unless(app()->environment('local'), 404);

        $user = $request->user();
        $application = $user->sellerApplication()->first();
        $shopName = mb_substr(trim($user->name).' Test Shop', 0, 120);
        $details = [
            'shopName' => $shopName,
            'category' => 'Agricultural Products',
            'businessName' => $shopName,
            'registrationType' => 'dti',
            'registrationNumber' => 'TEST-ONLY',
            'businessAddress' => 'Test address',
            'businessBarangay' => 'Poblacion',
            'businessCity' => 'Sta. Maria',
            'shopPhone' => $user->phone ?: '0000000000',
            'shopEmail' => $user->email,
            'shopeeAccount' => 'Local test account',
            'pickupAddress' => 'Test pickup address',
            'pickupBarangay' => 'Poblacion',
            'pickupCity' => 'Sta. Maria',
            'pickupProvince' => 'Bulacan',
            'payoutAccountName' => $user->name,
            'payoutBank' => 'Test only',
            'payoutAccountNumber' => 'TEST-ONLY',
        ];

        if ($application) {
            $application->update([
                'shop_name' => $shopName,
                'category' => 'Agricultural Products',
                'status' => 'approved',
                'application_data' => $details,
                'documents' => [],
                'reviewer_note' => 'Activated using the local-only test shortcut.',
                'reviewed_by' => null,
                'reviewed_at' => now(),
            ]);
        } else {
            $application = SellerApplication::create([
                'user_id' => $user->id,
                'shop_name' => $shopName,
                'category' => 'Agricultural Products',
                'status' => 'approved',
                'application_data' => $details,
                'documents' => [],
                'reviewer_note' => 'Activated using the local-only test shortcut.',
                'reviewed_at' => now(),
            ]);
        }

        return response()->json([
            'message' => 'Test seller activated. This shortcut is only available in local development.',
            'data' => $this->applicationData($application->fresh()),
        ]);
    }

    public function saveBusinessProfileDraft(Request $request): JsonResponse
    {
        $existing = $request->user()->sellerApplication()->first();
        abort_if(
            $existing && ! in_array($existing->status, ['draft', 'rejected'], true),
            409,
            'An application is already being reviewed or approved.'
        );

        $existingDetails = $existing?->application_data ?? [];
        $existingDocumentStatuses = $existingDetails['documentStatuses'] ?? [];
        $existingLogoPath = $existingDetails['shopLogoPath'] ?? null;
        $existingSamplePaths = $existingDetails['sampleProductPhotoPaths'] ?? [];
        $existingDocuments = $existing?->documents ?? [];
        $shopName = preg_replace('/\s+/u', ' ', trim((string) $request->input('shopName', ''))) ?? '';
        $description = trim((string) $request->input('description', ''));
        $normalizedInput = [
            'shopName' => $shopName,
            'description' => $description,
        ];
        foreach (['pickupAddress', 'pickupStreet', 'pickupBarangay', 'pickupCity', 'pickupProvince', 'storefrontAddress'] as $addressField) {
            if ($request->exists($addressField)) {
                $normalizedInput[$addressField] = preg_replace(
                    '/\s+/u',
                    ' ',
                    trim((string) $request->input($addressField))
                ) ?? '';
            }
        }
        if (array_key_exists('pickupStreet', $normalizedInput)
            && array_key_exists('pickupBarangay', $normalizedInput)
            && array_key_exists('pickupCity', $normalizedInput)
            && array_key_exists('pickupProvince', $normalizedInput)) {
            $normalizedInput['pickupAddress'] = implode(', ', [
                $normalizedInput['pickupStreet'],
                'Barangay '.$normalizedInput['pickupBarangay'],
                $normalizedInput['pickupCity'],
                $normalizedInput['pickupProvince'],
            ]);
        }
        $request->merge($normalizedInput);

        $hasVerificationData = $request->exists('pickupAddress')
            || $request->exists('removeDocuments')
            || collect(self::DOCUMENT_FIELDS)->contains(fn (string $field) => $request->hasFile($field));
        $businessType = $request->input('businessType');
        $verificationRequiredDocuments = $businessType === 'self_owned_business'
            ? ['proofBusinessAddress', 'customerTransactionScreenshots']
            : ['proofBusinessAddress'];
        $removedDocumentNames = $request->input('removeDocuments', []);
        $removedDocumentNames = is_array($removedDocumentNames) ? $removedDocumentNames : [];
        $sameAsPickupAddress = filter_var(
            $request->input('sameAsPickupAddress', true),
            FILTER_VALIDATE_BOOLEAN
        );
        $storefrontAddressRequired = $hasVerificationData
            && $businessType === 'physical_store_owner'
            && ! $sameAsPickupAddress;
        $businessDetailsRequirement = 'nullable';
        $shopLinkRequirement = $hasVerificationData && $businessType === 'self_owned_business'
            ? 'required'
            : 'nullable';
        $shopLinkRules = $businessType === 'self_owned_business'
            ? [$shopLinkRequirement, 'url', 'max:255']
            : ['nullable', 'string', 'max:255'];

        $validated = $request->validate([
            'businessType' => ['required', Rule::in(['physical_store_owner', 'self_owned_business'])],
            'shopName' => [
                'required',
                'string',
                'min:3',
                'max:50',
                'regex:/^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}\s&.\x27’(),-]*$/u',
            ],
            'description' => ['required', 'string', 'min:20', 'max:500'],
            'productCategories' => ['required', 'array', 'min:1', 'max:6'],
            'productCategories.*' => ['required', 'string', 'distinct', Rule::in(self::CATEGORIES)],
            'shopLogo' => [
                $existingLogoPath ? 'nullable' : 'required',
                'image',
                'mimes:jpg,jpeg,png',
                'max:5120',
                'dimensions:min_width=300,min_height=300',
            ],
            'sampleProductPhotos' => ['nullable', 'array', 'max:5'],
            'sampleProductPhotos.*' => ['required', 'image', 'mimes:jpg,jpeg,png', 'max:5120'],
            'removeSamplePhotoIndexes' => ['sometimes', 'array', 'max:5'],
            'removeSamplePhotoIndexes.*' => ['required', 'integer', 'min:0', 'max:4', 'distinct'],
            'pickupAddress' => [
                $hasVerificationData ? 'required' : 'sometimes',
                'string',
                'min:10',
                'max:255',
            ],
            'pickupStreet' => [$hasVerificationData ? 'required' : 'sometimes', 'string', 'max:180'],
            'pickupBarangay' => [
                $hasVerificationData ? 'required' : 'sometimes',
                'string',
                Rule::in(self::SANTA_MARIA_BARANGAYS),
            ],
            'pickupCity' => [$hasVerificationData ? 'required' : 'sometimes', 'string', Rule::in(['Sta. Maria', 'Santa Maria'])],
            'pickupProvince' => [$hasVerificationData ? 'required' : 'sometimes', 'string', Rule::in(['Bulacan'])],
            'sameAsPickupAddress' => [
                $hasVerificationData ? 'required' : 'sometimes',
                'boolean',
            ],
            'storefrontAddress' => [
                $storefrontAddressRequired ? 'required' : 'nullable',
                'string',
                'min:10',
                'max:255',
            ],
            'businessName' => [$businessDetailsRequirement, 'string', 'max:180'],
            'registrationType' => [$businessDetailsRequirement, Rule::in(['dti', 'sec'])],
            'registrationNumber' => [$businessDetailsRequirement, 'string', 'max:120'],
            'businessAddress' => [$businessDetailsRequirement, 'string', 'max:255'],
            'businessBarangay' => [$businessDetailsRequirement, 'string', 'max:120'],
            'businessCity' => [$businessDetailsRequirement, 'string', 'max:120'],
            'shopeeAccount' => $shopLinkRules,
            'removeDocuments' => ['sometimes', 'array', 'max:12'],
            'removeDocuments.*' => ['required', 'string', 'distinct', Rule::in(self::DOCUMENT_FIELDS)],
            ...collect(self::DOCUMENT_FIELDS)->mapWithKeys(function (string $field) use (
                $existingDocuments,
                $existingDocumentStatuses,
                $hasVerificationData,
                $verificationRequiredDocuments,
                $removedDocumentNames
            ) {
                $required = $hasVerificationData
                    && in_array($field, $verificationRequiredDocuments, true)
                    && (empty($existingDocuments[$field])
                        || in_array($field, $removedDocumentNames, true)
                        || in_array($existingDocumentStatuses[$field] ?? '', ['rejected', 'resubmission_required'], true));

                return [
                    $field => [$required ? 'required' : 'nullable', 'file', 'mimes:pdf,jpg,jpeg,png', 'max:5120'],
                ];
            })->all(),
        ], [
            'shopName.required' => 'Shop name is required.',
            'shopName.min' => 'Shop name must contain at least 3 characters.',
            'shopName.max' => 'Shop name cannot exceed 50 characters.',
            'description.required' => 'Shop description is required.',
            'description.min' => 'Description must contain at least 20 characters.',
            'description.max' => 'Description cannot exceed 500 characters.',
            'productCategories.required' => 'Please select at least one product category.',
            'productCategories.min' => 'Please select at least one product category.',
            'productCategories.*.distinct' => 'This category has already been selected.',
            'productCategories.*.in' => 'Invalid product category.',
            'shopLogo.required' => 'Please upload your shop logo.',
            'shopLogo.mimes' => 'Unsupported image format.',
            'shopLogo.max' => 'Logo must not exceed 5 MB.',
            'shopLogo.dimensions' => 'Logo must be at least 300 × 300 pixels.',
            'sampleProductPhotos.max' => 'You can upload a maximum of 5 product photos.',
            'sampleProductPhotos.*.mimes' => 'Unsupported image format.',
            'sampleProductPhotos.*.max' => 'Image must not exceed 5 MB.',
            'pickupAddress.required' => 'Pickup / dispatch address is required.',
            'pickupAddress.min' => 'Address must contain at least 10 characters.',
            'storefrontAddress.required' => 'Storefront address is required.',
            'storefrontAddress.min' => 'Address must contain at least 10 characters.',
            '*.mimes' => 'Unsupported file format.',
            '*.max' => 'File size must not exceed 5 MB.',
        ]);

        if ($hasVerificationData && $businessType === 'physical_store_owner') {
            $hasNewBusinessDocument = collect(['businessRegistration', 'mayorPermit'])
                ->contains(fn (string $field) => $request->hasFile($field));
            $hasSavedBusinessDocument = collect(['businessRegistration', 'mayorPermit'])
                ->contains(fn (string $field) => ! empty($existingDocuments[$field])
                    && ! in_array($field, $removedDocumentNames, true)
                    && ! in_array(
                        $existingDocumentStatuses[$field] ?? '',
                        ['rejected', 'resubmission_required'],
                        true
                    ));

            if (! $hasNewBusinessDocument && ! $hasSavedBusinessDocument) {
                throw ValidationException::withMessages([
                    'businessRegistration' => 'Please upload a business registration or permit document.',
                ]);
            }
        }

        if (preg_match('/<[^>]*>/', $description) === 1
            || preg_match('/[\p{L}\p{N}]/u', $description) !== 1) {
            throw ValidationException::withMessages([
                'description' => 'Enter a meaningful description using plain text.',
            ]);
        }

        $this->validateShopNameIsAllowed($shopName);
        $this->validateShopNameIsAvailable($shopName, $existing);

        if (array_key_exists('pickupAddress', $validated)) {
            $this->validateCompleteLocationAddress($validated['pickupAddress'], 'pickupAddress');
            $sameAsPickupAddress = (bool) ($validated['sameAsPickupAddress'] ?? true);
            if ($validated['businessType'] === 'physical_store_owner') {
                $storefrontAddress = $sameAsPickupAddress
                    ? $validated['pickupAddress']
                    : $validated['storefrontAddress'];
                if (! $sameAsPickupAddress) {
                    $this->validateCompleteLocationAddress($storefrontAddress, 'storefrontAddress');
                }
                $validated['storefrontAddress'] = $storefrontAddress;
            }
        }

        $removedPhotoIndexes = array_map('intval', $validated['removeSamplePhotoIndexes'] ?? []);
        foreach ($removedPhotoIndexes as $index) {
            if (! array_key_exists($index, $existingSamplePaths)) {
                throw ValidationException::withMessages([
                    'removeSamplePhotoIndexes' => 'A selected sample photo could not be removed.',
                ]);
            }
        }

        $remainingSamplePaths = array_values(array_filter(
            $existingSamplePaths,
            fn ($path, $index) => ! in_array($index, $removedPhotoIndexes, true),
            ARRAY_FILTER_USE_BOTH
        ));
        $newSamplePhotos = $request->file('sampleProductPhotos', []);
        if (count($remainingSamplePaths) + count($newSamplePhotos) < 1) {
            throw ValidationException::withMessages([
                'sampleProductPhotos' => 'Please upload at least one sample product photo.',
            ]);
        }
        if (count($remainingSamplePaths) + count($newSamplePhotos) > 5) {
            throw ValidationException::withMessages([
                'sampleProductPhotos' => 'You can upload a maximum of 5 product photos.',
            ]);
        }
        $this->validateUniqueSamplePhotos($newSamplePhotos, $remainingSamplePaths);

        $categories = array_values($validated['productCategories']);
        $details = array_replace($existingDetails, [
            'businessType' => $validated['businessType'],
            'shopName' => $shopName,
            'description' => $description,
            'productCategories' => $categories,
            'category' => $categories[0],
            'registrationStatus' => 'in_progress',
            'registrationStep' => $hasVerificationData ? 4 : 3,
        ]);
        foreach ([
            'pickupAddress',
            'pickupStreet',
            'pickupBarangay',
            'pickupCity',
            'pickupProvince',
            'sameAsPickupAddress',
            'storefrontAddress',
            'businessName',
            'registrationType',
            'registrationNumber',
            'businessAddress',
            'businessBarangay',
            'businessCity',
            'shopeeAccount',
        ] as $verificationField) {
            if (array_key_exists($verificationField, $validated)) {
                $details[$verificationField] = $validated[$verificationField];
            }
        }
        $wasCreated = ! $existing;
        $application = DB::transaction(function () use ($request, $existing, $shopName, $categories, $details) {
            $attributes = [
                'shop_name' => $shopName,
                'category' => $categories[0],
                'status' => 'draft',
                'application_data' => $details,
            ];
            if ($existing) {
                $existing->update($attributes);

                return $existing->fresh();
            }

            return SellerApplication::create([
                'user_id' => $request->user()->id,
                ...$attributes,
                'documents' => [],
            ]);
        });

        if ($request->hasFile('shopLogo')) {
            $logoPath = $request->file('shopLogo')
                ->store("seller-applications/{$application->id}/storefront", 'public');
            if (! $logoPath) {
                abort(500, 'The shop logo could not be saved.');
            }
            if ($existingLogoPath) {
                Storage::disk('public')->delete($existingLogoPath);
            }
            $details['logoUrl'] = Storage::disk('public')->url($logoPath);
            $details['shopLogoPath'] = $logoPath;
        }

        $samplePaths = $remainingSamplePaths;
        foreach ($newSamplePhotos as $photo) {
            $photoPath = $photo->store("seller-applications/{$application->id}/samples", 'public');
            if (! $photoPath) {
                abort(500, 'A sample product photo could not be saved.');
            }
            $samplePaths[] = $photoPath;
        }
        foreach ($existingSamplePaths as $path) {
            if (! in_array($path, $samplePaths, true)) {
                Storage::disk('public')->delete($path);
            }
        }

        $details['sampleProductPhotoPaths'] = $samplePaths;
        $details['sampleProductPhotoUrls'] = array_map(
            fn (string $path) => Storage::disk('public')->url($path),
            $samplePaths
        );

        $storedDocuments = $application->documents ?? [];
        $documentStatuses = $details['documentStatuses'] ?? [];
        $documentNames = $details['documentNames'] ?? [];
        foreach ($validated['removeDocuments'] ?? [] as $name) {
            if (isset($storedDocuments[$name])) {
                Storage::disk('local')->delete($storedDocuments[$name]);
                unset($storedDocuments[$name]);
            }
            unset($documentNames[$name]);
            $documentStatuses[$name] = 'not_uploaded';
        }
        foreach (self::DOCUMENT_FIELDS as $field) {
            if (! $request->hasFile($field)) {
                continue;
            }

            $path = $request->file($field)->store("seller-applications/{$application->id}");
            if (! $path) {
                abort(500, "The {$field} document could not be saved.");
            }
            if (isset($storedDocuments[$field])) {
                Storage::disk('local')->delete($storedDocuments[$field]);
            }
            $storedDocuments[$field] = $path;
            $documentStatuses[$field] = 'pending_verification';
            $documentNames[$field] = $request->file($field)->getClientOriginalName();
        }
        $details['documentStatuses'] = $documentStatuses;
        $details['documentNames'] = $documentNames;
        $application->update([
            'application_data' => $details,
            'documents' => $storedDocuments,
        ]);

        return response()->json([
            'message' => 'Shop profile saved. Continue with the remaining seller verification steps.',
            'data' => $this->applicationData($application->fresh()),
        ], $wasCreated ? 201 : 200);
    }

    public function submitApplication(Request $request): JsonResponse
    {
        $existing = $request->user()->sellerApplication()->first();
        abort_if(
            $existing && ! in_array($existing->status, ['draft', 'rejected'], true),
            409,
            'An application is already being reviewed or approved.'
        );
        $isSelfOwnedBusiness = $request->input('businessType') === 'self_owned_business';
        $businessDetailsRequirement = 'nullable';
        $requiredDocuments = $isSelfOwnedBusiness
            ? ['governmentId', 'proofBusinessAddress', 'customerTransactionScreenshots']
            : ['governmentId', 'proofBusinessAddress'];

        $existingDetails = $existing?->application_data ?? [];
        $existingDocumentStatuses = $existingDetails['documentStatuses'] ?? [];
        $shopName = preg_replace('/\s+/u', ' ', trim((string) $request->input('shopName', ''))) ?? '';
        $description = trim((string) $request->input('description', ''));
        $sameAsPickupAddress = filter_var(
            $request->input('sameAsPickupAddress', false),
            FILTER_VALIDATE_BOOLEAN
        );
        $pickupAddress = preg_replace(
            '/\s+/u',
            ' ',
            trim((string) $request->input('pickupAddress', ''))
        ) ?? '';
        $pickupStreet = preg_replace('/\s+/u', ' ', trim((string) $request->input('pickupStreet', ''))) ?? '';
        $pickupBarangay = preg_replace('/\s+/u', ' ', trim((string) $request->input('pickupBarangay', ''))) ?? '';
        $pickupCity = preg_replace('/\s+/u', ' ', trim((string) $request->input('pickupCity', ''))) ?? '';
        $pickupProvince = preg_replace('/\s+/u', ' ', trim((string) $request->input('pickupProvince', ''))) ?? '';
        if ($pickupStreet !== '' && $pickupBarangay !== '' && $pickupCity !== '' && $pickupProvince !== '') {
            $pickupAddress = implode(', ', [
                $pickupStreet,
                'Barangay '.$pickupBarangay,
                $pickupCity,
                $pickupProvince,
            ]);
        }
        $storefrontAddress = preg_replace(
            '/\s+/u',
            ' ',
            trim((string) $request->input('storefrontAddress', ''))
        ) ?? '';
        $request->merge([
            'shopName' => $shopName,
            'description' => $description,
            'pickupAddress' => $pickupAddress,
            'pickupStreet' => $pickupStreet,
            'pickupBarangay' => $pickupBarangay,
            'pickupCity' => $pickupCity,
            'pickupProvince' => $pickupProvince,
            'storefrontAddress' => $storefrontAddress,
        ]);
        $validated = $request->validate([
            'firstName' => ['nullable', 'string', 'max:80'],
            'middleName' => ['nullable', 'string', 'max:80'],
            'lastName' => ['nullable', 'string', 'max:80'],
            'dateOfBirth' => ['required', 'date', 'before_or_equal:'.now()->subYears(18)->toDateString()],
            'gender' => ['nullable', Rule::in(['male', 'female', 'prefer_not_to_say'])],
            'emailAddress' => ['nullable', 'email', 'max:255'],
            'contactNumber' => ['required', 'string', 'regex:/^[0-9]{11}$/'],
            'governmentIdType' => ['required', 'string', Rule::in(self::GOVERNMENT_ID_TYPES)],
            'businessType' => ['required', Rule::in(['physical_store_owner', 'self_owned_business'])],
            'productCategories' => ['required', 'array', 'min:1', 'max:6'],
            'productCategories.*' => ['required', 'string', 'distinct', Rule::in(self::CATEGORIES)],
            'shopName' => [
                'required',
                'string',
                'min:3',
                'max:50',
                'regex:/^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}\s&.\x27’(),-]*$/u',
            ],
            'category' => ['required', Rule::in(self::CATEGORIES)],
            'description' => ['required', 'string', 'min:20', 'max:500'],
            'shopLogo' => [
                empty($existingDetails['shopLogoPath']) ? 'required' : 'nullable',
                'image',
                'mimes:jpg,jpeg,png',
                'max:5120',
                'dimensions:min_width=300,min_height=300',
            ],
            'sampleProductPhotos' => ['nullable', 'array', 'max:5'],
            'sampleProductPhotos.*' => ['required', 'image', 'mimes:jpg,jpeg,png', 'max:5120'],
            'businessName' => [$businessDetailsRequirement, 'string', 'max:180'],
            'registrationType' => [$businessDetailsRequirement, Rule::in(['dti', 'sec'])],
            'registrationNumber' => [$businessDetailsRequirement, 'string', 'max:120'],
            'businessAddress' => [$businessDetailsRequirement, 'string', 'max:255'],
            'businessBarangay' => [$businessDetailsRequirement, 'string', 'max:120'],
            'businessCity' => [$businessDetailsRequirement, 'string', 'max:120'],
            'shopPhone' => ['required', 'string', 'regex:/^[0-9]{11}$/'],
            'shopEmail' => ['required', 'email', 'max:255'],
            'shopeeAccount' => $isSelfOwnedBusiness
                ? ['required', 'url', 'max:255']
                : ['nullable', 'string', 'max:255'],
            'pickupAddress' => ['required', 'string', 'min:10', 'max:255'],
            'pickupStreet' => ['required', 'string', 'max:180'],
            'pickupBarangay' => [
                'required',
                'string',
                Rule::in(self::SANTA_MARIA_BARANGAYS),
            ],
            'pickupCity' => ['required', 'string', Rule::in(['Sta. Maria', 'Santa Maria'])],
            'pickupProvince' => ['required', 'string', Rule::in(['Bulacan'])],
            'sameAsPickupAddress' => ['required', 'boolean'],
            'storefrontAddress' => [
                ! $isSelfOwnedBusiness && ! $sameAsPickupAddress ? 'required' : 'nullable',
                'string',
                'min:10',
                'max:255',
            ],
            'payoutMethod' => ['required', Rule::in(['gcash'])],
            'payoutAccountName' => ['required', 'string', 'max:180'],
            'payoutBank' => ['required', Rule::in(['GCash'])],
            'payoutAccountNumber' => ['required', 'string', 'max:120'],
            'fulfillmentOptions' => ['required', 'array', 'min:1', 'max:1'],
            'fulfillmentOptions.*' => ['required', 'string', 'distinct', Rule::in(['delivery'])],
            'termsAccepted' => ['required', 'accepted'],
            ...collect(self::DOCUMENT_FIELDS)->mapWithKeys(function (string $field) use (
                $existing,
                $existingDocumentStatuses,
                $requiredDocuments
            ) {
                $required = in_array($field, $requiredDocuments, true)
                    && (empty($existing?->documents[$field])
                        || in_array($existingDocumentStatuses[$field] ?? '', ['rejected', 'resubmission_required'], true));

                return [
                    $field => [$required ? 'required' : 'nullable', 'file', 'mimes:pdf,jpg,jpeg,png', 'max:5120'],
                ];
            })->all(),
        ]);

        if (! $isSelfOwnedBusiness) {
            $hasNewBusinessDocument = collect(['businessRegistration', 'mayorPermit'])
                ->contains(fn (string $field) => $request->hasFile($field));
            $existingDocuments = $existing?->documents ?? [];
            $hasSavedBusinessDocument = collect(['businessRegistration', 'mayorPermit'])
                ->contains(fn (string $field) => ! empty($existingDocuments[$field])
                    && ! in_array(
                        $existingDocumentStatuses[$field] ?? '',
                        ['rejected', 'resubmission_required'],
                        true
                    ));

            if (! $hasNewBusinessDocument && ! $hasSavedBusinessDocument) {
                throw ValidationException::withMessages([
                    'businessRegistration' => 'Please upload a business registration or permit document.',
                ]);
            }
        }

        $this->validateCompleteLocationAddress($validated['pickupAddress'], 'pickupAddress');
        if (! $isSelfOwnedBusiness) {
            $validated['storefrontAddress'] = $sameAsPickupAddress
                ? $validated['pickupAddress']
                : $validated['storefrontAddress'];
            if (! $sameAsPickupAddress) {
                $this->validateCompleteLocationAddress($validated['storefrontAddress'], 'storefrontAddress');
            }
        }
        $validated['sameAsPickupAddress'] = $sameAsPickupAddress;

        if (preg_match('/<[^>]*>/', $description) === 1
            || preg_match('/[\p{L}\p{N}]/u', $description) !== 1) {
            throw ValidationException::withMessages([
                'description' => 'Enter a meaningful description using plain text.',
            ]);
        }
        $this->validateShopNameIsAllowed($shopName);
        $this->validateShopNameIsAvailable($shopName, $existing);
        if (! in_array($validated['category'], $validated['productCategories'], true)) {
            throw ValidationException::withMessages([
                'category' => 'Invalid product category.',
            ]);
        }

        $existingSamplePaths = $existingDetails['sampleProductPhotoPaths'] ?? [];
        $newSamplePhotos = $request->file('sampleProductPhotos', []);
        $samplePhotoCount = $newSamplePhotos
            ? count($newSamplePhotos)
            : count($existingSamplePaths);
        if ($samplePhotoCount < 1) {
            throw ValidationException::withMessages([
                'sampleProductPhotos' => 'Please upload at least one sample product photo.',
            ]);
        }
        if ($samplePhotoCount > 5) {
            throw ValidationException::withMessages([
                'sampleProductPhotos' => 'You can upload a maximum of 5 product photos.',
            ]);
        }
        if ($newSamplePhotos) {
            $this->validateUniqueSamplePhotos($newSamplePhotos);
        }

        $application = DB::transaction(function () use ($request, $existing, $validated) {
            $details = collect($validated)
                ->except([...self::DOCUMENT_FIELDS, 'shopLogo', 'sampleProductPhotos'])
                ->all();
            $details['termsAcceptedAt'] = now()->toISOString();
            $details['registrationStatus'] = 'submitted';
            $details['registrationStep'] = 5;

            if ($existing) {
                $details = array_replace($existing->application_data ?? [], $details);
                $existing->update([
                    'shop_name' => $validated['shopName'],
                    'category' => $validated['category'],
                    'status' => 'pending',
                    'application_data' => $details,
                    'reviewer_note' => null,
                    'reviewed_by' => null,
                    'reviewed_at' => null,
                ]);

                return $existing->fresh();
            }

            return SellerApplication::create([
                'user_id' => $request->user()->id,
                'shop_name' => $validated['shopName'],
                'category' => $validated['category'],
                'status' => 'pending',
                'application_data' => $details,
            ]);
        });

        $documents = $application->documents ?? [];
        $documentStatuses = $application->application_data['documentStatuses'] ?? [];
        $documentNames = $application->application_data['documentNames'] ?? [];
        foreach (self::DOCUMENT_FIELDS as $field) {
            if (! $request->hasFile($field)) {
                continue;
            }

            $path = $request->file($field)->store("seller-applications/{$application->id}");
            if (! $path) {
                abort(500, "The {$field} document could not be saved.");
            }
            if (isset($documents[$field])) {
                Storage::disk('local')->delete($documents[$field]);
            }
            $documents[$field] = $path;
            $documentStatuses[$field] = 'pending_verification';
            $documentNames[$field] = $request->file($field)->getClientOriginalName();
        }

        $applicationData = $application->application_data ?? [];
        $applicationData['documentStatuses'] = $documentStatuses;
        $applicationData['documentNames'] = $documentNames;
        if ($request->hasFile('shopLogo')) {
            $previousLogoPath = $applicationData['shopLogoPath'] ?? null;
            $logoPath = $request->file('shopLogo')
                ->store("seller-applications/{$application->id}/storefront", 'public');
            if (! $logoPath) {
                abort(500, 'The shop logo could not be saved.');
            }
            $applicationData['logoUrl'] = Storage::disk('public')->url($logoPath);
            $applicationData['shopLogoPath'] = $logoPath;
            if ($previousLogoPath) {
                Storage::disk('public')->delete($previousLogoPath);
            }
        }

        if ($request->hasFile('sampleProductPhotos')) {
            $previousSamplePaths = $applicationData['sampleProductPhotoPaths'] ?? [];
            $samplePaths = [];
            $sampleUrls = [];
            foreach ($request->file('sampleProductPhotos') as $photo) {
                $photoPath = $photo->store("seller-applications/{$application->id}/samples", 'public');
                if (! $photoPath) {
                    abort(500, 'A sample product photo could not be saved.');
                }
                $samplePaths[] = $photoPath;
                $sampleUrls[] = Storage::disk('public')->url($photoPath);
            }
            $applicationData['sampleProductPhotoPaths'] = $samplePaths;
            $applicationData['sampleProductPhotoUrls'] = $sampleUrls;
            Storage::disk('public')->delete($previousSamplePaths);
        }

        $application->update([
            'documents' => $documents,
            'application_data' => $applicationData,
        ]);

        return response()->json([
            'message' => 'Your seller application has been submitted for review.',
            'data' => $this->applicationData($application->fresh()),
        ], $existing ? 200 : 201);
    }

    public function dashboard(Request $request): JsonResponse
    {
        $application = $this->approvedApplication($request);
        $products = $application->products()->latest()->get();
        $orders = $application->orders()->latest()->get();
        $activeOrders = $orders->reject(fn ($order) => in_array($order->status, ['Cancelled', 'Returned', 'Refunded'], true));
        $monthlySales = collect(range(5, 0))->map(function (int $monthsAgo) use ($application) {
            $month = now()->startOfMonth()->subMonths($monthsAgo);
            $revenue = $application->orders()
                ->whereNotIn('status', ['Cancelled', 'Returned', 'Refunded'])
                ->whereYear('created_at', $month->year)
                ->whereMonth('created_at', $month->month)
                ->sum(DB::raw('subtotal - discount_amount'));

            return ['month' => $month->format('M Y'), 'revenue' => (float) $revenue];
        });
        $productSales = [];
        foreach ($activeOrders as $order) {
            foreach ($order->items as $item) {
                $productId = (string) ($item['id'] ?? '');
                $productSales[$productId] = ($productSales[$productId] ?? 0) + (int) ($item['quantity'] ?? 0);
            }
        }
        $soldProducts = $products->map(fn (SellerProduct $product) => [
            'name' => $product->name,
            'sold' => $productSales["seller-{$product->id}"] ?? 0,
            'revenue' => ($productSales["seller-{$product->id}"] ?? 0) * $product->price,
        ]);
        $revenue = (float) $activeOrders->sum(fn ($order) => $order->subtotal - $order->discount_amount);
        $salesSince = fn ($date) => (float) $application->orders()
            ->whereNotIn('status', ['Cancelled', 'Returned', 'Refunded'])
            ->where('created_at', '>=', $date)
            ->sum(DB::raw('subtotal - discount_amount'));

        return response()->json([
            'shop' => [
                'id' => $application->id,
                'name' => $application->shop_name,
                'category' => $application->category,
            ],
            'products' => $products->map(fn (SellerProduct $product) => $this->productData($product)),
            'metrics' => [
                'products' => $products->count(),
                'activeProducts' => $products
                    ->filter(fn (SellerProduct $product) => $product->is_active && ! $product->admin_suspended)
                    ->count(),
                'inventoryUnits' => $products->sum('stock'),
                'lowStockProducts' => $products
                    ->filter(fn (SellerProduct $product) => ! $product->admin_suspended
                        && $product->stock <= $product->critical_stock_level)
                    ->count(),
                'revenue' => $revenue,
                'orders' => $orders->count(),
                'pendingOrders' => $orders->whereIn('status', ['Order placed', 'Preparing', 'Ready to ship'])->count(),
                'completedOrders' => $orders->where('status', 'Delivered')->count(),
                'cancelledOrders' => $orders->where('status', 'Cancelled')->count(),
                'monthlySales' => $monthlySales,
                'dailySales' => $salesSince(now()->startOfDay()),
                'weeklySales' => $salesSince(now()->startOfWeek()),
                'currentMonthSales' => $salesSince(now()->startOfMonth()),
                'bestSellingProducts' => $soldProducts->sortByDesc('sold')->take(5)->values(),
                'leastSellingProducts' => $soldProducts->sortBy('sold')->take(5)->values(),
                'customers' => $orders->pluck('buyer_id')->unique()->count(),
                'averageOrderValue' => $activeOrders->count() ? (float) $activeOrders->avg(fn ($order) => $order->subtotal - $order->discount_amount) : 0,
                'availableBalance' => 0,
                'pendingPayments' => (float) $orders->whereNotIn('status', ['Delivered', 'Cancelled', 'Returned', 'Refunded'])->sum(fn ($order) => $order->subtotal - $order->discount_amount),
                'completedPayouts' => 0,
                'platformFees' => 0,
            ],
        ]);
    }

    public function updateShop(Request $request): JsonResponse
    {
        $application = $this->approvedApplication($request);
        $validated = $request->validate([
            'shopName' => ['required', 'string', 'max:120'],
            'category' => ['required', Rule::in(self::CATEGORIES)],
            'shopPhone' => ['required', 'string', 'max:30'],
            'shopEmail' => ['required', 'email', 'max:255'],
            'pickupAddress' => ['required', 'string', 'max:255'],
            'pickupBarangay' => ['required', 'string', 'max:120'],
            'pickupCity' => ['required', 'string', 'max:120'],
            'pickupProvince' => ['required', 'string', 'max:120'],
            'description' => ['nullable', 'string', 'max:2000'],
            'logoUrl' => ['nullable', 'url', 'max:2048'],
            'bannerUrl' => ['nullable', 'url', 'max:2048'],
            'shippingPolicy' => ['nullable', 'string', 'max:2000'],
            'returnPolicy' => ['nullable', 'string', 'max:2000'],
            'payoutAccountName' => ['nullable', 'string', 'max:180'],
            'payoutBank' => ['nullable', 'string', 'max:120'],
            'payoutAccountNumber' => ['nullable', 'string', 'max:120'],
            'shippingFee' => ['nullable', 'numeric', 'min:0', 'max:99999'],
            'freeShippingMinimum' => ['nullable', 'numeric', 'min:0', 'max:99999999.99'],
            'storeHours' => ['nullable', 'string', 'max:120'],
            'documentExpiryDates' => ['nullable', 'array'],
            'documentExpiryDates.businessRegistration' => ['nullable', 'date'],
            'documentExpiryDates.mayorPermit' => ['nullable', 'date'],
        ]);
        $details = array_replace($application->application_data, $validated);
        $application->update([
            'shop_name' => $validated['shopName'],
            'category' => $validated['category'],
            'application_data' => $details,
        ]);

        return response()->json(['data' => $this->applicationData($application->fresh())]);
    }

    public function updateShopBranding(Request $request): JsonResponse
    {
        $application = $this->approvedApplication($request);
        $validated = $request->validate([
            'shopLogo' => ['sometimes', 'required', 'image', 'mimes:jpg,jpeg,png', 'max:5120', 'dimensions:min_width=300,min_height=300'],
            'shopBanner' => ['sometimes', 'required', 'image', 'mimes:jpg,jpeg,png,webp', 'max:8192'],
        ]);
        abort_unless(isset($validated['shopLogo']) || isset($validated['shopBanner']), 422, 'Choose a logo or banner image to upload.');

        $details = $application->application_data ?? [];
        foreach ([
            'shopLogo' => ['logoUrl', 'shopLogoPath'],
            'shopBanner' => ['bannerUrl', 'shopBannerPath'],
        ] as $field => [$urlKey, $pathKey]) {
            if (! isset($validated[$field])) {
                continue;
            }

            $previousPath = $details[$pathKey] ?? null;
            $path = $validated[$field]->store("seller-applications/{$application->id}/storefront", 'public');
            abort_unless($path, 500, "The {$field} image could not be saved.");
            $details[$urlKey] = Storage::disk('public')->url($path);
            $details[$pathKey] = $path;
            if ($previousPath) {
                Storage::disk('public')->delete($previousPath);
            }
        }

        $application->update(['application_data' => $details]);

        return response()->json(['data' => $this->applicationData($application->fresh())]);
    }

    public function uploadShopDocument(Request $request, string $document): JsonResponse
    {
        $application = $this->approvedApplication($request);
        abort_unless(in_array($document, ['businessRegistration', 'mayorPermit'], true), 404);
        $validated = $request->validate([
            'file' => ['required', 'file', 'mimes:pdf,jpg,jpeg,png', 'max:10240'],
            'expiresAt' => ['nullable', 'date'],
        ]);

        $documents = $application->documents ?? [];
        $previousPath = $documents[$document] ?? null;
        $path = $validated['file']->store("seller-applications/{$application->id}");
        abort_unless($path, 500, 'The business document could not be saved.');
        $documents[$document] = $path;

        $details = $application->application_data ?? [];
        $details['documentStatuses'][$document] = 'pending_verification';
        $details['documentNames'][$document] = $validated['file']->getClientOriginalName();
        if (array_key_exists('expiresAt', $validated)) {
            $details['documentExpiryDates'][$document] = $validated['expiresAt'];
        }

        $application->update([
            'documents' => $documents,
            'application_data' => $details,
        ]);
        if ($previousPath) {
            Storage::disk('local')->delete($previousPath);
        }

        return response()->json(['data' => $this->applicationData($application->fresh())]);
    }

    public function storeProduct(Request $request): JsonResponse
    {
        $application = $this->approvedApplication($request);
        $product = $application->products()->create($this->validateProduct($request, $application));

        return response()->json(['data' => $this->productData($product)], 201);
    }

    public function updateProduct(Request $request, SellerProduct $product): JsonResponse
    {
        $application = $this->approvedApplication($request);
        abort_unless($product->seller_application_id === $application->id, 404);
        $product->update($this->validateProduct($request, $application, $product));

        return response()->json(['data' => $this->productData($product->fresh())]);
    }

    public function restockProduct(Request $request, SellerProduct $product): JsonResponse
    {
        $application = $this->approvedApplication($request);
        abort_unless($product->seller_application_id === $application->id, 404);
        $validated = $request->validate([
            'quantity' => ['required', 'integer', 'min:1', 'max:1000000'],
            'batchNote' => ['nullable', 'string', 'max:500'],
        ]);

        [$product, $batch] = DB::transaction(function () use ($request, $product, $application, $validated): array {
            $lockedProduct = SellerProduct::query()
                ->whereKey($product->id)
                ->lockForUpdate()
                ->firstOrFail();
            abort_unless($lockedProduct->seller_application_id === $application->id, 404);
            abort_if(
                ! empty($lockedProduct->variation_combinations),
                422,
                'Restock variation products by updating each variation separately.'
            );

            $stockBefore = (int) $lockedProduct->stock;
            $stockAfter = $stockBefore + (int) $validated['quantity'];
            abort_if($stockAfter > 1000000, 422, 'The resulting stock cannot exceed 1,000,000.');

            $lockedProduct->update(['stock' => $stockAfter]);
            $batch = SellerInventoryBatch::query()->create([
                'seller_application_id' => $application->id,
                'seller_product_id' => $lockedProduct->id,
                'user_id' => $request->user()->id,
                'quantity' => $validated['quantity'],
                'stock_before' => $stockBefore,
                'stock_after' => $stockAfter,
                'batch_note' => isset($validated['batchNote']) && trim($validated['batchNote']) !== ''
                    ? trim($validated['batchNote'])
                    : null,
            ]);

            return [$lockedProduct->fresh(), $batch];
        });

        return response()->json([
            'data' => [
                'product' => $this->productData($product),
                'batch' => [
                    'id' => $batch->id,
                    'quantity' => $batch->quantity,
                    'stockBefore' => $batch->stock_before,
                    'stockAfter' => $batch->stock_after,
                    'batchNote' => $batch->batch_note,
                    'createdAt' => $batch->created_at,
                ],
            ],
        ]);
    }

    public function deleteProduct(Request $request, SellerProduct $product): JsonResponse
    {
        $application = $this->approvedApplication($request);
        abort_unless($product->seller_application_id === $application->id, 404);
        Storage::disk('local')->delete(array_filter([
            $product->image_path,
            $product->video_path,
            ...($product->product_media ?? []),
            ...($product->producer_media ?? []),
        ]));
        $product->delete();

        return response()->json(['message' => 'Product removed.']);
    }

    public function uploadProductImage(Request $request, SellerProduct $product): JsonResponse
    {
        $application = $this->approvedApplication($request);
        abort_unless($product->seller_application_id === $application->id, 404);
        $validated = $request->validate([
            'image' => ['required', 'image', 'mimes:jpg,jpeg,png,webp', 'dimensions:min_width=300,min_height=300,max_width=6000,max_height=6000', 'max:5120'],
        ]);
        $path = $validated['image']->store("seller-products/{$product->id}");
        if (! $path) {
            abort(500, 'The product image could not be saved.');
        }
        $media = $product->product_media ?? [];
        if (count($media) >= 10) {
            Storage::disk('local')->delete($path);
            abort(422, 'A product can have up to 10 photos.');
        }
        $media[] = $path;
        $product->update(['product_media' => $media, 'image_path' => $media[0]]);

        return response()->json(['data' => $this->productData($product->fresh())]);
    }

    public function uploadProductMedia(Request $request, SellerProduct $product): JsonResponse
    {
        $application = $this->approvedApplication($request);
        abort_unless($product->seller_application_id === $application->id, 404);
        $validated = $request->validate([
            'images' => ['required', 'array', 'min:1', 'max:10'],
            'images.*' => ['required', 'image', 'mimes:jpg,jpeg,png,webp', 'dimensions:min_width=300,min_height=300,max_width=6000,max_height=6000', 'max:5120'],
        ]);
        $media = $product->product_media ?? ($product->image_path ? [$product->image_path] : []);
        abort_if(count($media) + count($validated['images']) > 10, 422, 'A product can have up to 10 photos.');
        $paths = [];
        foreach ($validated['images'] as $image) {
            $path = $image->store("seller-products/{$product->id}");
            if (! $path) {
                Storage::disk('local')->delete($paths);
                abort(500, 'One or more product photos could not be saved.');
            }
            $paths[] = $path;
        }
        $media = [...$media, ...$paths];
        $product->update(['product_media' => $media, 'image_path' => $media[0] ?? null]);

        return response()->json(['data' => $this->productData($product->fresh())]);
    }

    public function deleteProductMedia(Request $request, SellerProduct $product, int $index): JsonResponse
    {
        $application = $this->approvedApplication($request);
        abort_unless($product->seller_application_id === $application->id, 404);
        $media = $product->product_media ?? ($product->image_path ? [$product->image_path] : []);
        abort_unless(array_key_exists($index, $media), 404, 'Photo not found.');
        Storage::disk('local')->delete($media[$index]);
        array_splice($media, $index, 1);
        $combinations = $product->variation_combinations ?? [];
        foreach ($combinations as &$combination) {
            $imageIndex = $combination['imageIndex'] ?? null;
            if ($imageIndex !== null && (int) $imageIndex === $index) {
                $combination['imageIndex'] = null;
            } elseif ($imageIndex !== null && $imageIndex > $index) {
                $combination['imageIndex'] = $imageIndex - 1;
            }
        }
        unset($combination);
        $details = $product->product_details ?? [];
        if (isset($details['videoCoverIndex'])) {
            if ((int) $details['videoCoverIndex'] === $index) {
                $details['videoCoverIndex'] = null;
            } elseif ($details['videoCoverIndex'] > $index) {
                $details['videoCoverIndex']--;
            }
        }
        $product->update([
            'product_media' => array_values($media),
            'image_path' => $media[0] ?? null,
            'variation_combinations' => $combinations,
            'product_details' => $details,
        ]);

        return response()->json(['data' => $this->productData($product->fresh())]);
    }

    public function reorderProductMedia(Request $request, SellerProduct $product): JsonResponse
    {
        $application = $this->approvedApplication($request);
        abort_unless($product->seller_application_id === $application->id, 404);
        $validated = $request->validate([
            'order' => ['required', 'array', 'min:1', 'max:10'],
            'order.*' => ['required', 'integer', 'min:0', 'max:9', 'distinct'],
        ]);
        $media = $product->product_media ?? ($product->image_path ? [$product->image_path] : []);
        abort_unless(count($validated['order']) === count($media), 422, 'The reordered photos do not match this product gallery.');
        foreach ($validated['order'] as $index) {
            abort_unless(array_key_exists($index, $media), 422, 'The reordered photos do not match this product gallery.');
        }
        $media = array_map(fn (int $index) => $media[$index], $validated['order']);
        $newIndexes = array_flip($validated['order']);
        $combinations = $product->variation_combinations ?? [];
        foreach ($combinations as &$combination) {
            $imageIndex = $combination['imageIndex'] ?? null;
            if ($imageIndex !== null) {
                $combination['imageIndex'] = $newIndexes[$imageIndex] ?? null;
            }
        }
        unset($combination);
        $details = $product->product_details ?? [];
        if (isset($details['videoCoverIndex'])) {
            $details['videoCoverIndex'] = $newIndexes[$details['videoCoverIndex']] ?? null;
        }
        $product->update([
            'product_media' => $media,
            'image_path' => $media[0] ?? null,
            'variation_combinations' => $combinations,
            'product_details' => $details,
        ]);

        return response()->json(['data' => $this->productData($product->fresh())]);
    }

    public function uploadProductVideo(Request $request, SellerProduct $product): JsonResponse
    {
        $application = $this->approvedApplication($request);
        abort_unless($product->seller_application_id === $application->id, 404);
        $validated = $request->validate([
            'video' => ['required', 'file', 'mimes:mp4,mov,webm', 'max:51200'],
        ]);
        $path = $validated['video']->store("seller-products/{$product->id}/video");
        if (! $path) {
            abort(500, 'The product video could not be saved.');
        }
        if ($product->video_path) {
            Storage::disk('local')->delete($product->video_path);
        }
        $product->update(['video_path' => $path]);

        return response()->json(['data' => $this->productData($product->fresh())]);
    }

    public function deleteProductVideo(Request $request, SellerProduct $product): JsonResponse
    {
        $application = $this->approvedApplication($request);
        abort_unless($product->seller_application_id === $application->id, 404);
        if ($product->video_path) {
            Storage::disk('local')->delete($product->video_path);
            $product->update(['video_path' => null]);
        }

        return response()->json(['data' => $this->productData($product->fresh())]);
    }

    public function uploadProducerMedia(Request $request, SellerProduct $product): JsonResponse
    {
        $application = $this->approvedApplication($request);
        abort_unless($product->seller_application_id === $application->id, 404);
        $validated = $request->validate([
            'images' => ['required', 'array', 'min:1', 'max:10'],
            'images.*' => ['required', 'image', 'mimes:jpg,jpeg,png,webp', 'dimensions:min_width=300,min_height=300,max_width=6000,max_height=6000', 'max:5120'],
        ]);
        $media = $product->producer_media ?? [];
        abort_if(count($media) + count($validated['images']) > 10, 422, 'A product can have up to 10 producer gallery photos.');
        $paths = [];
        foreach ($validated['images'] as $image) {
            $path = $image->store("seller-products/{$product->id}/producer");
            if (! $path) {
                Storage::disk('local')->delete($paths);
                abort(500, 'One or more producer photos could not be saved.');
            }
            $paths[] = $path;
        }
        $product->update(['producer_media' => [...$media, ...$paths]]);

        return response()->json(['data' => $this->productData($product->fresh())]);
    }

    public function deleteProducerMedia(Request $request, SellerProduct $product, int $index): JsonResponse
    {
        $application = $this->approvedApplication($request);
        abort_unless($product->seller_application_id === $application->id, 404);
        $media = $product->producer_media ?? [];
        abort_unless(array_key_exists($index, $media), 404, 'Producer photo not found.');
        Storage::disk('local')->delete($media[$index]);
        array_splice($media, $index, 1);
        $product->update(['producer_media' => array_values($media)]);

        return response()->json(['data' => $this->productData($product->fresh())]);
    }

    public function productImage(SellerProduct $product)
    {
        $path = ($product->product_media[0] ?? null) ?: $product->image_path;
        abort_unless($path && $product->is_active && ! $product->admin_suspended
            && $product->sellerApplication()->where('status', 'approved')->whereHas('user', fn ($query) => $query->where('is_suspended', false))->exists(), 404);

        return Storage::disk('local')->response($path);
    }

    public function productMedia(SellerProduct $product, int $index)
    {
        $paths = $product->product_media ?? ($product->image_path ? [$product->image_path] : []);
        abort_unless(
            $product->is_active
                && ! $product->admin_suspended
                && $product->sellerApplication()->where('status', 'approved')->whereHas('user', fn ($query) => $query->where('is_suspended', false))->exists()
                && isset($paths[$index]),
            404
        );

        return Storage::disk('local')->response($paths[$index]);
    }

    public function productVideo(SellerProduct $product)
    {
        abort_unless(
            $product->video_path
                && $product->is_active
                && ! $product->admin_suspended
                && $product->sellerApplication()->where('status', 'approved')->whereHas('user', fn ($query) => $query->where('is_suspended', false))->exists(),
            404
        );

        return Storage::disk('local')->response($product->video_path);
    }

    public function producerMedia(SellerProduct $product, int $index)
    {
        $paths = $product->producer_media ?? [];
        abort_unless(
            $product->is_active
                && ! $product->admin_suspended
                && $product->sellerApplication()->where('status', 'approved')->whereHas('user', fn ($query) => $query->where('is_suspended', false))->exists()
                && isset($paths[$index]),
            404
        );

        return Storage::disk('local')->response($paths[$index]);
    }

    public function discounts(Request $request): JsonResponse
    {
        $application = $this->approvedApplication($request);

        return response()->json([
            'data' => $application->discounts()->latest()->get(),
            'promotionEligible' => app(SellerPromotionEligibility::class)->allows($application),
        ]);
    }

    public function storeDiscount(Request $request): JsonResponse
    {
        $application = $this->approvedApplication($request);
        abort_unless(
            app(SellerPromotionEligibility::class)->allows($application),
            403,
            'Promotions are available only to sellers whose pickup address is in Sta. Maria, Bulacan.'
        );
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'code' => ['required', 'string', 'max:40', 'regex:/^[A-Za-z0-9_-]+$/', Rule::unique('seller_discounts', 'code')],
            'type' => ['sometimes', 'string', Rule::in(['percentage', 'fixed_amount', 'minimum_spend'])],
            'percentage' => ['required_without:type', 'required_if:type,percentage', 'nullable', 'numeric', 'gt:0', 'max:90'],
            'amount' => ['required_if:type,fixed_amount,minimum_spend', 'nullable', 'numeric', 'gt:0', 'max:99999999.99'],
            'minimumSpend' => ['required_if:type,minimum_spend', 'nullable', 'numeric', 'gt:0', 'max:99999999.99'],
            'maxUses' => ['nullable', 'integer', 'min:1', 'max:1000000'],
            'startsAt' => ['nullable', 'date'],
            'endsAt' => ['nullable', 'date', 'after:startsAt'],
            'isActive' => ['sometimes', 'boolean'],
        ]);
        $type = $validated['type'] ?? 'percentage';
        $discount = $application->discounts()->create([
            'name' => trim($validated['name']),
            'code' => strtoupper($validated['code']),
            'type' => $type,
            'percentage' => $type === 'percentage' ? $validated['percentage'] : 0,
            'amount' => $type === 'percentage' ? null : $validated['amount'],
            'minimum_spend' => $validated['minimumSpend'] ?? null,
            'max_uses' => $validated['maxUses'] ?? null,
            'starts_at' => $validated['startsAt'] ?? null,
            'ends_at' => $validated['endsAt'] ?? null,
            'is_active' => $request->boolean('isActive', true),
        ]);

        return response()->json(['data' => $discount], 201);
    }

    public function updateDiscount(Request $request, SellerDiscount $discount): JsonResponse
    {
        $application = $this->approvedApplication($request);
        abort_unless($discount->seller_application_id === $application->id, 404);
        abort_unless(
            app(SellerPromotionEligibility::class)->allows($application),
            403,
            'Promotions are available only to sellers whose pickup address is in Sta. Maria, Bulacan.'
        );

        $validated = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'max:120'],
            'code' => [
                'sometimes',
                'required',
                'string',
                'max:40',
                'regex:/^[A-Za-z0-9_-]+$/',
                Rule::unique('seller_discounts', 'code')->ignore($discount->id),
            ],
            'type' => ['sometimes', 'required', 'string', Rule::in(['percentage', 'fixed_amount', 'minimum_spend'])],
            'percentage' => ['required_if:type,percentage', 'nullable', 'numeric', 'gt:0', 'max:90'],
            'amount' => ['required_if:type,fixed_amount,minimum_spend', 'nullable', 'numeric', 'gt:0', 'max:99999999.99'],
            'minimumSpend' => ['sometimes', 'required_if:type,minimum_spend', 'nullable', 'numeric', 'gt:0', 'max:99999999.99'],
            'maxUses' => ['sometimes', 'nullable', 'integer', 'min:1', 'max:1000000'],
            'startsAt' => ['sometimes', 'nullable', 'date'],
            'endsAt' => ['sometimes', 'nullable', 'date', 'after:startsAt'],
            'isActive' => ['sometimes', 'boolean'],
        ]);

        $updates = [];
        if (array_key_exists('name', $validated)) {
            $updates['name'] = trim($validated['name']);
        }
        if (array_key_exists('code', $validated)) {
            $updates['code'] = strtoupper($validated['code']);
        }
        if (array_key_exists('type', $validated)) {
            $type = $validated['type'];
            $updates['type'] = $type;
            $updates['percentage'] = $type === 'percentage' ? $validated['percentage'] : 0;
            $updates['amount'] = $type === 'percentage' ? null : $validated['amount'];
        }
        if (array_key_exists('minimumSpend', $validated)) {
            $updates['minimum_spend'] = $validated['minimumSpend'];
        }
        if (array_key_exists('maxUses', $validated)) {
            $updates['max_uses'] = $validated['maxUses'];
        }
        if (array_key_exists('startsAt', $validated)) {
            $updates['starts_at'] = $validated['startsAt'];
        }
        if (array_key_exists('endsAt', $validated)) {
            $updates['ends_at'] = $validated['endsAt'];
        }
        if (array_key_exists('isActive', $validated)) {
            $updates['is_active'] = $validated['isActive'];
        }

        if ($updates) {
            $discount->update($updates);
        }

        return response()->json(['data' => $discount->fresh()]);
    }

    public function deleteDiscount(Request $request, SellerDiscount $discount): JsonResponse
    {
        $application = $this->approvedApplication($request);
        abort_unless($discount->seller_application_id === $application->id, 404);
        $discount->delete();

        return response()->json(['message' => 'Discount deleted.']);
    }

    public function reviews(Request $request): JsonResponse
    {
        $application = $this->approvedApplication($request);
        $reviews = ProductReview::query()
            ->where('seller_application_id', $application->id)
            ->with(['buyer:id,name', 'product:id,name'])
            ->latest()
            ->get()
            ->map(fn (ProductReview $review) => [
                'id' => $review->id,
                'product' => $review->product->name,
                'buyer' => $review->buyer?->name ?? 'Deleted customer',
                'rating' => $review->rating,
                'title' => $review->title,
                'body' => $review->body,
                'sellerResponse' => $review->seller_response,
                'createdAt' => $review->created_at,
            ]);

        return response()->json(['data' => $reviews]);
    }

    public function respondToReview(Request $request, ProductReview $review): JsonResponse
    {
        $application = $this->approvedApplication($request);
        abort_unless($review->seller_application_id === $application->id, 404);
        $validated = $request->validate([
            'response' => ['required', 'string', 'max:2000'],
        ]);
        $review->update(['seller_response' => $validated['response']]);

        return response()->json(['message' => 'Response saved.']);
    }

    public function downloadSalesReport(Request $request)
    {
        $application = $this->approvedApplication($request);
        $orders = $application->orders()->with('buyer:id,name')->latest()->get();
        $filename = 'seller-sales-'.$application->id.'-'.now()->format('Ymd').'.csv';

        return response()->streamDownload(function () use ($orders): void {
            $stream = fopen('php://output', 'w');
            fputcsv($stream, ['Order', 'Date', 'Customer', 'Status', 'Subtotal', 'Discount', 'Shipping', 'Total']);
            foreach ($orders as $order) {
                fputcsv($stream, [
                    $order->order_number,
                    $order->created_at->toISOString(),
                    $order->buyer->name,
                    $order->status,
                    $order->subtotal,
                    $order->discount_amount,
                    $order->shipping_fee,
                    $order->subtotal - $order->discount_amount + $order->shipping_fee,
                ]);
            }
            fclose($stream);
        }, $filename, ['Content-Type' => 'text/csv']);
    }

    public function publicProducts(): JsonResponse
    {
        $products = SellerProduct::query()
            ->where('is_active', true)
            ->where('admin_suspended', false)
            ->whereHas('sellerApplication', fn ($query) => $query->where('status', 'approved'))
            ->whereHas('sellerApplication.user', fn ($query) => $query->where('is_suspended', false))
            ->with('sellerApplication:id,shop_name,application_data')
            ->latest()
            ->get()
            ->map(function (SellerProduct $product) {
                return [
                    ...$this->productData($product),
                    'id' => "seller-{$product->id}",
                    'sellerId' => $product->seller_application_id,
                    'seller' => $product->sellerApplication->shop_name,
                    'location' => 'Sta. Maria, Bulacan',
                    'shippingFee' => (float) ($product->sellerApplication->application_data['shippingFee'] ?? 60),
                    'freeShippingMinimum' => (float) ($product->sellerApplication->application_data['freeShippingMinimum'] ?? 0),
                    'storefront' => collect($product->sellerApplication->application_data)
                        ->only(['description', 'logoUrl', 'bannerUrl', 'shippingPolicy', 'returnPolicy', 'shopPhone', 'shopEmail', 'storeHours'])
                        ->all(),
                ];
            });

        return response()->json(['data' => $products]);
    }

    public function publicProductReviews(string $product): JsonResponse
    {
        abort_unless(preg_match('/^seller-([1-9][0-9]*)$/', $product, $matches) === 1, 404);

        $sellerProduct = SellerProduct::query()
            ->whereKey((int) $matches[1])
            ->where('is_active', true)
            ->where('admin_suspended', false)
            ->whereHas('sellerApplication', fn ($query) => $query->where('status', 'approved'))
            ->whereHas('sellerApplication.user', fn ($query) => $query->where('is_suspended', false))
            ->firstOrFail();

        $reviews = ProductReview::query()
            ->where('seller_product_id', $sellerProduct->id)
            ->with('buyer:id,name')
            ->latest()
            ->get()
            ->map(fn (ProductReview $review) => [
                'id' => $review->id,
                'buyer' => $this->maskReviewBuyerName($review->buyer?->name),
                'rating' => $review->rating,
                'title' => $review->title,
                'body' => $review->body,
                'sellerResponse' => $review->seller_response,
                'createdAt' => $review->created_at,
            ]);

        return response()->json(['data' => $reviews]);
    }

    private function maskReviewBuyerName(?string $name): string
    {
        $words = preg_split('/\s+/u', trim($name ?? ''), -1, PREG_SPLIT_NO_EMPTY);

        if (!$words) {
            return 'Verified buyer';
        }

        return implode(' ', array_map(function (string $word): string {
            $characters = preg_split('//u', $word, -1, PREG_SPLIT_NO_EMPTY);
            if (!$characters) {
                return '';
            }

            return $characters[0].str_repeat('*', max(0, count($characters) - 1));
        }, $words));
    }

    public function adminApplications(Request $request): JsonResponse
    {
        $this->ensureAdmin($request);

        $validated = $request->validate([
            'status' => ['sometimes', 'string', Rule::in(['pending', 'approved', 'rejected', 'archived', 'all'])],
            'state' => ['sometimes', 'string', Rule::in(['all', 'suspended', 'archived'])],
            'search' => ['sometimes', 'string', 'max:255'],
        ]);
        $submittedStatuses = ['pending', 'approved', 'rejected'];
        $visibleStatuses = [...$submittedStatuses, 'archived'];
        $counts = null;
        if ($request->integer('page', 1) === 1) {
            $statusCounts = SellerApplication::query()
                ->whereIn('status', $visibleStatuses)
                ->select('status', DB::raw('COUNT(*) as application_count'))
                ->groupBy('status')
                ->pluck('application_count', 'status');
            $counts = [
                'pending' => (int) ($statusCounts['pending'] ?? 0),
                'approved' => (int) ($statusCounts['approved'] ?? 0),
                'rejected' => (int) ($statusCounts['rejected'] ?? 0),
                'all' => $statusCounts->sum(),
                'archived' => (int) ($statusCounts['archived'] ?? 0),
                'suspended' => SellerApplication::query()
                    ->where('status', 'approved')
                    ->whereHas('user', fn ($query) => $query->where('is_suspended', true))
                    ->count(),
            ];
        }
        $status = $validated['status'] ?? 'pending';
        $state = $validated['state'] ?? 'all';
        $search = trim($validated['search'] ?? '');
        $applicationId = ctype_digit($search)
            ? (int) $search
            : (preg_match('/^SA-(\d+)$/i', $search, $matches) ? (int) $matches[1] : null);
        $applicationsQuery = SellerApplication::query()
            ->with(['user' => fn ($query) => $query->withTrashed()->select(
                'id',
                'name',
                'email',
                'phone',
                'is_suspended',
                'is_verified',
                'deleted_at',
            )]);
        if ($state === 'archived') {
            $applicationsQuery->where('status', 'archived');
        } elseif ($state === 'suspended') {
            $applicationsQuery
                ->where('status', 'approved')
                ->whereHas('user', fn ($query) => $query->where('is_suspended', true));
        } elseif ($status === 'all') {
            $applicationsQuery->whereIn('status', $visibleStatuses);
        } else {
            $applicationsQuery->where('status', $status);
        }
        $applications = $applicationsQuery
            ->when($search !== '', fn ($query) => $query->where(function ($builder) use ($applicationId, $search) {
                $builder->whereLike('shop_name', "%{$search}%")
                    ->orWhereLike('category', "%{$search}%")
                    ->orWhereHas('user', fn ($userQuery) => $userQuery
                        ->whereLike('name', "%{$search}%")
                        ->orWhereLike('email', "%{$search}%")
                        ->orWhereLike('phone', "%{$search}%"));
                if ($applicationId !== null) {
                    $builder->orWhere('id', $applicationId);
                }
            }))
            ->latest()
            ->paginate(10);

        return response()->json([
            'data' => $applications->getCollection()->map(fn (SellerApplication $application) => [
                ...$this->applicationData($application),
                'applicant' => $application->user ? [
                    'id' => $application->user->id,
                    'name' => $application->user->name,
                    'email' => $application->user->email,
                    'phone' => $application->user->phone,
                    'suspended' => $application->user->is_suspended,
                    'verified' => $application->user->is_verified,
                    'deleted' => $application->user->trashed(),
                ] : null,
            ]),
            'pagination' => [
                'currentPage' => $applications->currentPage(),
                'lastPage' => $applications->lastPage(),
                'perPage' => $applications->perPage(),
                'total' => $applications->total(),
            ],
            'counts' => $counts,
        ]);
    }

    public function reviewApplication(Request $request, SellerApplication $application): JsonResponse
    {
        $this->ensureAdmin($request);
        $validated = $request->validate([
            'status' => ['required', Rule::in(['pending', 'approved', 'rejected'])],
            'reviewerNote' => ['nullable', 'string', 'max:2000'],
            'reviewChecklist' => ['exclude_unless:status,approved', 'required', 'array:identityMatches,businessAddressValid,productsComply'],
            'reviewChecklist.identityMatches' => ['exclude_unless:status,approved', 'required', 'accepted'],
            'reviewChecklist.businessAddressValid' => ['exclude_unless:status,approved', 'required', 'accepted'],
            'reviewChecklist.productsComply' => ['exclude_unless:status,approved', 'required', 'accepted'],
        ]);
        if ($validated['status'] === 'pending') {
            abort_unless($application->status === 'rejected', 409, 'Only rejected applications can be reconsidered.');
            $application->update(['status' => 'pending']);

            return response()->json(['data' => $this->applicationData($application->fresh())]);
        }
        abort_unless($application->status === 'pending', 409, 'Only pending applications can be reviewed.');

        $details = $application->application_data ?? [];
        if ($validated['status'] === 'rejected') {
            $details['registrationStatus'] = 'in_progress';
        }

        $application->update([
            'status' => $validated['status'],
            'application_data' => $details,
            'reviewer_note' => $validated['reviewerNote'] ?? null,
            'reviewed_by' => $request->user()->id,
            'reviewed_at' => now(),
        ]);

        return response()->json([
            'data' => $this->applicationData($application->fresh()),
        ]);
    }

    public function archiveApplication(Request $request, SellerApplication $application): JsonResponse
    {
        $this->ensureAdmin($request);
        abort_unless(in_array($application->status, ['approved', 'rejected'], true), 409, 'Only approved sellers or rejected applications can be archived.');

        $application->update([
            'archived_status' => $application->status,
            'status' => 'archived',
        ]);

        return response()->json(['data' => $this->applicationData($application->fresh())]);
    }

    public function restoreApplication(Request $request, SellerApplication $application): JsonResponse
    {
        $this->ensureAdmin($request);
        abort_unless($application->status === 'archived', 409, 'Only archived applications can be restored.');

        $application->update([
            'status' => in_array($application->archived_status, ['approved', 'rejected'], true)
                ? $application->archived_status
                : 'rejected',
            'archived_status' => null,
        ]);

        return response()->json(['data' => $this->applicationData($application->fresh())]);
    }

    public function downloadDocument(Request $request, SellerApplication $application, string $document): StreamedResponse
    {
        $this->ensureAdmin($request);
        abort_unless(in_array($document, self::DOCUMENT_FIELDS, true), 404);
        $path = $application->documents[$document] ?? null;
        abort_unless($path && Storage::disk('local')->exists($path), 404);

        return Storage::disk('local')->download($path);
    }

    public function reviewDocument(Request $request, SellerApplication $application, string $document): JsonResponse
    {
        $this->ensureAdmin($request);
        abort_unless(in_array($document, self::DOCUMENT_FIELDS, true), 404);
        $documentPath = $application->documents[$document] ?? null;
        abort_unless(
            $documentPath && Storage::disk('local')->exists($documentPath),
            404,
            'The requested document has not been uploaded.'
        );

        $validated = $request->validate([
            'status' => ['required', Rule::in(['under_review', 'verified', 'rejected', 'resubmission_required'])],
            'reviewerNote' => [
                in_array($request->input('status'), ['rejected', 'resubmission_required'], true) ? 'required' : 'nullable',
                'string',
                'max:2000',
            ],
        ]);
        $details = $application->application_data ?? [];
        $details['documentStatuses'][$document] = $validated['status'];
        $details['documentReviews'][$document] = [
            'status' => $validated['status'],
            'reviewerNote' => $validated['reviewerNote'] ?? null,
            'reviewedBy' => $request->user()->id,
            'reviewedAt' => now()->toISOString(),
        ];
        $updates = ['application_data' => $details];
        if (in_array($validated['status'], ['rejected', 'resubmission_required'], true)) {
            $updates['status'] = 'rejected';
            $updates['reviewer_note'] = $validated['reviewerNote'];
            $updates['reviewed_by'] = $request->user()->id;
            $updates['reviewed_at'] = now();
        }
        $application->update($updates);

        return response()->json([
            'data' => $this->applicationData($application->fresh()),
        ]);
    }

    private function approvedApplication(Request $request): SellerApplication
    {
        $application = $request->user()->sellerApplication()->first();
        abort_unless($application && $application->status === 'approved', 403, 'An approved seller account is required.');

        return $application;
    }

    private function ensureAdmin(Request $request): void
    {
        abort_unless($request->user()->is_admin, 403, 'Administrator access is required.');
    }

    private function validateProduct(Request $request, SellerApplication $application, ?SellerProduct $product = null): array
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:180'],
            'category' => ['required', 'string', 'max:120'],
            'subcategory' => ['nullable', 'string', 'max:120'],
            'description' => ['required', 'string', 'max:5000'],
            'price' => ['required', 'numeric', 'gt:0', 'max:99999999'],
            'unit' => ['required', 'string', 'max:80'],
            'stock' => ['required', 'integer', 'min:0', 'max:1000000'],
            'criticalStockLevel' => ['sometimes', 'required', 'integer', 'min:1', 'max:1000000'],
            'imageUrl' => ['nullable', 'url', 'max:2048'],
            'sku' => [
                'nullable',
                'string',
                'max:120',
                Rule::unique('seller_products', 'sku')
                    ->where(fn ($query) => $query->where('seller_application_id', $application->id))
                    ->ignore($product?->id),
            ],
            'variations' => ['nullable', 'array', 'max:20'],
            'variations.*.name' => ['required', 'string', 'max:60'],
            'variations.*.options' => ['required', 'array', 'min:1', 'max:30'],
            'variations.*.options.*' => ['required', 'string', 'max:80'],
            'variationCombinations' => ['nullable', 'array', 'max:250'],
            'variationCombinations.*.options' => ['required', 'array', 'max:20'],
            'variationCombinations.*.options.*.name' => ['required', 'string', 'max:60'],
            'variationCombinations.*.options.*.value' => ['required', 'string', 'max:80'],
            'variationCombinations.*.price' => ['required', 'numeric', 'gt:0', 'max:99999999'],
            'variationCombinations.*.stock' => ['required', 'integer', 'min:0', 'max:1000000'],
            'variationCombinations.*.sku' => ['nullable', 'string', 'max:120'],
            'variationCombinations.*.imageIndex' => ['nullable', 'integer', 'min:0', 'max:9'],
            'details' => ['nullable', 'array'],
            'details.productType' => ['nullable', 'string', 'max:80'],
            'details.brand' => ['nullable', 'string', 'max:120'],
            'details.originBarangay' => ['nullable', 'string', 'max:120'],
            'details.barcode' => ['nullable', 'string', 'max:120'],
            'details.weight' => ['nullable', 'numeric', 'min:0', 'max:999999'],
            'details.weightUnit' => ['nullable', Rule::in(['g', 'kg', 'ml', 'L'])],
            'details.dimensions.length' => ['nullable', 'numeric', 'min:0', 'max:999999'],
            'details.dimensions.width' => ['nullable', 'numeric', 'min:0', 'max:999999'],
            'details.dimensions.height' => ['nullable', 'numeric', 'min:0', 'max:999999'],
            'details.packagingType' => ['nullable', 'string', 'max:80'],
            'details.minimumOrder' => ['nullable', 'integer', 'min:1', 'max:1000000'],
            'details.maximumOrder' => ['nullable', 'integer', 'min:1', 'max:1000000'],
            'details.expirationDate' => ['nullable', 'date'],
            'details.shelfLife' => ['nullable', 'string', 'max:120'],
            'details.shippingNotes' => ['nullable', 'string', 'max:1000'],
            'details.producerName' => ['nullable', 'string', 'max:180'],
            'details.productSource' => ['nullable', Rule::in(['Farmer', 'Cooperative', 'Home-based producer', 'Manufacturer', 'Artisan', 'Other'])],
            'details.locallyProduced' => ['nullable', 'boolean'],
            'details.productionMethod' => ['nullable', 'string', 'max:1000'],
            'details.productStory' => ['nullable', 'string', 'max:3000'],
            'details.videoCoverIndex' => ['nullable', 'integer', 'min:0', 'max:9'],
            'isActive' => ['sometimes', 'boolean'],
        ]);

        $variations = $validated['variations'] ?? [];
        $combinations = $validated['variationCombinations'] ?? [];
        $variationNames = collect($variations)
            ->map(fn (array $variation) => mb_strtolower(trim($variation['name'])))
            ->values();
        abort_if($variationNames->unique()->count() !== $variationNames->count(), 422, 'Variation group names must be unique.');
        foreach ($variations as $variation) {
            $options = collect($variation['options'])
                ->map(fn (string $option) => mb_strtolower(trim($option)))
                ->values();
            abort_if($options->unique()->count() !== $options->count(), 422, 'Options within a variation group must be unique.');
        }
        if ($variations && ! $combinations) {
            abort(422, 'Set a price and stock for every variation combination.');
        }
        if (! $variations && $combinations) {
            abort(422, 'Variation combinations require at least one variation group.');
        }
        if ($variations) {
            $expected = [[]];
            foreach ($variations as $variation) {
                $expected = collect($expected)->flatMap(fn (array $prefix) => collect($variation['options'])
                    ->map(fn (string $option) => [...$prefix, ['name' => $variation['name'], 'value' => $option]]))
                    ->all();
            }
            abort_if(count($expected) > 250, 422, 'A product can have up to 250 variation combinations.');
            $expectedKeys = collect($expected)->map(fn (array $options) => $this->variationKey($options))->sort()->values();
            $combinationKeys = collect($combinations)->map(fn (array $combination) => $this->variationKey($combination['options']))->sort()->values();
            abort_unless(
                $expectedKeys->all() === $combinationKeys->all(),
                422,
                'Add exactly one price and stock entry for every variation combination.'
            );
            $stock = array_sum(array_column($combinations, 'stock'));
        } else {
            $stock = (int) $validated['stock'];
        }
        $maximumOrder = $validated['details']['maximumOrder'] ?? null;
        $minimumOrder = $validated['details']['minimumOrder'] ?? 1;
        abort_if($maximumOrder !== null && $maximumOrder < $minimumOrder, 422, 'Maximum order must be at least the minimum order.');

        $submittedSkus = collect([
            $validated['sku'] ?? null,
            ...collect($combinations)->pluck('sku')->all(),
        ])->filter(fn ($sku) => is_string($sku) && trim($sku) !== '')
            ->map(fn (string $sku) => mb_strtolower(trim($sku)))
            ->values();
        abort_if($submittedSkus->unique()->count() !== $submittedSkus->count(), 422, 'Product and variation SKUs must be unique.');
        $existingSkus = $application->products()
            ->when($product, fn ($query) => $query->where('id', '<>', $product->id))
            ->get(['id', 'sku', 'variation_combinations'])
            ->flatMap(fn (SellerProduct $existingProduct) => [
                $existingProduct->sku,
                ...collect($existingProduct->variation_combinations ?? [])->pluck('sku')->all(),
            ])
            ->filter(fn ($sku) => is_string($sku) && trim($sku) !== '')
            ->map(fn (string $sku) => mb_strtolower(trim($sku)));
        abort_if($submittedSkus->intersect($existingSkus)->isNotEmpty(), 422, 'A product or variation SKU is already in use by this shop.');

        return [
            ...collect($validated)->except(['imageUrl', 'isActive', 'variationCombinations', 'details', 'subcategory', 'sku', 'criticalStockLevel'])->all(),
            'image_url' => $request->input('imageUrl'),
            'critical_stock_level' => $validated['criticalStockLevel'] ?? $product?->critical_stock_level ?? 5,
            'variations' => $variations,
            'variation_combinations' => $combinations,
            'subcategory' => $validated['subcategory'] ?? null,
            'sku' => $validated['sku'] ?? null,
            'product_details' => $validated['details'] ?? [],
            'stock' => $stock,
            'is_active' => $request->boolean('isActive', true),
        ];
    }

    private function variationKey(array $options): string
    {
        return json_encode(collect($options)->sortBy('name')->values()->all(), JSON_THROW_ON_ERROR);
    }

    private function validateShopNameIsAllowed(string $shopName): void
    {
        if (preg_match('/\btuklas\s+(?:official|support|admin|marketplace)\b|\b(?:admin|administrator|customer\s+support)\b|\bverified\s+by\s+tuklas\b/iu', $shopName) === 1) {
            throw ValidationException::withMessages([
                'shopName' => 'Please enter an appropriate shop name.',
            ]);
        }
    }

    private function validateCompleteLocationAddress(string $address, string $field): void
    {
        $parts = array_values(array_filter(
            preg_split('/[,;\n]+/', trim($address)) ?: [],
            fn (string $part) => trim($part) !== ''
        ));
        $hasBarangayMarker = preg_match('/\b(?:brgy\.?|barangay|purok|sitio)\b/iu', $address) === 1;
        if (preg_match('/[\p{L}\p{N}]/u', $address) !== 1
            || count($parts) < 3
            || (count($parts) < 4 && ! $hasBarangayMarker)) {
            throw ValidationException::withMessages([
                $field => 'Please provide your barangay, city/municipality, and province.',
            ]);
        }
    }

    private function validateShopNameIsAvailable(string $shopName, ?SellerApplication $existing): void
    {
        $query = SellerApplication::query()
            ->whereRaw('LOWER(shop_name) = ?', [mb_strtolower($shopName)])
            ->where('status', '!=', 'rejected');

        if ($existing) {
            $query->where('id', '!=', $existing->id);
        }

        if ($query->exists()) {
            throw ValidationException::withMessages([
                'shopName' => 'This shop name is already taken.',
            ]);
        }
    }

    private function validateUniqueSamplePhotos(array $newPhotos, array $existingPaths = []): void
    {
        $hashes = [];

        foreach ($existingPaths as $path) {
            if (! Storage::disk('public')->exists($path)) {
                continue;
            }
            $hash = hash_file('sha256', Storage::disk('public')->path($path));
            if ($hash !== false) {
                $hashes[$hash] = true;
            }
        }

        foreach ($newPhotos as $photo) {
            $hash = hash_file('sha256', $photo->getRealPath());
            if ($hash === false) {
                throw ValidationException::withMessages([
                    'sampleProductPhotos' => 'Unable to process uploaded image.',
                ]);
            }
            if (isset($hashes[$hash])) {
                throw ValidationException::withMessages([
                    'sampleProductPhotos' => 'Duplicate sample photo uploads are not allowed.',
                ]);
            }
            $hashes[$hash] = true;
        }
    }

    private function applicationData(SellerApplication $application): array
    {
        $details = $application->application_data ?? [];
        $storedDocuments = $application->documents ?? [];

        return [
            'id' => $application->id,
            'shopName' => $application->shop_name,
            'category' => $application->category,
            'status' => $application->status,
            'archivedStatus' => $application->archived_status,
            'submittedAt' => $application->created_at,
            'details' => collect($application->application_data)
                ->except(['shopLogoPath', 'shopBannerPath', 'sampleProductPhotoPaths'])
                ->all(),
            'documents' => collect($storedDocuments)
                ->map(fn () => true)
                ->all(),
            'documentNames' => array_intersect_key($details['documentNames'] ?? [], $storedDocuments),
            'documentStatuses' => collect(self::DOCUMENT_FIELDS)->mapWithKeys(
                fn (string $field) => [
                    $field => $details['documentStatuses'][$field]
                        ?? (isset($storedDocuments[$field]) ? 'uploaded' : 'not_uploaded'),
                ]
            )->all(),
            'documentReviews' => $details['documentReviews'] ?? [],
            'reviewerNote' => $application->reviewer_note,
            'reviewedAt' => $application->reviewed_at,
        ];
    }

    private function productData(SellerProduct $product): array
    {
        $reviews = ProductReview::query()->where('seller_product_id', $product->id);
        $media = $product->product_media ?? ($product->image_path ? [$product->image_path] : []);
        $details = $product->product_details ?? [];
        $videoUrl = $product->video_path ? url("/api/marketplace/products/{$product->id}/video") : null;

        return [
            'id' => $product->id,
            'name' => $product->name,
            'category' => $product->category,
            'subcategory' => $product->subcategory,
            'description' => $product->description,
            'price' => $product->price,
            'unit' => $product->unit,
            'stock' => $product->stock,
            'criticalStockLevel' => $product->critical_stock_level,
            'sku' => $product->sku,
            'details' => $details,
            'imageUrl' => $media
                ? url("/api/marketplace/products/{$product->id}/media/0")
                : ($product->image_url ?: '/images/handwoven-basket.svg'),
            'images' => $media
                ? collect($media)->keys()->map(fn (int $index) => url("/api/marketplace/products/{$product->id}/media/{$index}"))->all()
                : [$product->image_url ?: '/images/handwoven-basket.svg'],
            'mediaCount' => count($media),
            'producerImages' => collect($product->producer_media ?? [])
                ->keys()
                ->map(fn (int $index) => url("/api/marketplace/products/{$product->id}/producer-media/{$index}"))
                ->all(),
            'videoUrl' => $videoUrl,
            'variations' => $product->variations ?? [],
            'variationCombinations' => $product->variation_combinations ?? [],
            'tag' => 'Local seller',
            'rating' => (float) ($reviews->avg('rating') ?? 0),
            'reviews' => $reviews->count(),
            'sold' => 0,
            'location' => 'Sta. Maria, Bulacan',
            'isActive' => $product->is_active,
            'updatedAt' => $product->updated_at?->toISOString(),
            'adminSuspended' => $product->admin_suspended,
            'moderationReason' => $product->admin_moderation_reason,
        ];
    }
}
