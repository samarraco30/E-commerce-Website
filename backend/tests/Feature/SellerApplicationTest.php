<?php

namespace Tests\Feature;

use App\Models\SellerApplication;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class SellerApplicationTest extends TestCase
{
    use RefreshDatabase;

    private function applicationPayload(): array
    {
        return [
            'shopName' => 'Sta Maria Farm Shop',
            'category' => 'Agricultural Products',
            'productCategories' => ['Agricultural Products'],
            'businessType' => 'physical_store_owner',
            'description' => 'Fresh produce and handmade goods from our local community.',
            'businessName' => 'Sta Maria Farm Shop',
            'registrationType' => 'dti',
            'registrationNumber' => 'DTI-12345',
            'businessAddress' => '12 Market Road',
            'businessBarangay' => 'Poblacion',
            'businessCity' => 'Sta. Maria',
            'dateOfBirth' => '1995-06-15',
            'contactNumber' => '09123456789',
            'shopPhone' => '09123456789',
            'shopEmail' => 'shop@example.com',
            'shopeeAccount' => 'farmshop',
            'pickupAddress' => '142 JP Rizal St., Barangay Poblacion, Sta. Maria, Bulacan',
            'pickupStreet' => '142 JP Rizal St.',
            'pickupBarangay' => 'Poblacion',
            'pickupCity' => 'Sta. Maria',
            'pickupProvince' => 'Bulacan',
            'sameAsPickupAddress' => true,
            'storefrontAddress' => '142 JP Rizal St., Brgy. Poblacion, Santa Maria, Bulacan',
            'payoutMethod' => 'gcash',
            'payoutAccountName' => 'Taylor Buyer',
            'payoutBank' => 'GCash',
            'payoutAccountNumber' => '1234567890',
            'governmentIdType' => 'Philippine National ID (PhilSys)',
            'fulfillmentOptions' => ['delivery'],
            'termsAccepted' => true,
        ];
    }

    public function test_buyer_can_submit_a_private_seller_application(): void
    {
        Storage::fake('local');
        Storage::fake('public');
        $user = User::factory()->create();

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application', [
                ...$this->applicationPayload(),
                'firstName' => 'Taylor',
                'middleName' => 'A.',
                'lastName' => 'Buyer',
                'dateOfBirth' => '1995-06-15',
                'gender' => 'prefer_not_to_say',
                'emailAddress' => 'taylor@example.com',
                'contactNumber' => '09123456789',
                'shopeeAccount' => 'https://facebook.com/example-shop',
                'businessType' => 'self_owned_business',
                'productCategories' => ['Local Delicacies', 'Pasalubong'],
                'category' => 'Local Delicacies',
                'description' => 'Fresh produce from our family farm.',
                'shopLogo' => UploadedFile::fake()->image('logo.png', 300, 300),
                'sampleProductPhotos' => [
                    UploadedFile::fake()->image('sample-one.jpg', 100, 100),
                    UploadedFile::fake()->image('sample-two.jpg', 200, 200),
                ],
                'governmentId' => UploadedFile::fake()->createWithContent('id.pdf', "%PDF-1.4\nID"),
                'proofBusinessAddress' => UploadedFile::fake()->createWithContent('address.pdf', "%PDF-1.4\nAddress"),
                'customerTransactionScreenshots' => UploadedFile::fake()->image('transactions.jpg'),
                'businessRegistration' => UploadedFile::fake()->createWithContent('registration.pdf', "%PDF-1.4\nRegistration"),
                'mayorPermit' => UploadedFile::fake()->createWithContent('permit.pdf', "%PDF-1.4\nPermit"),
            ])
            ->assertCreated()
            ->assertJsonPath('data.status', 'pending')
            ->assertJsonPath('data.shopName', 'Sta Maria Farm Shop')
            ->assertJsonPath('data.details.firstName', 'Taylor')
            ->assertJsonPath('data.details.dateOfBirth', '1995-06-15')
            ->assertJsonPath('data.details.businessType', 'self_owned_business')
            ->assertJsonPath('data.details.governmentIdType', 'Philippine National ID (PhilSys)')
            ->assertJsonPath('data.details.productCategories.1', 'Pasalubong')
            ->assertJsonPath('data.details.description', 'Fresh produce from our family farm.')
            ->assertJsonCount(2, 'data.details.sampleProductPhotoUrls')
            ->assertJsonPath('data.details.shopLogoPath', null)
            ->assertJsonPath('data.details.payoutAccountNumber', '1234567890')
            ->assertJsonPath('data.details.payoutMethod', 'gcash')
            ->assertJsonPath('data.details.fulfillmentOptions.0', 'delivery')
            ->assertJsonPath('data.details.termsAccepted', true)
            ->assertJsonPath('data.details.registrationStatus', 'submitted')
            ->assertJsonPath('data.details.registrationStep', 5)
            ->assertJsonStructure(['data' => ['details' => ['termsAcceptedAt']]])
            ->assertJsonPath('data.documents.governmentId', true)
            ->assertJsonPath('data.documents.customerTransactionScreenshots', true);

        $application = SellerApplication::firstOrFail();
        $this->assertSame('pending', $application->status);
        $this->assertNotSame(
            '1234567890',
            $application->getRawOriginal('application_data')
        );
        Storage::disk('local')->assertExists($application->documents['governmentId']);
        Storage::disk('local')->assertExists($application->documents['customerTransactionScreenshots']);
        Storage::disk('public')->assertExists($application->application_data['shopLogoPath']);
        $this->assertCount(2, $application->application_data['sampleProductPhotoPaths']);
        foreach ($application->application_data['sampleProductPhotoPaths'] as $path) {
            Storage::disk('public')->assertExists($path);
        }

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application', $this->applicationPayload())
            ->assertConflict();
    }

    public function test_self_owned_business_can_submit_without_physical_store_registration_documents(): void
    {
        Storage::fake('local');
        $user = User::factory()->create();
        $payload = $this->applicationPayload();
        unset(
            $payload['businessName'],
            $payload['registrationType'],
            $payload['registrationNumber'],
            $payload['businessAddress'],
            $payload['businessBarangay'],
            $payload['businessCity']
        );

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application', [
                ...$payload,
                'businessType' => 'self_owned_business',
                'shopeeAccount' => 'https://facebook.com/example-shop',
                'governmentId' => UploadedFile::fake()->createWithContent('id.pdf', "%PDF-1.4\nID"),
                'proofBusinessAddress' => UploadedFile::fake()->createWithContent('residency.pdf', "%PDF-1.4\nResidency"),
                'customerTransactionScreenshots' => UploadedFile::fake()->image('transactions.jpg'),
                'shopLogo' => UploadedFile::fake()->image('logo.png', 300, 300),
                'sampleProductPhotos' => [UploadedFile::fake()->image('sample.jpg')],
            ])
            ->assertCreated()
            ->assertJsonPath('data.documents.customerTransactionScreenshots', true)
            ->assertJsonPath('data.documents.businessRegistration', null);

        $application = SellerApplication::firstOrFail();
        Storage::disk('local')->assertExists($application->documents['customerTransactionScreenshots']);
        $this->assertArrayNotHasKey('businessRegistration', $application->documents);
    }

    public function test_payout_method_and_fulfillment_choice_are_required(): void
    {
        $user = User::factory()->create();
        $payload = $this->applicationPayload();
        unset($payload['payoutMethod'], $payload['fulfillmentOptions'], $payload['termsAccepted']);

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application', $payload)
            ->assertJsonValidationErrors(['payoutMethod', 'fulfillmentOptions', 'termsAccepted']);
    }

    public function test_physical_store_submission_requires_a_combined_business_document(): void
    {
        Storage::fake('local');
        Storage::fake('public');
        $user = User::factory()->create();

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application', [
                ...$this->applicationPayload(),
                'shopLogo' => UploadedFile::fake()->image('logo.png', 300, 300),
                'sampleProductPhotos' => [UploadedFile::fake()->image('sample.jpg')],
                'governmentId' => UploadedFile::fake()->createWithContent('id.pdf', "%PDF-1.4\nID"),
                'proofBusinessAddress' => UploadedFile::fake()->createWithContent('residency.pdf', "%PDF-1.4\nResidency"),
            ])
            ->assertJsonValidationErrors(['businessRegistration']);
    }

    public function test_final_submission_accepts_only_gcash_and_delivery_for_step_four(): void
    {
        $user = User::factory()->create();
        $payload = $this->applicationPayload();
        $payload['payoutMethod'] = 'maya';
        $payload['payoutBank'] = 'Maya';
        $payload['fulfillmentOptions'] = ['store_pickup'];

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application', $payload)
            ->assertJsonValidationErrors(['payoutMethod', 'payoutBank', 'fulfillmentOptions.0']);
    }

    public function test_government_id_type_must_be_a_supported_option(): void
    {
        $user = User::factory()->create();
        $payload = $this->applicationPayload();
        $payload['governmentIdType'] = 'Unrecognized ID';

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application', $payload)
            ->assertJsonValidationErrors(['governmentIdType']);
    }

    public function test_self_owned_business_requires_a_valid_social_shop_url(): void
    {
        $user = User::factory()->create();
        $payload = $this->applicationPayload();
        $payload['businessType'] = 'self_owned_business';
        $payload['shopeeAccount'] = 'not-a-url';

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application', $payload)
            ->assertJsonValidationErrors(['shopeeAccount']);
    }

    public function test_seller_application_requires_an_adult_and_eleven_digit_contact_number(): void
    {
        $user = User::factory()->create();
        $payload = $this->applicationPayload();
        $payload['dateOfBirth'] = now()->subYears(17)->toDateString();
        $payload['contactNumber'] = '09123abc';

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application', $payload)
            ->assertJsonValidationErrors(['dateOfBirth', 'contactNumber']);
    }

    public function test_shop_profile_draft_saves_validated_profile_and_images(): void
    {
        Storage::fake('public');
        $user = User::factory()->create();

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application/draft', [
                'businessType' => 'self_owned_business',
                'shopName' => '  Maria  Bakery ',
                'description' => 'Fresh local breads and pastries made every morning.',
                'productCategories' => ['Food & Beverages', 'Local Delicacies'],
                'shopLogo' => UploadedFile::fake()->image('logo.png', 300, 300),
                'sampleProductPhotos' => [UploadedFile::fake()->image('bread.jpg', 120, 120)],
            ])
            ->assertCreated()
            ->assertJsonPath('data.status', 'draft')
            ->assertJsonPath('data.shopName', 'Maria Bakery')
            ->assertJsonPath('data.details.businessType', 'self_owned_business')
            ->assertJsonPath('data.details.registrationStatus', 'in_progress')
            ->assertJsonPath('data.details.registrationStep', 3)
            ->assertJsonPath('data.details.productCategories.1', 'Local Delicacies')
            ->assertJsonCount(1, 'data.details.sampleProductPhotoUrls');

        $application = SellerApplication::firstOrFail();
        Storage::disk('public')->assertExists($application->application_data['shopLogoPath']);
        Storage::disk('public')->assertExists($application->application_data['sampleProductPhotoPaths'][0]);
    }

    public function test_progress_saves_account_data_and_private_id_on_the_users_existing_application(): void
    {
        Storage::fake('local');
        $user = User::factory()->create();
        $payload = [
            'completedStep' => 1,
            'firstName' => 'Taylor',
            'middleName' => '',
            'lastName' => 'Buyer',
            'dateOfBirth' => '1995-06-15',
            'gender' => 'prefer_not_to_say',
            'emailAddress' => 'taylor@example.com',
            'contactNumber' => '09123456789',
            'governmentIdType' => 'Philippine National ID (PhilSys)',
            'governmentId' => UploadedFile::fake()->createWithContent('id.pdf', "%PDF-1.4\nID"),
        ];

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application/progress', $payload)
            ->assertCreated()
            ->assertJsonPath('data.status', 'draft')
            ->assertJsonPath('data.details.registrationStatus', 'in_progress')
            ->assertJsonPath('data.details.registrationStep', 2)
            ->assertJsonPath('data.details.firstName', 'Taylor')
            ->assertJsonPath('data.documents.governmentId', true);

        $application = SellerApplication::firstOrFail();
        Storage::disk('local')->assertExists($application->documents['governmentId']);

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application/progress', [
                ...$payload,
                'governmentId' => null,
                'firstName' => 'Taylor Ann',
            ])
            ->assertOk()
            ->assertJsonPath('data.details.firstName', 'Taylor Ann')
            ->assertJsonPath('data.documents.governmentId', true);

        $this->assertSame(1, SellerApplication::where('user_id', $user->id)->count());
        $this->assertSame('Taylor Ann', $application->fresh()->application_data['firstName']);

        $this->actingAs($user, 'sanctum')
            ->getJson('/api/seller/application')
            ->assertJsonPath('data.details.registrationStep', 2)
            ->assertJsonPath('data.details.firstName', 'Taylor Ann')
            ->assertJsonPath('data.documents.governmentId', true);
    }

    public function test_progress_rejects_underage_applicants_and_invalid_contact_numbers(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application/progress', [
                'completedStep' => 1,
                'firstName' => 'Taylor',
                'lastName' => 'Buyer',
                'dateOfBirth' => now()->subYears(17)->toDateString(),
                'emailAddress' => 'taylor@example.com',
                'contactNumber' => '0912345678',
                'governmentIdType' => 'Philippine National ID (PhilSys)',
                'governmentId' => UploadedFile::fake()->createWithContent('id.pdf', "%PDF-1.4\nID"),
            ])
            ->assertJsonValidationErrors(['dateOfBirth', 'contactNumber']);
    }

    public function test_payout_progress_requires_completed_shop_and_verification_steps(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application/progress', [
                'completedStep' => 4,
                'payoutMethod' => 'gcash',
                'payoutAccountName' => 'Taylor Buyer',
                'payoutBank' => 'GCash',
                'payoutAccountNumber' => '1234567890',
                'fulfillmentOptions' => ['delivery'],
            ])
            ->assertConflict();
    }

    public function test_payout_progress_saves_fields_without_overwriting_account_or_shop_data(): void
    {
        $user = User::factory()->create();
        $application = SellerApplication::create([
            'user_id' => $user->id,
            'shop_name' => 'Maria Bakery',
            'category' => 'Food & Beverages',
            'status' => 'draft',
            'application_data' => [
                'firstName' => 'Taylor',
                'businessType' => 'self_owned_business',
                'pickupAddress' => '12 Main St, Barangay Poblacion, Sta. Maria, Bulacan',
                'registrationStep' => 4,
            ],
        ]);

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application/progress', [
                'completedStep' => 4,
                'payoutMethod' => 'gcash',
                'payoutAccountName' => 'Taylor Buyer',
                'payoutBank' => 'GCash',
                'payoutAccountNumber' => '1234567890',
                'fulfillmentOptions' => ['delivery'],
            ])
            ->assertOk()
            ->assertJsonPath('data.details.registrationStep', 5)
            ->assertJsonPath('data.details.payoutMethod', 'gcash')
            ->assertJsonPath('data.details.firstName', 'Taylor')
            ->assertJsonPath('data.shopName', 'Maria Bakery');

        $this->assertSame(1, SellerApplication::where('user_id', $user->id)->count());
        $this->assertSame('draft', $application->fresh()->status);
    }

    public function test_payout_progress_rejects_methods_and_fulfillment_options_not_offered_by_step_four(): void
    {
        $user = User::factory()->create();
        SellerApplication::create([
            'user_id' => $user->id,
            'shop_name' => 'Maria Bakery',
            'category' => 'Food & Beverages',
            'status' => 'draft',
            'application_data' => [
                'businessType' => 'self_owned_business',
                'pickupAddress' => '12 Main St, Barangay Poblacion, Sta. Maria, Bulacan',
                'registrationStep' => 4,
            ],
        ]);

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application/progress', [
                'completedStep' => 4,
                'payoutMethod' => 'maya',
                'payoutAccountName' => 'Taylor Buyer',
                'payoutBank' => 'Maya',
                'payoutAccountNumber' => '1234567890',
                'fulfillmentOptions' => ['store_pickup'],
            ])
            ->assertJsonValidationErrors(['payoutMethod', 'payoutBank', 'fulfillmentOptions.0']);
    }

    public function test_shop_profile_draft_rejects_case_insensitive_duplicate_names(): void
    {
        Storage::fake('public');
        $existingUser = User::factory()->create();
        SellerApplication::create([
            'user_id' => $existingUser->id,
            'shop_name' => 'Maria Bakery',
            'category' => 'Food & Beverages',
            'status' => 'draft',
            'application_data' => [],
        ]);
        $user = User::factory()->create();

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application/draft', [
                'businessType' => 'self_owned_business',
                'shopName' => 'maria bakery',
                'description' => 'Fresh local breads and pastries made every morning.',
                'productCategories' => ['Food & Beverages'],
                'shopLogo' => UploadedFile::fake()->image('logo.png', 300, 300),
                'sampleProductPhotos' => [UploadedFile::fake()->image('bread.jpg', 120, 120)],
            ])
            ->assertJsonValidationErrors(['shopName']);
    }

    public function test_shop_profile_draft_rejects_invalid_categories_and_short_descriptions(): void
    {
        Storage::fake('public');
        $user = User::factory()->create();

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application/draft', [
                'businessType' => 'self_owned_business',
                'shopName' => 'Maria Bakery',
                'description' => 'Too short',
                'productCategories' => ['Not a valid category'],
                'shopLogo' => UploadedFile::fake()->image('logo.png', 300, 300),
            ])
            ->assertJsonValidationErrors(['description', 'productCategories.0']);
    }

    public function test_shop_profile_draft_requires_a_sample_photo_and_rejects_duplicates(): void
    {
        Storage::fake('public');
        $user = User::factory()->create();
        $basePayload = [
            'businessType' => 'self_owned_business',
            'shopName' => 'Maria Bakery',
            'description' => 'Fresh local breads and pastries made every morning.',
            'productCategories' => ['Food & Beverages'],
            'shopLogo' => UploadedFile::fake()->image('logo.png', 300, 300),
        ];

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application/draft', $basePayload)
            ->assertJsonValidationErrors(['sampleProductPhotos']);

        $duplicatePhoto = UploadedFile::fake()->image('bread.jpg', 120, 120);
        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application/draft', [
                ...$basePayload,
                'sampleProductPhotos' => [$duplicatePhoto, $duplicatePhoto],
            ])
            ->assertJsonValidationErrors(['sampleProductPhotos']);
    }

    public function test_verification_draft_saves_addresses_and_private_documents_for_manual_review(): void
    {
        Storage::fake('local');
        Storage::fake('public');
        $user = User::factory()->create();
        $profile = [
            'businessType' => 'physical_store_owner',
            'shopName' => 'Sta Maria Farm Shop',
            'description' => 'Fresh produce and handmade goods from our local community.',
            'productCategories' => ['Agricultural Products'],
        ];

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application/draft', [
                ...$profile,
                'shopLogo' => UploadedFile::fake()->image('logo.png', 300, 300),
                'sampleProductPhotos' => [UploadedFile::fake()->image('sample.jpg', 120, 120)],
            ])
            ->assertCreated();

        $pickupAddress = '142 JP Rizal St., Barangay Poblacion, Santa Maria, Bulacan';
        $addressFields = [
            'pickupAddress' => $pickupAddress,
            'pickupStreet' => '142 JP Rizal St.',
            'pickupBarangay' => 'Poblacion',
            'pickupCity' => 'Santa Maria',
            'pickupProvince' => 'Bulacan',
            'sameAsPickupAddress' => '1',
        ];
        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application/draft', [
                ...$profile,
                ...$addressFields,
                'proofBusinessAddress' => UploadedFile::fake()->createWithContent('residency.pdf', "%PDF-1.4\nResidency"),
            ])
            ->assertJsonValidationErrors(['businessRegistration']);

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application/draft', [
                ...$profile,
                ...$addressFields,
                'storefrontAddress' => 'This address is intentionally ignored while same-as-pickup is checked.',
                'proofBusinessAddress' => UploadedFile::fake()->createWithContent('residency.pdf', "%PDF-1.4\nResidency"),
                'businessRegistration' => UploadedFile::fake()->createWithContent('dti.pdf', "%PDF-1.4\nDTI"),
            ])
            ->assertOk()
            ->assertJsonPath('data.details.pickupAddress', $pickupAddress)
            ->assertJsonPath('data.details.pickupStreet', '142 JP Rizal St.')
            ->assertJsonPath('data.details.pickupBarangay', 'Poblacion')
            ->assertJsonPath('data.details.pickupCity', 'Santa Maria')
            ->assertJsonPath('data.details.pickupProvince', 'Bulacan')
            ->assertJsonPath('data.details.registrationStep', 4)
            ->assertJsonPath('data.details.registrationStatus', 'in_progress')
            ->assertJsonPath('data.details.storefrontAddress', $pickupAddress)
            ->assertJsonPath('data.documentStatuses.proofBusinessAddress', 'pending_verification')
            ->assertJsonPath('data.documentStatuses.businessRegistration', 'pending_verification')
            ->assertJsonPath('data.documentNames.proofBusinessAddress', 'residency.pdf');

        $application = SellerApplication::firstOrFail();
        Storage::disk('local')->assertExists($application->documents['proofBusinessAddress']);
        Storage::disk('local')->assertExists($application->documents['businessRegistration']);
        $this->assertArrayNotHasKey('mayorPermit', $application->documents);
        Storage::disk('public')->assertMissing($application->documents['proofBusinessAddress']);

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application/draft', [
                ...$profile,
                'pickupAddress' => $pickupAddress,
                'pickupStreet' => '142 JP Rizal St.',
                'pickupBarangay' => 'Poblacion',
                'pickupCity' => 'Santa Maria',
                'pickupProvince' => 'Bulacan',
                'sameAsPickupAddress' => '0',
                'storefrontAddress' => '12 Market Road',
            ])
            ->assertJsonValidationErrors(['storefrontAddress']);
    }

    public function test_verification_draft_requires_structured_pickup_address_fields(): void
    {
        Storage::fake('public');
        $user = User::factory()->create();
        $profile = [
            'businessType' => 'self_owned_business',
            'shopName' => 'Maria Bakery',
            'description' => 'Fresh local breads and pastries made every morning.',
            'productCategories' => ['Food & Beverages'],
        ];

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application/draft', [
                ...$profile,
                'shopLogo' => UploadedFile::fake()->image('logo.png', 300, 300),
                'sampleProductPhotos' => [UploadedFile::fake()->image('bread.jpg', 120, 120)],
            ])
            ->assertCreated();

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application/draft', [
                ...$profile,
                'pickupAddress' => '12 Market Street, Barangay Poblacion, Sta. Maria, Bulacan',
                'sameAsPickupAddress' => true,
                'shopeeAccount' => 'https://facebook.com/maria-bakery',
            ])
            ->assertJsonValidationErrors([
                'pickupStreet',
                'pickupBarangay',
                'pickupCity',
                'pickupProvince',
            ]);
    }

    public function test_seller_pickup_address_must_be_within_santa_maria_bulacan(): void
    {
        $user = User::factory()->create();
        $payload = $this->applicationPayload();
        $payload['pickupBarangay'] = 'A barangay outside Santa Maria';

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application', $payload)
            ->assertJsonValidationErrors(['pickupBarangay']);

        foreach (['Caypombo', 'Mag-asawang Sapa', 'Santa Clara', 'Sto. Tomas'] as $barangay) {
            $payload['pickupBarangay'] = $barangay;
            $this->actingAs($user, 'sanctum')
                ->postJson('/api/seller/application', $payload)
                ->assertJsonMissingValidationErrors(['pickupBarangay']);
        }

        $payload['pickupBarangay'] = 'Poblacion';
        $payload['pickupCity'] = 'Malolos';
        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application', $payload)
            ->assertJsonValidationErrors(['pickupCity']);

        $payload['pickupCity'] = 'Sta. Maria';
        $payload['pickupProvince'] = 'Pampanga';
        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application', $payload)
            ->assertJsonValidationErrors(['pickupProvince']);
    }

    public function test_administrator_can_review_a_document_and_the_decision_is_audited(): void
    {
        Storage::fake('local');
        Storage::fake('public');
        $applicant = User::factory()->create();
        $admin = User::factory()->create(['is_admin' => true]);
        $documentPath = UploadedFile::fake()
            ->createWithContent('residency.pdf', "%PDF-1.4\nResidency")
            ->store('seller-applications/private-documents');
        $registrationPath = UploadedFile::fake()
            ->createWithContent('registration.pdf', "%PDF-1.4\nRegistration")
            ->store('seller-applications/private-documents');
        $permitPath = UploadedFile::fake()
            ->createWithContent('permit.pdf', "%PDF-1.4\nPermit")
            ->store('seller-applications/private-documents');
        $logoPath = UploadedFile::fake()
            ->image('logo.png', 300, 300)
            ->store('seller-applications/storefront', 'public');
        $samplePhotoPath = UploadedFile::fake()
            ->image('sample.png', 120, 120)
            ->store('seller-applications/samples', 'public');
        $application = SellerApplication::create([
            'user_id' => $applicant->id,
            'shop_name' => 'Farm Shop',
            'category' => 'Agricultural Products',
            'status' => 'pending',
            'documents' => [
                'proofBusinessAddress' => $documentPath,
                'businessRegistration' => $registrationPath,
                'mayorPermit' => $permitPath,
            ],
            'application_data' => [
                'businessType' => 'physical_store_owner',
                'shopLogoPath' => $logoPath,
                'sampleProductPhotoPaths' => [$samplePhotoPath],
                'documentStatuses' => [
                    'proofBusinessAddress' => 'pending_verification',
                    'businessRegistration' => 'pending_verification',
                    'mayorPermit' => 'pending_verification',
                ],
            ],
        ]);

        $this->actingAs($applicant, 'sanctum')
            ->patchJson("/api/admin/seller-applications/{$application->id}/documents/proofBusinessAddress", [
                'status' => 'verified',
            ])
            ->assertForbidden();

        $this->actingAs($admin, 'sanctum')
            ->patchJson("/api/admin/seller-applications/{$application->id}/documents/proofBusinessAddress", [
                'status' => 'resubmission_required',
                'reviewerNote' => 'Please upload a clearer utility bill.',
            ])
            ->assertOk()
            ->assertJsonPath('data.documentStatuses.proofBusinessAddress', 'resubmission_required')
            ->assertJsonPath('data.documentReviews.proofBusinessAddress.reviewerNote', 'Please upload a clearer utility bill.');

        $this->assertSame('rejected', $application->fresh()->status);
        $this->assertSame('Please upload a clearer utility bill.', $application->fresh()->reviewer_note);
        $this->assertSame(
            $admin->id,
            $application->fresh()->application_data['documentReviews']['proofBusinessAddress']['reviewedBy']
        );

        $this->actingAs($applicant, 'sanctum')
            ->postJson('/api/seller/application/draft', [
                'businessType' => 'physical_store_owner',
                'shopName' => 'Farm Shop',
                'description' => 'Fresh produce and handmade goods from our local community.',
                'productCategories' => ['Agricultural Products'],
                'pickupAddress' => '142 JP Rizal St., Barangay Poblacion, Santa Maria, Bulacan',
                'pickupStreet' => '142 JP Rizal St.',
                'pickupBarangay' => 'Poblacion',
                'pickupCity' => 'Santa Maria',
                'pickupProvince' => 'Bulacan',
                'sameAsPickupAddress' => true,
                'storefrontAddress' => '142 JP Rizal St., Brgy. Poblacion, Santa Maria, Bulacan',
                'businessName' => 'Farm Shop',
                'registrationType' => 'dti',
                'registrationNumber' => 'DTI-12345',
                'businessAddress' => '12 Market Road',
                'businessBarangay' => 'Poblacion',
                'businessCity' => 'Santa Maria',
                'proofBusinessAddress' => UploadedFile::fake()
                    ->createWithContent('new-residency.pdf', "%PDF-1.4\nUpdated residency"),
            ])
            ->assertOk()
            ->assertJsonPath('data.status', 'draft')
            ->assertJsonPath('data.documentStatuses.proofBusinessAddress', 'pending_verification');

        $resubmittedApplication = $application->fresh();
        $this->assertNotSame($documentPath, $resubmittedApplication->documents['proofBusinessAddress']);
        Storage::disk('local')->assertMissing($documentPath);
        Storage::disk('local')->assertExists($resubmittedApplication->documents['proofBusinessAddress']);
    }

    public function test_final_submission_can_reuse_shop_profile_media_saved_in_a_draft(): void
    {
        Storage::fake('local');
        Storage::fake('public');
        $user = User::factory()->create();
        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application/draft', [
                'businessType' => 'physical_store_owner',
                'shopName' => 'Sta Maria Farm Shop',
                'description' => 'Fresh produce and handmade goods from our local community.',
                'productCategories' => ['Agricultural Products'],
                'shopLogo' => UploadedFile::fake()->image('logo.png', 300, 300),
                'sampleProductPhotos' => [UploadedFile::fake()->image('sample.jpg', 120, 120)],
            ])
            ->assertCreated();

        $draft = SellerApplication::firstOrFail();
        $logoPath = $draft->application_data['shopLogoPath'];
        $samplePhotoPath = $draft->application_data['sampleProductPhotoPaths'][0];

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/application', [
                ...$this->applicationPayload(),
                'governmentId' => UploadedFile::fake()->createWithContent('id.pdf', "%PDF-1.4\nID"),
                'proofBusinessAddress' => UploadedFile::fake()->createWithContent('address.pdf', "%PDF-1.4\nAddress"),
                'businessRegistration' => UploadedFile::fake()->createWithContent('registration.pdf', "%PDF-1.4\nRegistration"),
            ])
            ->assertOk()
            ->assertJsonPath('data.status', 'pending');

        $application = SellerApplication::firstOrFail();
        $this->assertSame($logoPath, $application->application_data['shopLogoPath']);
        $this->assertSame([$samplePhotoPath], $application->application_data['sampleProductPhotoPaths']);
        Storage::disk('public')->assertExists($logoPath);
        Storage::disk('public')->assertExists($samplePhotoPath);
    }

    public function test_only_an_administrator_can_approve_a_seller_application(): void
    {
        $applicant = User::factory()->create();
        $application = SellerApplication::create([
            'user_id' => $applicant->id,
            'shop_name' => 'Farm Shop',
            'category' => 'Agricultural Products',
            'status' => 'pending',
            'application_data' => $this->applicationPayload(),
        ]);
        $reviewer = User::factory()->create();

        $this->actingAs($reviewer, 'sanctum')
            ->patchJson("/api/admin/seller-applications/{$application->id}", [
                'status' => 'approved',
            ])
            ->assertForbidden();

        $reviewer->forceFill(['is_admin' => true])->save();
        $this->actingAs($reviewer, 'sanctum')
            ->patchJson("/api/admin/seller-applications/{$application->id}", [
                'status' => 'approved',
                'reviewerNote' => 'Approved.',
            ])
            ->assertOk()
            ->assertJsonPath('data.status', 'approved');

        $this->actingAs($applicant, 'sanctum')
            ->getJson('/api/seller/dashboard')
            ->assertOk()
            ->assertJsonPath('metrics.products', 0);
    }

    public function test_approved_seller_can_manage_marketplace_products(): void
    {
        $user = User::factory()->create();
        $application = SellerApplication::create([
            'user_id' => $user->id,
            'shop_name' => 'Farm Shop',
            'category' => 'Agricultural Products',
            'status' => 'approved',
            'application_data' => $this->applicationPayload(),
        ]);

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/products', [
                'name' => 'Fresh Tomatoes',
                'category' => 'Agricultural Products',
                'description' => 'Locally grown tomatoes.',
                'price' => 80,
                'unit' => 'per kilo',
                'stock' => 12,
                'isActive' => true,
            ])
            ->assertCreated()
            ->assertJsonPath('data.name', 'Fresh Tomatoes');

        $this->getJson('/api/marketplace/products')
            ->assertOk()
            ->assertJsonPath('data.0.seller', 'Farm Shop')
            ->assertJsonPath('data.0.stock', 12);

        $this->assertDatabaseHas('seller_products', [
            'seller_application_id' => $application->id,
            'name' => 'Fresh Tomatoes',
            'stock' => 12,
        ]);
    }

    public function test_an_unapproved_seller_cannot_list_products(): void
    {
        $user = User::factory()->create();
        SellerApplication::create([
            'user_id' => $user->id,
            'shop_name' => 'Pending Shop',
            'category' => 'Handicrafts',
            'status' => 'pending',
            'application_data' => $this->applicationPayload(),
        ]);

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/seller/products', [
                'name' => 'Basket',
                'category' => 'Handicrafts',
                'description' => 'Handwoven basket.',
                'price' => 250,
                'unit' => 'per piece',
                'stock' => 3,
            ])
            ->assertForbidden();
    }

    public function test_seller_application_routes_require_authentication(): void
    {
        $this->getJson('/api/seller/application')->assertUnauthorized();
        $this->postJson('/api/seller/application', $this->applicationPayload())->assertUnauthorized();
    }

    public function test_uploaded_documents_are_only_available_to_administrators(): void
    {
        Storage::fake('local');
        $user = User::factory()->create();
        $application = SellerApplication::create([
            'user_id' => $user->id,
            'shop_name' => 'Farm Shop',
            'category' => 'Agricultural Products',
            'status' => 'pending',
            'application_data' => $this->applicationPayload(),
            'documents' => ['governmentId' => 'seller-applications/1/id.pdf'],
        ]);
        Storage::disk('local')->put('seller-applications/1/id.pdf', '%PDF-1.4 private');

        $this->actingAs($user, 'sanctum')
            ->get("/api/admin/seller-applications/{$application->id}/documents/governmentId")
            ->assertForbidden();

        $admin = User::factory()->create();
        $admin->forceFill(['is_admin' => true])->save();
        $this->actingAs($admin, 'sanctum')
            ->get("/api/admin/seller-applications/{$application->id}/documents/governmentId")
            ->assertOk()
            ->assertStreamedContent('%PDF-1.4 private');
    }

    public function test_local_testing_can_activate_a_seller_without_an_application(): void
    {
        $this->app->detectEnvironment(fn () => 'local');
        $user = User::factory()->create([
            'name' => 'Taylor Buyer',
            'email' => 'taylor@example.com',
        ]);

        $this->actingAs($user, 'sanctum')
            ->getJson('/api/seller/application')
            ->assertOk()
            ->assertJsonPath('data', null)
            ->assertJsonPath('testingAvailable', true);

        $this->postJson('/api/seller/test-activate')
            ->assertOk()
            ->assertJsonPath('data.status', 'approved')
            ->assertJsonPath('data.shopName', 'Taylor Buyer Test Shop');

        $this->getJson('/api/seller/dashboard')
            ->assertOk()
            ->assertJsonPath('shop.name', 'Taylor Buyer Test Shop');

        $this->assertDatabaseHas('seller_applications', [
            'user_id' => $user->id,
            'status' => 'approved',
            'reviewer_note' => 'Activated using the local-only test shortcut.',
        ]);
    }

    public function test_local_test_activation_is_not_available_outside_local_environment(): void
    {
        $this->app->detectEnvironment(fn () => 'production');
        $user = User::factory()->create();

        $this->actingAs($user, 'sanctum')
            ->getJson('/api/seller/application')
            ->assertOk()
            ->assertJsonPath('testingAvailable', false);

        $this->postJson('/api/seller/test-activate')->assertNotFound();

        $this->assertDatabaseMissing('seller_applications', [
            'user_id' => $user->id,
        ]);
    }
}
