<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('payment_attempts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('buyer_id')->constrained('users')->cascadeOnDelete();
            $table->string('reference_number', 40)->unique();
            $table->string('provider_payment_request_id', 80)->nullable()->unique();
            $table->text('checkout_url')->nullable();
            $table->decimal('amount', 10, 2);
            $table->string('currency', 3)->default('PHP');
            $table->string('status', 20)->default('pending')->index();
            $table->timestamp('paid_at')->nullable();
            $table->timestamps();
            $table->index(['buyer_id', 'created_at']);
        });

        Schema::table('orders', function (Blueprint $table) {
            $table->foreignId('payment_attempt_id')
                ->nullable()
                ->after('buyer_id')
                ->constrained('payment_attempts')
                ->nullOnDelete();
            $table->string('payment_status', 20)->default('unpaid')->after('payment_method')->index();
        });
    }

    public function down(): void
    {
        Schema::table('orders', function (Blueprint $table) {
            $table->dropForeign(['payment_attempt_id']);
            $table->dropColumn(['payment_attempt_id', 'payment_status']);
        });

        Schema::dropIfExists('payment_attempts');
    }
};
