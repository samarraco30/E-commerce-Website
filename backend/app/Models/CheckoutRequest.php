<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class CheckoutRequest extends Model
{
    protected $fillable = [
        'buyer_id',
        'idempotency_key',
        'status',
        'response_data',
        'response_status',
    ];

    protected function casts(): array
    {
        return [
            'response_data' => 'array',
        ];
    }

    public function buyer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'buyer_id')->withTrashed();
    }

    public function orders(): HasMany
    {
        return $this->hasMany(Order::class);
    }
}
