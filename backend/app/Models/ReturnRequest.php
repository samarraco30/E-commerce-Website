<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ReturnRequest extends Model
{
    protected $fillable = [
        'order_id',
        'buyer_id',
        'reason',
        'description',
        'refund_type',
        'requested_amount',
        'resolution_type',
        'status',
        'refund_status',
        'refund_destination',
        'admin_note',
        'reviewed_by',
        'reviewed_at',
        'seller_response',
        'seller_responded_by',
        'seller_responded_at',
    ];

    protected function casts(): array
    {
        return [
            'reviewed_at' => 'datetime',
            'seller_responded_at' => 'datetime',
            'requested_amount' => 'decimal:2',
            'refund_destination' => 'encrypted',
        ];
    }

    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }

    public function buyer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'buyer_id')->withTrashed();
    }

    public function reviewer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'reviewed_by');
    }

    public function sellerResponder(): BelongsTo
    {
        return $this->belongsTo(User::class, 'seller_responded_by');
    }

    public function evidence(): \Illuminate\Database\Eloquent\Relations\HasMany
    {
        return $this->hasMany(ReturnEvidence::class);
    }

    public function refundTransactions(): \Illuminate\Database\Eloquent\Relations\HasMany
    {
        return $this->hasMany(RefundTransaction::class);
    }
}
