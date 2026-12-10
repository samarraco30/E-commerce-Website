<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('order_cancellations', function (Blueprint $table) {
            $table->id();
            $table->foreignId('order_id')->constrained()->cascadeOnDelete();
            $table->foreignId('buyer_id')->constrained('users')->cascadeOnDelete();
            $table->string('reason', 120);
            $table->text('description')->nullable();
            $table->string('status', 30)->default('pending')->index();
            $table->text('seller_response')->nullable();
            $table->text('admin_note')->nullable();
            $table->foreignId('reviewed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('reviewed_at')->nullable();
            $table->timestamps();
            $table->index(['order_id', 'status']);
        });

        Schema::table('return_requests', function (Blueprint $table) {
            $table->string('refund_type', 20)->default('full')->after('description');
            $table->decimal('requested_amount', 10, 2)->nullable()->after('refund_type');
            $table->string('resolution_type', 30)->default('return_and_refund')->after('requested_amount');
            $table->text('refund_destination')->nullable();
            $table->string('refund_status', 30)->default('not_applicable')->after('status')->index();
            $table->text('seller_response')->nullable();
            $table->foreignId('seller_responded_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('seller_responded_at')->nullable();
        });

        Schema::create('return_evidence', function (Blueprint $table) {
            $table->id();
            $table->foreignId('return_request_id')->constrained()->cascadeOnDelete();
            $table->foreignId('uploaded_by')->constrained('users')->cascadeOnDelete();
            $table->string('file_path');
            $table->string('mime_type', 120);
            $table->unsignedBigInteger('file_size');
            $table->timestamps();
        });

        Schema::create('refund_transactions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('order_id')->constrained()->cascadeOnDelete();
            $table->foreignId('return_request_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('cancellation_id')->nullable()->constrained('order_cancellations')->nullOnDelete();
            $table->foreignId('payment_attempt_id')->nullable()->constrained()->nullOnDelete();
            $table->string('payment_method', 30);
            $table->decimal('amount', 10, 2);
            $table->string('status', 30)->default('approved')->index();
            $table->text('destination')->nullable();
            $table->string('provider_reference', 120)->nullable()->unique();
            $table->string('idempotency_key', 100)->unique();
            $table->text('failure_reason')->nullable();
            $table->foreignId('processed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('confirmed_at')->nullable();
            $table->timestamps();
            $table->index(['order_id', 'status']);
        });

        Schema::create('seller_responses', function (Blueprint $table) {
            $table->id();
            $table->foreignId('order_id')->constrained()->cascadeOnDelete();
            $table->foreignId('seller_application_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('request_type', 20);
            $table->unsignedBigInteger('request_id');
            $table->string('decision', 20);
            $table->text('explanation');
            $table->timestamps();
            $table->index(['request_type', 'request_id']);
        });

        Schema::create('admin_refund_actions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('refund_transaction_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('admin_id')->constrained('users')->cascadeOnDelete();
            $table->string('action', 30);
            $table->text('note');
            $table->string('reference_number', 120)->nullable();
            $table->timestamps();
        });

        Schema::create('order_status_history', function (Blueprint $table) {
            $table->id();
            $table->foreignId('order_id')->constrained()->cascadeOnDelete();
            $table->string('from_status', 40)->nullable();
            $table->string('to_status', 40);
            $table->foreignId('changed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->string('actor_type', 20);
            $table->text('note')->nullable();
            $table->timestamps();
            $table->index(['order_id', 'created_at']);
        });

        DB::table('orders')
            ->where('payment_method', 'Cash on delivery')
            ->where('status', 'Delivered')
            ->update(['payment_status' => 'paid']);
    }

    public function down(): void
    {
        Schema::dropIfExists('order_status_history');
        Schema::dropIfExists('admin_refund_actions');
        Schema::dropIfExists('seller_responses');
        Schema::dropIfExists('refund_transactions');
        Schema::dropIfExists('return_evidence');

        Schema::table('return_requests', function (Blueprint $table) {
            $table->dropForeign(['seller_responded_by']);
            $table->dropColumn([
                'refund_type',
                'requested_amount',
                'resolution_type',
                'refund_destination',
                'refund_status',
                'seller_response',
                'seller_responded_by',
                'seller_responded_at',
            ]);
        });

        Schema::dropIfExists('order_cancellations');
    }
};
