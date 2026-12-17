<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class SellerProduct extends Model
{
    protected $fillable = [
        'seller_application_id',
        'name',
        'category',
        'description',
        'price',
        'unit',
        'stock',
        'critical_stock_level',
        'image_url',
        'image_path',
        'variations',
        'variation_combinations',
        'product_media',
        'video_path',
        'producer_media',
        'product_details',
        'subcategory',
        'sku',
        'is_active',
        'admin_suspended',
        'admin_moderation_reason',
    ];

    protected function casts(): array
    {
        return [
            'price' => 'float',
            'stock' => 'integer',
            'critical_stock_level' => 'integer',
            'is_active' => 'boolean',
            'admin_suspended' => 'boolean',
            'variations' => 'array',
            'variation_combinations' => 'array',
            'product_media' => 'array',
            'producer_media' => 'array',
            'product_details' => 'array',
        ];
    }

    public function sellerApplication(): BelongsTo
    {
        return $this->belongsTo(SellerApplication::class);
    }

    public function moderationLogs(): HasMany
    {
        return $this->hasMany(SellerProductModerationLog::class)->latest()->orderByDesc('id');
    }
}
