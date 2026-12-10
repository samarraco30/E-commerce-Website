<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Artisan;
use RuntimeException;

class PhilippineLocationsSeeder extends Seeder
{
    public function run(): void
    {
        $status = Artisan::call('psgc:sync');
        if ($status !== 0) {
            throw new RuntimeException(Artisan::output() ?: 'Unable to import the bundled Philippine PSGC dataset.');
        }

        $this->command?->info(trim(Artisan::output()));
    }
}
