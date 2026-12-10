<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class DeliveryAddressTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $now = now();
        DB::table('regions')->insert([
            'code' => '0300000000',
            'name' => 'Region 3',
            'is_active' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        DB::table('provinces')->insert([
            'code' => '0308000000',
            'region_code' => '0300000000',
            'name' => 'Bulacan',
            'is_active' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        DB::table('cities_municipalities')->insert([
            'code' => '0308600000',
            'region_code' => '0300000000',
            'province_code' => '0308000000',
            'name' => 'Sta. Maria',
            'type' => 'municipality',
            'is_active' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        DB::table('barangays')->insert([
            'code' => '0308600001',
            'city_municipality_code' => '0308600000',
            'name' => 'Poblacion',
            'is_active' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
    }

    public function test_a_buyer_can_save_an_address_and_make_it_the_default(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/addresses', [
                'label' => 'Home',
                'fullName' => 'Taylor Buyer',
                'email' => 'taylor@example.com',
                'phone' => '09123456789',
                'country' => 'Philippines',
                'regionCode' => '0300000000',
                'provinceCode' => '0308000000',
                'cityMunicipalityCode' => '0308600000',
                'barangayCode' => '0308600001',
                'address' => '12 Market Street',
                'barangay' => 'Poblacion',
                'city' => 'Sta. Maria',
                'province' => 'Bulacan',
                'postalCode' => '3022',
                'deliveryNotes' => 'Call on arrival',
                'latitude' => 14.8123,
                'longitude' => 120.9567,
                'locationAccuracy' => 'barangay',
                'locationConfirmed' => true,
            ])
            ->assertCreated()
            ->assertJsonPath('data.label', 'Home')
            ->assertJsonPath('data.province', 'Bulacan')
            ->assertJsonPath('data.country', 'Philippines')
            ->assertJsonPath('data.latitude', 14.8123)
            ->assertJsonPath('data.longitude', 120.9567)
            ->assertJsonPath('data.locationAccuracy', 'barangay')
            ->assertJsonPath('data.isDefault', true);

        $this->assertDatabaseHas('delivery_addresses', [
            'user_id' => $user->id,
            'label' => 'Home',
            'full_name' => 'Taylor Buyer',
            'postal_code' => '3022',
            'latitude' => 14.8123,
            'longitude' => 120.9567,
            'location_accuracy' => 'barangay',
            'is_default' => true,
        ]);
    }

    public function test_a_unique_barangay_zip_code_is_saved_when_the_form_leaves_it_blank(): void
    {
        DB::table('postal_codes')->insert([
            'postal_code' => '3023',
            'city_municipality_code' => '0308600000',
            'barangay_code' => '0308600001',
            'source' => 'test',
            'is_active' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        $user = User::factory()->create();

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/addresses', [
                'label' => 'Home',
                'fullName' => 'Taylor Buyer',
                'email' => 'taylor@example.com',
                'phone' => '09123456789',
                'country' => 'Philippines',
                'regionCode' => '0300000000',
                'provinceCode' => '0308000000',
                'cityMunicipalityCode' => '0308600000',
                'barangayCode' => '0308600001',
                'houseNumber' => '12',
                'city' => 'Sta. Maria',
                'latitude' => 14.8123,
                'longitude' => 120.9567,
                'locationAccuracy' => 'manual',
                'locationConfirmed' => true,
            ])
            ->assertCreated()
            ->assertJsonPath('data.postalCode', '3023');

        $this->assertDatabaseHas('delivery_addresses', [
            'user_id' => $user->id,
            'postal_code' => '3023',
        ]);
    }

    public function test_a_buyer_cannot_save_a_foreign_address(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/addresses', [
                'label' => 'Home',
                'fullName' => 'Taylor Buyer',
                'email' => 'taylor@example.com',
                'phone' => '09123456789',
                'address' => '10 Main Street',
                'country' => 'Canada',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('country');
    }

    public function test_a_new_philippine_address_requires_a_selected_location_hierarchy(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/addresses', [
                'label' => 'Home',
                'fullName' => 'Taylor Buyer',
                'email' => 'taylor@example.com',
                'phone' => '09123456789',
                'country' => 'Philippines',
                'city' => 'Sta. Maria',
                'houseNumber' => '12',
                'street' => 'Market Street',
                'latitude' => 14.8123,
                'longitude' => 120.9567,
                'locationAccuracy' => 'barangay',
                'locationConfirmed' => true,
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('regionCode');
    }

    public function test_a_delivery_address_pin_must_be_confirmed_before_saving(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/addresses', [
                'label' => 'Home',
                'fullName' => 'Taylor Buyer',
                'email' => 'taylor@example.com',
                'phone' => '09123456789',
                'country' => 'Philippines',
                'regionCode' => '0300000000',
                'provinceCode' => '0308000000',
                'cityMunicipalityCode' => '0308600000',
                'barangayCode' => '0308600001',
                'houseNumber' => '12',
                'city' => 'Sta. Maria',
                'latitude' => 14.8123,
                'longitude' => 120.9567,
                'locationAccuracy' => 'barangay',
                'locationConfirmed' => false,
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('locationConfirmed');
    }

    public function test_a_buyer_can_update_their_saved_delivery_address(): void
    {
        $user = User::factory()->create();
        $address = $user->deliveryAddresses()->create([
            'label' => 'Home',
            'full_name' => 'Taylor Buyer',
            'email' => 'taylor@example.com',
            'phone' => '09123456789',
            'address' => '12 Market Street',
            'barangay' => 'Poblacion',
            'city' => 'Sta. Maria',
            'postal_code' => '3022',
            'country' => 'Philippines',
            'is_default' => true,
        ]);

        $this->actingAs($user, 'sanctum')
            ->patchJson("/api/addresses/{$address->id}", [
                'label' => 'Work',
                'fullName' => 'Taylor Buyer',
                'email' => 'taylor@example.com',
                'phone' => '09123456789',
                'country' => 'Philippines',
                'regionCode' => '0300000000',
                'provinceCode' => '0308000000',
                'cityMunicipalityCode' => '0308600000',
                'barangayCode' => '0308600001',
                'houseNumber' => '10',
                'street' => 'Main Street',
                'city' => 'Sta. Maria',
                'province' => 'Bulacan',
                'postalCode' => '3022',
                'latitude' => 14.8123,
                'longitude' => 120.9567,
                'locationAccuracy' => 'barangay',
                'locationConfirmed' => true,
            ])
            ->assertOk()
            ->assertJsonPath('data.label', 'Work')
            ->assertJsonPath('data.city', 'Sta. Maria')
            ->assertJsonPath('data.country', 'Philippines')
            ->assertJsonPath('data.postalCode', '3022');
    }

    public function test_buyer_addresses_require_an_eleven_digit_phone_number(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/addresses', [
                'label' => 'Home',
                'fullName' => 'Taylor Buyer',
                'email' => 'taylor@example.com',
                'phone' => '09123ABC789',
                'country' => 'Philippines',
                'regionCode' => '0300000000',
                'provinceCode' => '0308000000',
                'cityMunicipalityCode' => '0308600000',
                'barangayCode' => '0308600001',
                'houseNumber' => '10',
                'city' => 'Sta. Maria',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('phone');
    }

    public function test_a_buyer_can_save_an_address_with_their_login_token(): void
    {
        $user = User::factory()->create([
            'email' => 'taylor@example.com',
            'password' => 'secret-pass-123',
        ]);

        $login = $this->postJson('/api/auth/login', [
            'email' => 'taylor@example.com',
            'password' => 'secret-pass-123',
        ])->assertOk();

        $token = $login->json('token');

        $this->withToken($token)
            ->postJson('/api/addresses', [
                'label' => 'Home',
                'fullName' => 'Taylor Buyer',
                'email' => 'taylor@example.com',
                'phone' => '09123456789',
                'country' => 'Philippines',
                'regionCode' => '0300000000',
                'provinceCode' => '0308000000',
                'cityMunicipalityCode' => '0308600000',
                'barangayCode' => '0308600001',
                'address' => '12 Market Street',
                'barangay' => 'Poblacion',
                'city' => 'Sta. Maria',
                'postalCode' => '3022',
                'latitude' => 14.8123,
                'longitude' => 120.9567,
                'locationAccuracy' => 'barangay',
                'locationConfirmed' => true,
            ])
            ->assertCreated()
            ->assertJsonPath('data.fullName', 'Taylor Buyer');

        $this->assertDatabaseHas('delivery_addresses', [
            'user_id' => $user->id,
            'label' => 'Home',
        ]);
    }

    public function test_barangay_map_search_uses_the_selected_locality_and_returns_coordinates(): void
    {
        Http::fake([
            'nominatim.openstreetmap.org/search*' => Http::response([
                [
                    'lat' => '14.8100',
                    'lon' => '120.9500',
                    'display_name' => 'Sta. Maria, Bulacan, Philippines',
                    'address' => ['city' => 'Sta. Maria'],
                ],
                [
                    'lat' => '14.8123',
                    'lon' => '120.9567',
                    'display_name' => 'Poblacion, Sta. Maria, Bulacan, Philippines',
                    'address' => ['suburb' => 'Poblacion'],
                ],
            ], 200),
        ]);

        $this->getJson('/api/locations/map-search?regionCode=0300000000&provinceCode=0308000000&cityMunicipalityCode=0308600000&barangayCode=0308600001')
            ->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0.latitude', 14.8123)
            ->assertJsonPath('data.0.longitude', 120.9567)
            ->assertJsonPath('data.0.precision', 'barangay')
            ->assertJsonPath('data.1.precision', 'approximate');

        Http::assertSent(fn ($request) => str_contains($request->url(), 'nominatim.openstreetmap.org')
            && str_contains($request['q'], 'Poblacion')
            && str_contains($request['q'], 'Sta. Maria')
            && str_contains($request['q'], 'Philippines'));
    }

    public function test_a_buyer_cannot_read_or_change_another_buyers_address(): void
    {
        $owner = User::factory()->create();
        $otherBuyer = User::factory()->create();
        $address = $owner->deliveryAddresses()->create([
            'label' => 'Home',
            'full_name' => 'Taylor Buyer',
            'email' => 'taylor@example.com',
            'phone' => '09123456789',
            'address' => '12 Market Street',
            'barangay' => 'Poblacion',
            'city' => 'Sta. Maria',
            'postal_code' => '3022',
            'is_default' => true,
        ]);

        $this->actingAs($otherBuyer, 'sanctum')
            ->patchJson("/api/addresses/{$address->id}", ['label' => 'Not mine'])
            ->assertNotFound();

        $this->assertDatabaseHas('delivery_addresses', [
            'id' => $address->id,
            'label' => 'Home',
            'user_id' => $owner->id,
        ]);
    }

    public function test_buyer_can_change_default_and_removing_default_promotes_another_address(): void
    {
        $user = User::factory()->create();
        $firstAddress = $user->deliveryAddresses()->create([
            'label' => 'Home',
            'full_name' => 'Taylor Buyer',
            'email' => 'taylor@example.com',
            'phone' => '09123456789',
            'address' => '12 Market Street',
            'barangay' => 'Poblacion',
            'city' => 'Sta. Maria',
            'postal_code' => '3022',
            'is_default' => true,
        ]);
        $secondAddress = $user->deliveryAddresses()->create([
            'label' => 'Work',
            'full_name' => 'Taylor Buyer',
            'email' => 'taylor@example.com',
            'phone' => '09123456789',
            'address' => '20 Town Road',
            'barangay' => 'Bagbaguin',
            'city' => 'Sta. Maria',
            'postal_code' => '3022',
            'is_default' => false,
        ]);

        $this->actingAs($user, 'sanctum')
            ->patchJson("/api/addresses/{$secondAddress->id}", ['isDefault' => true])
            ->assertOk()
            ->assertJsonPath('data.isDefault', true);

        $this->assertDatabaseHas('delivery_addresses', [
            'id' => $firstAddress->id,
            'is_default' => false,
        ]);

        $this->deleteJson("/api/addresses/{$secondAddress->id}")
            ->assertOk()
            ->assertJsonPath('data.0.id', $firstAddress->id)
            ->assertJsonPath('data.0.isDefault', true);
    }

    public function test_saved_addresses_require_authentication(): void
    {
        $this->getJson('/api/addresses')->assertUnauthorized();
    }
}
