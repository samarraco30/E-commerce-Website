<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class RefundTransaction extends Model
{
    protected $fillable = [
        'order_id',
        'return_request_id',
        'cancellation_id',
        'payment_attempt_id',
        'payment_method',
        'amount',
        'status',
        'destination',
        'provider_reference',
        'idempotency_key',
        'failure_reason',
        'processed_by',
        'confirmed_at',
    ];

    protected function casts(): array
    {
        return [
            'amount' => 'decimal:2',
            'destination' => 'encrypted',
            'confirmed_at' => 'datetime',
        ];
    }

    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }

    public function returnRequest(): BelongsTo
    {
        return $this->belongsTo(ReturnRequest::class);
    }

    public function cancellation(): BelongsTo
    {
        return $this->belongsTo(OrderCancellation::class, 'cancellation_id');
    }

    public function paymentAttempt(): BelongsTo
    {
        return $this->belongsTo(PaymentAttempt::class);
    }

    public function actions(): HasMany
    {
        return $this->hasMany(AdminRefundAction::class);
    }
}
