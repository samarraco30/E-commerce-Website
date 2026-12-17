<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class SellerProductModerationLog extends Model
{
    protected $fillable = [
        'seller_product_id',
        'product_name',
        'sku',
        'seller_shop_name',
        'admin_id',
        'action',
        'reason_category',
        'note',
    ];

    public function product(): BelongsTo
    {
        return $this->belongsTo(SellerProduct::class, 'seller_product_id');
    }

    public function admin(): BelongsTo
    {
        return $this->belongsTo(User::class, 'admin_id');
    }
}
