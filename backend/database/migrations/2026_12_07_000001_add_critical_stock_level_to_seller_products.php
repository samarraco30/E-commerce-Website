<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('seller_products', function (Blueprint $table) {
            $table->unsignedInteger('critical_stock_level')->default(5);
        });
    }

    public function down(): void
    {
        Schema::table('seller_products', function (Blueprint $table) {
            $table->dropColumn('critical_stock_level');
        });
    }
};
