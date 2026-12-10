<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class PhilippinePostalCode extends Model
{
    protected $table = 'postal_codes';

    protected $fillable = ['postal_code', 'city_municipality_code', 'barangay_code', 'source', 'is_active'];
}
