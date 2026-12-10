<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class DeliveryAddress extends Model
{
    protected $fillable = [
        'label',
        'full_name',
        'email',
        'phone',
        'address',
        'barangay',
        'city',
        'province',
        'postal_code',
        'country',
        'region_code',
        'province_code',
        'city_municipality_code',
        'submunicipality_code',
        'barangay_code',
        'region_name',
        'house_number',
        'street',
        'building_subdivision',
        'submunicipality_name',
        'delivery_notes',
        'latitude',
        'longitude',
        'location_accuracy',
        'is_default',
    ];

    protected function casts(): array
    {
        return [
            'is_default' => 'boolean',
            'latitude' => 'float',
            'longitude' => 'float',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
