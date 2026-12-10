<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PhilippineBarangay extends Model
{
    protected $table = 'barangays';

    protected $primaryKey = 'code';

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = ['code', 'city_municipality_code', 'submunicipality_code', 'name', 'is_active'];

    public function cityMunicipality(): BelongsTo
    {
        return $this->belongsTo(PhilippineCityMunicipality::class, 'city_municipality_code', 'code');
    }

    public function submunicipality(): BelongsTo
    {
        return $this->belongsTo(PhilippineSubmunicipality::class, 'submunicipality_code', 'code');
    }
}
