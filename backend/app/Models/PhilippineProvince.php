<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class PhilippineProvince extends Model
{
    protected $table = 'provinces';

    protected $primaryKey = 'code';

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = ['code', 'region_code', 'name', 'is_active'];

    public function region(): BelongsTo
    {
        return $this->belongsTo(PhilippineRegion::class, 'region_code', 'code');
    }

    public function citiesMunicipalities(): HasMany
    {
        return $this->hasMany(PhilippineCityMunicipality::class, 'province_code', 'code');
    }
}
