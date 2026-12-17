<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('seller_product_moderation_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('seller_product_id')->nullable()->constrained()->nullOnDelete();
            $table->string('product_name');
            $table->string('sku')->nullable();
            $table->string('seller_shop_name');
            $table->foreignId('admin_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('action', 20);
            $table->string('reason_category')->nullable();
            $table->string('note', 400)->nullable();
            $table->timestamps();
            $table->index(['seller_product_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('seller_product_moderation_logs');
    }
};
