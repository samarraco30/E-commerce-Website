<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class PhilippineSubmunicipality extends Model
{
    protected $table = 'submunicipalities';

    protected $primaryKey = 'code';

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = ['code', 'city_municipality_code', 'name', 'is_active'];

    public function cityMunicipality(): BelongsTo
    {
        return $this->belongsTo(PhilippineCityMunicipality::class, 'city_municipality_code', 'code');
    }

    public function barangays(): HasMany
    {
        return $this->hasMany(PhilippineBarangay::class, 'submunicipality_code', 'code');
    }
}
