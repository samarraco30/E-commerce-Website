<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Order extends Model
{
    protected $fillable = [
        'order_number',
        'buyer_id',
        'payment_attempt_id',
        'seller_application_id',
        'customer',
        'items',
        'subtotal',
        'shipping_fee',
        'payment_method',
        'payment_status',
        'status',
        'tracking_history',
        'tracking_number',
        'discount_code',
        'discount_name',
        'discount_amount',
    ];

    protected function casts(): array
    {
        return [
            'customer' => 'encrypted:array',
            'items' => 'array',
            'subtotal' => 'float',
            'shipping_fee' => 'float',
            'discount_amount' => 'float',
            'tracking_history' => 'array',
        ];
    }

    public function buyer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'buyer_id')->withTrashed();
    }

    public function paymentAttempt(): BelongsTo
    {
        return $this->belongsTo(PaymentAttempt::class);
    }

    public function sellerApplication(): BelongsTo
    {
        return $this->belongsTo(SellerApplication::class);
    }

    public function returnRequest(): HasOne
    {
        return $this->hasOne(ReturnRequest::class);
    }

    public function cancellationRequests(): HasMany
    {
        return $this->hasMany(OrderCancellation::class);
    }

    public function refundTransactions(): HasMany
    {
        return $this->hasMany(RefundTransaction::class);
    }
}
