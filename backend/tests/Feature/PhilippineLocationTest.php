<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;
use ZipArchive;

class PhilippineLocationTest extends TestCase
{
    use RefreshDatabase;

    public function test_current_psgc_csv_sync_populates_hierarchy_and_optional_postal_codes(): void
    {
        $psgcFile = tempnam(sys_get_temp_dir(), 'psgc-');
        $postalFile = tempnam(sys_get_temp_dir(), 'postal-');
        $rows = ['PSGC Code,Name,Geographic Level,City Class'];
        for ($region = 1; $region <= 18; $region++) {
            $code = sprintf('%02d00000000', $region);
            $rows[] = "{$code},Region {$region},Reg,";
        }
        $rows[] = '0308000000,Bulacan,Prov,';
        $rows[] = '0308600000,Sta. Maria,Mun,';
        $rows[] = '0308600001,Poblacion,Bgy,';
        $rows[] = '1374040000,Independent City,City,HUC';
        $rows[] = '1374040001,Central,Bgy,';
        file_put_contents($psgcFile, implode(PHP_EOL, $rows));
        file_put_contents($postalFile, implode(PHP_EOL, [
            'PSGC Code,ZIP Code',
            '0308600000,3022',
            '0308600001,3023',
        ]));

        try {
            $syncStatus = Artisan::call('psgc:sync', [
                'file' => $psgcFile,
                '--postal-codes' => $postalFile,
            ]);
            $this->assertSame(0, $syncStatus, Artisan::output());

            $this->getJson('/api/locations/regions')
                ->assertOk()
                ->assertJsonCount(18, 'data');
            $this->getJson('/api/locations/regions/1300000000/provinces')
                ->assertOk()
                ->assertExactJson(['data' => []]);
            $this->getJson('/api/locations/regions/1300000000/independent-cities')
                ->assertOk()
                ->assertJsonPath('data.0.code', '1374040000')
                ->assertJsonPath('data.0.classification', 'HUC');
            $this->getJson('/api/locations/provinces/0308000000/cities')
                ->assertOk()
                ->assertJsonPath('data.0.name', 'Sta. Maria');
            $this->getJson('/api/locations/cities/0308600000/postal-codes')
                ->assertOk()
                ->assertJsonCount(2, 'data')
                ->assertJsonPath('data.0.code', '3022')
                ->assertJsonPath('data.1.code', '3023');
            $this->getJson('/api/locations/cities/0308600000/postal-codes?barangay=0308600001')
                ->assertOk()
                ->assertExactJson(['data' => [['code' => '3023', 'name' => '3023']]]);

            $buyer = User::factory()->create();
            $this->actingAs($buyer, 'sanctum')
                ->postJson('/api/addresses', [
                    'label' => 'Home',
                    'fullName' => 'Buyer',
                    'email' => 'buyer@example.com',
                    'phone' => '09123456789',
                    'country' => 'Philippines',
                    'regionCode' => '0300000000',
                    'provinceCode' => '0308000000',
                    'cityMunicipalityCode' => '0308600000',
                    'barangayCode' => '0308600001',
                    'houseNumber' => '12',
                    'street' => 'Market Road',
                    'city' => 'Untrusted City Name',
                    'province' => 'Untrusted Province Name',
                    'postalCode' => '',
                    'latitude' => 14.8123,
                    'longitude' => 120.9567,
                    'locationAccuracy' => 'manual',
                    'locationConfirmed' => true,
                ])
                ->assertCreated()
                ->assertJsonPath('data.city', 'Sta. Maria')
                ->assertJsonPath('data.province', 'Bulacan')
                ->assertJsonPath('data.region', 'Region 3');

            $this->actingAs($buyer, 'sanctum')
                ->postJson('/api/addresses', [
                    'label' => 'NCR home',
                    'fullName' => 'Buyer',
                    'email' => 'buyer@example.com',
                    'phone' => '09123456789',
                    'country' => 'Philippines',
                    'regionCode' => '1300000000',
                    'provinceCode' => null,
                    'cityMunicipalityCode' => '1374040000',
                    'barangayCode' => '1374040001',
                    'city' => 'Independent City',
                    'houseNumber' => '12',
                    'latitude' => 14.8123,
                    'longitude' => 120.9567,
                    'locationAccuracy' => 'manual',
                    'locationConfirmed' => true,
                ])
                ->assertCreated()
                ->assertJsonPath('data.province', '')
                ->assertJsonPath('data.city', 'Independent City');

            $this->actingAs($buyer, 'sanctum')
                ->postJson('/api/addresses', [
                    'label' => 'Invalid',
                    'fullName' => 'Buyer',
                    'email' => 'buyer@example.com',
                    'phone' => '09123456789',
                    'country' => 'Philippines',
                    'regionCode' => '0300000000',
                    'provinceCode' => '0308000000',
                    'cityMunicipalityCode' => '1374040000',
                    'barangayCode' => '1374040001',
                    'city' => 'Untrusted City Name',
                    'houseNumber' => '12',
                    'latitude' => 14.8123,
                    'longitude' => 120.9567,
                    'locationAccuracy' => 'manual',
                    'locationConfirmed' => true,
                ])
                ->assertUnprocessable()
                ->assertJsonValidationErrors('cityMunicipalityCode');
        } finally {
            @unlink($psgcFile);
            @unlink($postalFile);
        }
    }

    public function test_incomplete_or_outdated_psgc_data_is_rejected_without_changing_locations(): void
    {
        $file = tempnam(sys_get_temp_dir(), 'psgc-invalid-');
        file_put_contents($file, "PSGC Code,Name,Geographic Level\n0100000000,Region 1,Reg\n");

        try {
            $this->assertSame(1, Artisan::call('psgc:sync', ['file' => $file]));
            $this->assertDatabaseCount('regions', 0);
        } finally {
            @unlink($file);
        }
    }

    public function test_bundled_q3_2026_snapshot_seeds_complete_hierarchy_and_special_geographies(): void
    {
        $status = Artisan::call('db:seed', [
            '--class' => 'Database\\Seeders\\PhilippineLocationsSeeder',
            '--force' => true,
        ]);
        $this->assertSame(0, $status, Artisan::output());

        $this->assertDatabaseCount('regions', 18);
        $this->assertDatabaseCount('provinces', 82);
        $this->assertDatabaseCount('special_geographic_areas', 1);
        $this->assertDatabaseCount('submunicipalities', 14);
        $this->assertDatabaseCount('barangays', 42010);
        $this->assertSame(149, DB::table('cities_municipalities')->where('type', 'city')->count());
        $this->assertSame(1493, DB::table('cities_municipalities')->where('type', 'municipality')->count());
        $this->assertSame(110, DB::table('cities_municipalities')->where('type', 'city')->whereNotNull('province_code')->count());
        $this->assertSame(39, DB::table('cities_municipalities')->where('type', 'city')->whereNull('province_code')->count());
        $this->assertSame(1484, DB::table('cities_municipalities')->where('type', 'municipality')->whereNotNull('province_code')->count());
        $this->assertSame(9, DB::table('cities_municipalities')->where('type', 'municipality')->whereNull('province_code')->count());
        $this->assertSame('City of Lucena', DB::table('cities_municipalities')->where('code', '0431200000')->value('name'));

        $this->getJson('/api/locations/regions')->assertOk()->assertJsonCount(18, 'data');
        $this->getJson('/api/locations/regions/1800000000/provinces')
            ->assertOk()
            ->assertJsonCount(3, 'data');
        $this->getJson('/api/locations/regions/1900000000/provinces')
            ->assertOk()
            ->assertJsonCount(5, 'data');
        $this->getJson('/api/locations/regions/1300000000/independent-cities')
            ->assertOk()
            ->assertJsonCount(17, 'data');
        $this->getJson('/api/locations/regions/1900000000/independent-cities')
            ->assertOk()
            ->assertJsonFragment([
                'name' => 'Kapalawan',
                'label' => 'Kapalawan (BARMM Special Geographic Area)',
                'classification' => 'special_geographic_area',
            ]);
        $this->getJson('/api/locations/cities/1380600000/submunicipalities')
            ->assertOk()
            ->assertJsonCount(14, 'data');

        $manilaBarangay = DB::table('barangays')
            ->where('submunicipality_code', '1380601000')
            ->value('code');
        $this->assertNotNull($manilaBarangay);
        $this->getJson('/api/locations/cities/1380600000/barangays?submunicipality=1380601000')
            ->assertOk()
            ->assertJsonFragment(['code' => $manilaBarangay]);

        $buyer = User::factory()->create();
        $address = $this->actingAs($buyer, 'sanctum')
            ->postJson('/api/addresses', [
                'label' => 'Home',
                'fullName' => 'Buyer',
                'email' => 'buyer@example.com',
                'phone' => '09123456789',
                'country' => 'Philippines',
                'regionCode' => '1300000000',
                'cityMunicipalityCode' => '1380600000',
                'submunicipalityCode' => '1380601000',
                'barangayCode' => $manilaBarangay,
                'city' => 'Untrusted city name',
                'houseNumber' => '12',
                'latitude' => 14.8123,
                'longitude' => 120.9567,
                'locationAccuracy' => 'manual',
                'locationConfirmed' => true,
                'street' => 'Roxas Street',
            ])
            ->assertCreated()
            ->assertJsonPath('data.city', 'City of Manila')
            ->assertJsonPath('data.submunicipality', 'Tondo I/II')
            ->json('data');

        $this->actingAs($buyer, 'sanctum')
            ->patchJson('/api/addresses/'.$address['id'], [
                'label' => 'Updated home',
                'fullName' => 'Buyer',
                'email' => 'buyer@example.com',
                'phone' => '09123456789',
                'country' => 'Philippines',
                'regionCode' => '1300000000',
                'cityMunicipalityCode' => '1380600000',
                'submunicipalityCode' => '1380601000',
                'barangayCode' => $manilaBarangay,
                'city' => 'Untrusted city name',
                'houseNumber' => '14',
                'street' => 'Roxas Street',
                'latitude' => 14.8123,
                'longitude' => 120.9567,
                'locationAccuracy' => 'manual',
                'locationConfirmed' => true,
            ])
            ->assertOk()
            ->assertJsonPath('data.label', 'Updated home')
            ->assertJsonPath('data.submunicipalityCode', '1380601000');
    }

    public function test_psgc_sync_can_read_the_official_workbook_format_directly(): void
    {
        $temporaryFile = tempnam(sys_get_temp_dir(), 'psgc-xlsx-');
        $file = $temporaryFile.'.xlsx';
        rename($temporaryFile, $file);
        $archive = new ZipArchive;
        $archive->open($file, ZipArchive::CREATE | ZipArchive::OVERWRITE);

        $rows = [['PSGC Code', 'Name', 'Geographic Level', 'City Class']];
        for ($region = 1; $region <= 18; $region++) {
            $rows[] = [sprintf('%02d00000000', $region), "Region {$region}", 'Reg', ''];
        }
        $rows[] = ['0308000000', 'Bulacan', 'Prov', ''];
        $rows[] = ['3.086E+8', 'Sta. Maria', 'Mun', ''];
        $rows[] = ['0308600001', 'Poblacion', 'Bgy', ''];
        $strings = [];
        $worksheetRows = [];
        foreach ($rows as $rowIndex => $row) {
            $cells = '';
            foreach ($row as $columnIndex => $value) {
                $stringIndex = count($strings);
                $strings[] = htmlspecialchars($value, ENT_XML1);
                $column = chr(ord('A') + $columnIndex);
                $cells .= "<c r=\"{$column}".($rowIndex + 1).'" t="s"><v>'.$stringIndex.'</v></c>';
            }
            $worksheetRows[] = '<row r="'.($rowIndex + 1).'">'.$cells.'</row>';
        }

        $sharedStrings = '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="'.count($strings).'" uniqueCount="'.count($strings).'">'
            .implode('', array_map(fn (string $value) => "<si><t>{$value}</t></si>", $strings))
            .'</sst>';
        $archive->addFromString('xl/sharedStrings.xml', $sharedStrings);
        $archive->addFromString(
            'xl/workbook.xml',
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="PSGC" sheetId="1" r:id="rId1"/></sheets></workbook>'
        );
        $archive->addFromString(
            'xl/_rels/workbook.xml.rels',
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'
        );
        $archive->addFromString(
            'xl/worksheets/sheet1.xml',
            '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'.implode('', $worksheetRows).'</sheetData></worksheet>'
        );
        $archive->close();

        try {
            $this->assertSame(0, Artisan::call('psgc:sync', ['file' => $file]), Artisan::output());
            $this->assertDatabaseHas('cities_municipalities', [
                'code' => '0308600000',
                'name' => 'Sta. Maria',
                'province_code' => '0308000000',
            ]);
        } finally {
            @unlink($file);
        }
    }
}
