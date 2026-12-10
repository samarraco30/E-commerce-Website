<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class PhilippineCityMunicipality extends Model
{
    protected $table = 'cities_municipalities';

    protected $primaryKey = 'code';

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'code',
        'region_code',
        'province_code',
        'special_geographic_area_code',
        'name',
        'type',
        'classification',
        'is_active',
    ];

    public function region(): BelongsTo
    {
        return $this->belongsTo(PhilippineRegion::class, 'region_code', 'code');
    }

    public function province(): BelongsTo
    {
        return $this->belongsTo(PhilippineProvince::class, 'province_code', 'code');
    }

    public function specialGeographicArea(): BelongsTo
    {
        return $this->belongsTo(PhilippineSpecialGeographicArea::class, 'special_geographic_area_code', 'code');
    }

    public function submunicipalities(): HasMany
    {
        return $this->hasMany(PhilippineSubmunicipality::class, 'city_municipality_code', 'code');
    }

    public function barangays(): HasMany
    {
        return $this->hasMany(PhilippineBarangay::class, 'city_municipality_code', 'code');
    }
}
