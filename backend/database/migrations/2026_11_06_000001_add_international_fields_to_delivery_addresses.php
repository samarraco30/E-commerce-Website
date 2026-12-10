<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('delivery_addresses', function (Blueprint $table) {
            $table->string('province', 120)->default('')->after('city');
            $table->string('country', 120)->default('Philippines')->after('postal_code');
            $table->string('postal_code', 20)->change();
        });
    }

    public function down(): void
    {
        Schema::table('delivery_addresses', function (Blueprint $table) {
            $table->dropColumn(['province', 'country']);
            $table->string('postal_code', 12)->change();
        });
    }
};
