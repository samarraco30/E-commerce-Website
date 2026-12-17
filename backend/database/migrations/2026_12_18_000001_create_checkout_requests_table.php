<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('checkout_requests', function (Blueprint $table) {
            $table->id();
            $table->foreignId('buyer_id')->constrained('users')->cascadeOnDelete();
            $table->string('idempotency_key', 100);
            $table->string('status', 20)->default('processing');
            $table->json('response_data')->nullable();
            $table->unsignedSmallInteger('response_status')->default(201);
            $table->timestamps();
            $table->unique(['buyer_id', 'idempotency_key']);
        });

        Schema::table('orders', function (Blueprint $table) {
            $table->foreignId('checkout_request_id')
                ->nullable()
                ->constrained('checkout_requests')
                ->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('orders', function (Blueprint $table) {
            $table->dropForeign(['checkout_request_id']);
            $table->dropColumn('checkout_request_id');
        });

        Schema::dropIfExists('checkout_requests');
    }
};
