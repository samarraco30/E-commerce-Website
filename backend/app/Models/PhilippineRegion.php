<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class PhilippineRegion extends Model
{
    protected $table = 'regions';

    protected $primaryKey = 'code';

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = ['code', 'name', 'is_active'];

    public function provinces(): HasMany
    {
        return $this->hasMany(PhilippineProvince::class, 'region_code', 'code');
    }

    public function citiesMunicipalities(): HasMany
    {
        return $this->hasMany(PhilippineCityMunicipality::class, 'region_code', 'code');
    }
}
