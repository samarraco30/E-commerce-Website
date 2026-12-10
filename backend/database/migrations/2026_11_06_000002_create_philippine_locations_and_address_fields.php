<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('regions', function (Blueprint $table) {
            $table->string('code', 10)->primary();
            $table->string('name', 180);
            $table->boolean('is_active')->default(true)->index();
            $table->timestamps();
        });

        Schema::create('provinces', function (Blueprint $table) {
            $table->string('code', 10)->primary();
            $table->string('region_code', 10);
            $table->string('name', 180);
            $table->boolean('is_active')->default(true)->index();
            $table->timestamps();
            $table->foreign('region_code')->references('code')->on('regions')->cascadeOnUpdate()->restrictOnDelete();
            $table->index(['region_code', 'name']);
        });

        Schema::create('special_geographic_areas', function (Blueprint $table) {
            $table->string('code', 10)->primary();
            $table->string('region_code', 10);
            $table->string('name', 180);
            $table->boolean('is_active')->default(true)->index();
            $table->timestamps();
            $table->foreign('region_code')->references('code')->on('regions')->cascadeOnUpdate()->restrictOnDelete();
            $table->index(['region_code', 'name']);
        });

        Schema::create('cities_municipalities', function (Blueprint $table) {
            $table->string('code', 10)->primary();
            $table->string('region_code', 10);
            $table->string('province_code', 10)->nullable();
            $table->string('special_geographic_area_code', 10)->nullable();
            $table->string('name', 180);
            $table->string('type', 24);
            $table->string('classification', 30)->nullable();
            $table->boolean('is_active')->default(true)->index();
            $table->timestamps();
            $table->foreign('region_code')->references('code')->on('regions')->cascadeOnUpdate()->restrictOnDelete();
            $table->foreign('province_code')->references('code')->on('provinces')->cascadeOnUpdate()->nullOnDelete();
            $table->foreign('special_geographic_area_code')->references('code')->on('special_geographic_areas')->cascadeOnUpdate()->nullOnDelete();
            $table->index(['region_code', 'province_code', 'name'], 'cities_region_province_name_index');
            $table->index(['region_code', 'special_geographic_area_code'], 'cities_special_geographic_area_index');
        });

        Schema::create('submunicipalities', function (Blueprint $table) {
            $table->string('code', 10)->primary();
            $table->string('city_municipality_code', 10);
            $table->string('name', 180);
            $table->boolean('is_active')->default(true)->index();
            $table->timestamps();
            $table->foreign('city_municipality_code')->references('code')->on('cities_municipalities')->cascadeOnUpdate()->restrictOnDelete();
            $table->index(['city_municipality_code', 'name']);
        });

        Schema::create('barangays', function (Blueprint $table) {
            $table->string('code', 10)->primary();
            $table->string('city_municipality_code', 10);
            $table->string('submunicipality_code', 10)->nullable();
            $table->string('name', 180);
            $table->boolean('is_active')->default(true)->index();
            $table->timestamps();
            $table->foreign('city_municipality_code')->references('code')->on('cities_municipalities')->cascadeOnUpdate()->restrictOnDelete();
            $table->foreign('submunicipality_code')->references('code')->on('submunicipalities')->cascadeOnUpdate()->nullOnDelete();
            $table->index(['city_municipality_code', 'submunicipality_code', 'name'], 'barangays_city_submunicipality_name_index');
        });

        Schema::create('postal_codes', function (Blueprint $table) {
            $table->id();
            $table->string('postal_code', 20);
            $table->string('city_municipality_code', 10);
            $table->string('barangay_code', 10)->nullable();
            $table->string('source', 180)->nullable();
            $table->boolean('is_active')->default(true)->index();
            $table->timestamps();
            $table->foreign('city_municipality_code')->references('code')->on('cities_municipalities')->cascadeOnUpdate()->restrictOnDelete();
            $table->foreign('barangay_code')->references('code')->on('barangays')->cascadeOnUpdate()->nullOnDelete();
            $table->index(['city_municipality_code', 'barangay_code', 'postal_code'], 'postal_codes_location_index');
        });

        Schema::table('delivery_addresses', function (Blueprint $table) {
            $table->string('region_code', 10)->nullable();
            $table->string('province_code', 10)->nullable();
            $table->string('city_municipality_code', 10)->nullable();
            $table->string('submunicipality_code', 10)->nullable();
            $table->string('barangay_code', 10)->nullable();
            $table->string('region_name', 180)->nullable();
            $table->string('house_number', 120)->nullable();
            $table->string('street', 180)->nullable();
            $table->string('building_subdivision', 180)->nullable();
            $table->string('submunicipality_name', 180)->nullable();
            $table->foreign('region_code')->references('code')->on('regions')->cascadeOnUpdate()->nullOnDelete();
            $table->foreign('province_code')->references('code')->on('provinces')->cascadeOnUpdate()->nullOnDelete();
            $table->foreign('city_municipality_code')->references('code')->on('cities_municipalities')->cascadeOnUpdate()->nullOnDelete();
            $table->foreign('submunicipality_code')->references('code')->on('submunicipalities')->cascadeOnUpdate()->nullOnDelete();
            $table->foreign('barangay_code')->references('code')->on('barangays')->cascadeOnUpdate()->nullOnDelete();
            $table->index(['user_id', 'region_code', 'province_code', 'city_municipality_code'], 'delivery_address_location_index');
        });
    }

    public function down(): void
    {
        Schema::table('delivery_addresses', function (Blueprint $table) {
            $table->dropForeign(['region_code']);
            $table->dropForeign(['province_code']);
            $table->dropForeign(['city_municipality_code']);
            $table->dropForeign(['submunicipality_code']);
            $table->dropForeign(['barangay_code']);
            $table->dropIndex('delivery_address_location_index');
            $table->dropColumn([
                'region_code',
                'province_code',
                'city_municipality_code',
                'submunicipality_code',
                'barangay_code',
                'region_name',
                'house_number',
                'street',
                'building_subdivision',
                'submunicipality_name',
            ]);
        });

        Schema::dropIfExists('postal_codes');
        Schema::dropIfExists('barangays');
        Schema::dropIfExists('submunicipalities');
        Schema::dropIfExists('cities_municipalities');
        Schema::dropIfExists('special_geographic_areas');
        Schema::dropIfExists('provinces');
        Schema::dropIfExists('regions');
    }
};
