<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class OrderCancellation extends Model
{
    protected $fillable = [
        'order_id',
        'buyer_id',
        'reason',
        'description',
        'status',
        'seller_response',
        'admin_note',
        'reviewed_by',
        'reviewed_at',
    ];

    protected function casts(): array
    {
        return ['reviewed_at' => 'datetime'];
    }

    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }

    public function buyer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'buyer_id')->withTrashed();
    }

    public function refundTransactions(): HasMany
    {
        return $this->hasMany(RefundTransaction::class, 'cancellation_id');
    }
}
