<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use RuntimeException;
use SimpleXMLElement;
use ZipArchive;

class SyncPhilippineLocations extends Command
{
    protected $signature = 'psgc:sync
        {file? : PSA PSGC workbook (.xlsx) or its CSV export; defaults to the bundled Q3 2026 dataset}
        {--postal-codes= : Optional CSV with PSGC Code and ZIP Code columns}';

    protected $description = 'Import the current PSA PSGC geographic hierarchy and optional verified postal codes';

    public function handle(): int
    {
        $file = $this->argument('file') ?? database_path('data/psgc/2026-3q/psgc.csv');
        if (! is_file($file) || ! is_readable($file)) {
            $this->error("PSGC data file is not readable: {$file}");

            return self::FAILURE;
        }

        try {
            $rows = $this->readTable($file);
            $locations = $this->buildLocations($rows);
            $postalCodes = $this->option('postal-codes')
                ? $this->buildPostalCodes($this->option('postal-codes'), $locations)
                : [];
        } catch (RuntimeException $exception) {
            $this->error($exception->getMessage());

            return self::FAILURE;
        }

        DB::transaction(function () use ($locations, $postalCodes) {
            foreach (['regions', 'provinces', 'special_geographic_areas', 'cities_municipalities', 'submunicipalities', 'barangays'] as $table) {
                DB::table($table)->update(['is_active' => false, 'updated_at' => now()]);
            }

            $this->upsertChunks('regions', $locations['regions'], ['name', 'is_active', 'updated_at']);
            $this->upsertChunks('provinces', $locations['provinces'], ['region_code', 'name', 'is_active', 'updated_at']);
            $this->upsertChunks('special_geographic_areas', $locations['special_geographic_areas'], [
                'region_code', 'name', 'is_active', 'updated_at',
            ]);
            $this->upsertChunks('cities_municipalities', $locations['cities'], [
                'region_code', 'province_code', 'special_geographic_area_code', 'name', 'type', 'classification', 'is_active', 'updated_at',
            ]);
            $this->upsertChunks('submunicipalities', $locations['submunicipalities'], [
                'city_municipality_code', 'name', 'is_active', 'updated_at',
            ]);
            $this->upsertChunks('barangays', $locations['barangays'], [
                'city_municipality_code', 'submunicipality_code', 'name', 'is_active', 'updated_at',
            ]);

            if ($this->option('postal-codes')) {
                DB::table('postal_codes')->delete();
                foreach (array_chunk($postalCodes, 1000) as $chunk) {
                    DB::table('postal_codes')->insert($chunk);
                }
            }
        });

        Cache::forever('psgc:cache-version', (string) Str::uuid());
        $this->info(sprintf(
            'PSGC sync complete: %d regions, %d provinces, %d cities, %d municipalities, %d barangays, %d special geographic areas, %d submunicipalities, %d postal-code records.',
            count($locations['regions']),
            count($locations['provinces']),
            count(array_filter($locations['cities'], fn (array $city) => $city['type'] === 'city')),
            count(array_filter($locations['cities'], fn (array $city) => $city['type'] === 'municipality')),
            count($locations['barangays']),
            count($locations['special_geographic_areas']),
            count($locations['submunicipalities']),
            count($postalCodes),
        ));

        return self::SUCCESS;
    }

    private function readTable(string $file): array
    {
        return strtolower(pathinfo($file, PATHINFO_EXTENSION)) === 'xlsx'
            ? $this->readWorkbook($file)
            : $this->readCsv($file);
    }

    private function readCsv(string $file, bool $postalCodes = false): array
    {
        $handle = fopen($file, 'rb');
        if ($handle === false) {
            throw new RuntimeException("Unable to open PSGC CSV file: {$file}");
        }

        try {
            $rawRows = [];
            while (($values = fgetcsv($handle, null, ',', '"', '\\')) !== false) {
                if (count(array_filter($values, fn ($value) => trim((string) $value) !== '')) > 0) {
                    $rawRows[] = $values;
                }
            }
            if (! $rawRows) {
                throw new RuntimeException('The PSGC CSV file is empty.');
            }
            $headerIndex = $this->findHeaderIndex($rawRows, $postalCodes);
            if ($headerIndex === null) {
                throw new RuntimeException($postalCodes
                    ? 'The postal-code CSV must include PSGC Code and ZIP Code columns.'
                    : 'The PSGC CSV must include PSGC Code, Name, and Geographic Level columns.');
            }
            $headers = array_splice($rawRows, $headerIndex, 1)[0];

            return array_map(fn (array $values) => $this->associateRow($headers, $values), $rawRows);
        } finally {
            fclose($handle);
        }
    }

    private function readWorkbook(string $file): array
    {
        $archive = new ZipArchive;
        if ($archive->open($file) !== true) {
            throw new RuntimeException('Unable to open the PSGC Excel workbook.');
        }

        try {
            $sharedStrings = [];
            $sharedXml = $archive->getFromName('xl/sharedStrings.xml');
            if ($sharedXml !== false) {
                $shared = new SimpleXMLElement($sharedXml);
                foreach ($shared->xpath('//*[local-name()="si"]') ?: [] as $item) {
                    $sharedStrings[] = implode('', array_map(
                        fn (SimpleXMLElement $text) => (string) $text,
                        $item->xpath('.//*[local-name()="t"]') ?: []
                    ));
                }
            }

            $workbookXml = $archive->getFromName('xl/workbook.xml');
            $relationshipXml = $archive->getFromName('xl/_rels/workbook.xml.rels');
            if ($workbookXml === false || $relationshipXml === false) {
                throw new RuntimeException('The Excel file does not contain a readable workbook sheet.');
            }
            $workbook = new SimpleXMLElement($workbookXml);
            $relationships = new SimpleXMLElement($relationshipXml);
            $sheet = $workbook->xpath('//*[local-name()="sheet"]')[0] ?? null;
            if (! $sheet) {
                throw new RuntimeException('The PSGC workbook does not contain a worksheet.');
            }
            $relationshipId = (string) ($sheet->attributes('http://schemas.openxmlformats.org/officeDocument/2006/relationships')['id'] ?? '');
            $relationship = collect($relationships->xpath('//*[local-name()="Relationship"]') ?: [])
                ->first(fn (SimpleXMLElement $item) => (string) $item['Id'] === $relationshipId);
            if (! $relationship) {
                throw new RuntimeException('Unable to find the PSGC worksheet inside the workbook.');
            }
            $target = ltrim((string) $relationship['Target'], '/');
            $sheetPath = str_starts_with($target, 'xl/') ? $target : 'xl/'.$target;
            $sheetXml = $archive->getFromName($sheetPath);
            if ($sheetXml === false) {
                throw new RuntimeException('Unable to read the PSGC worksheet.');
            }

            $worksheet = new SimpleXMLElement($sheetXml);
            $rawRows = [];
            foreach ($worksheet->xpath('//*[local-name()="sheetData"]/*[local-name()="row"]') ?: [] as $row) {
                $values = [];
                foreach ($row->xpath('./*[local-name()="c"]') ?: [] as $cell) {
                    $reference = (string) $cell['r'];
                    preg_match('/^[A-Z]+/', $reference, $match);
                    $column = $this->columnIndex($match[0] ?? 'A');
                    $type = (string) $cell['t'];
                    if ($type === 'inlineStr') {
                        $value = implode('', array_map(
                            fn (SimpleXMLElement $text) => (string) $text,
                            $cell->xpath('.//*[local-name()="t"]') ?: []
                        ));
                    } else {
                        $value = (string) ($cell->xpath('./*[local-name()="v"]')[0] ?? '');
                        if ($type === 's') {
                            $value = $sharedStrings[(int) $value] ?? '';
                        }
                    }
                    $values[$column] = $value;
                }
                if ($values) {
                    $maxColumn = max(array_keys($values));
                    $values = array_replace(array_fill(0, $maxColumn + 1, ''), $values);
                    ksort($values);
                    $rawRows[] = array_values($values);
                }
            }
            if (! $rawRows) {
                throw new RuntimeException('The PSGC worksheet is empty.');
            }

            $headerIndex = $this->findHeaderIndex($rawRows);
            if ($headerIndex === null) {
                throw new RuntimeException('The PSGC workbook must include PSGC Code, Name, and Geographic Level columns.');
            }
            $headers = array_splice($rawRows, $headerIndex, 1)[0];

            return array_map(fn (array $values) => $this->associateRow($headers, $values), $rawRows);
        } catch (\Throwable $exception) {
            if ($exception instanceof RuntimeException) {
                throw $exception;
            }
            throw new RuntimeException('Unable to parse the PSA PSGC workbook: '.$exception->getMessage(), previous: $exception);
        } finally {
            $archive->close();
        }
    }

    private function columnIndex(string $letters): int
    {
        $index = 0;
        foreach (str_split($letters) as $letter) {
            $index = $index * 26 + ord($letter) - ord('A') + 1;
        }

        return $index - 1;
    }

    private function associateRow(array $headers, array $values): array
    {
        $row = [];
        foreach ($headers as $index => $header) {
            $key = $this->normalizeHeader((string) $header);
            if ($key !== '') {
                $row[$key] = trim((string) ($values[$index] ?? ''));
            }
        }

        return $row;
    }

    private function findHeaderIndex(array $rows, bool $postalCodes = false): ?int
    {
        foreach (array_slice($rows, 0, 20, true) as $index => $row) {
            $headers = array_map(fn ($value) => $this->normalizeHeader((string) $value), $row);
            $hasCode = count(array_intersect($headers, ['psgccode', '10digitpsgc', '10digitpsgccode', 'psgccode10digit'])) > 0;
            $hasPostalCode = count(array_intersect($headers, ['zipcode', 'postalcode', 'postcode'])) > 0;
            $hasName = in_array('name', $headers, true) || in_array('geographicname', $headers, true);
            $hasLevel = in_array('geographiclevel', $headers, true)
                || in_array('geolevel', $headers, true)
                || in_array('level', $headers, true);
            if ($hasCode && ($postalCodes ? $hasPostalCode : $hasName && $hasLevel)) {
                return $index;
            }
        }

        return null;
    }

    private function normalizeHeader(string $header): string
    {
        return Str::of($header)
            ->replaceMatches('/^\xEF\xBB\xBF/', '')
            ->lower()
            ->replaceMatches('/[^a-z0-9]/', '')
            ->toString();
    }

    private function buildLocations(array $rows): array
    {
        $regions = $provinces = $specialGeographicAreas = $cities = $submunicipalities = $barangays = [];
        $provinceCodes = [];
        foreach ($rows as $row) {
            $code = $this->getValue($row, ['psgccode', '10digitpsgc', '10digitpsgccode', 'psgccode10digit', 'psgc']);
            $name = $this->getValue($row, ['name', 'geographicname']);
            $level = $this->normalizeLevel($this->getValue($row, ['geographiclevel', 'geolevel', 'level']));
            if ($code && strcasecmp($name, 'Special Geographic Area') === 0 && ! $level) {
                $code = $this->normalizeCode($code);
                $regionCode = substr($code, 0, 2).'00000000';
                $this->addLocation($specialGeographicAreas, $code, [
                    'code' => $code,
                    'region_code' => $regionCode,
                    'name' => $name,
                ] + ['created_at' => now(), 'updated_at' => now(), 'is_active' => true], 'special geographic area');

                continue;
            }
            if (! $code || ! $name || ! $level) {
                continue;
            }
            $code = $this->normalizeCode($code);
            $timestamps = ['created_at' => now(), 'updated_at' => now(), 'is_active' => true];

            if ($level === 'region') {
                $regionCode = substr($code, 0, 2).'00000000';
                $this->addLocation($regions, $regionCode, ['code' => $regionCode, 'name' => $name] + $timestamps, 'region');
            } elseif ($level === 'province') {
                $provinceCode = $code;
                $regionCode = substr($code, 0, 2).'00000000';
                $provinceCodes[$provinceCode] = true;
                $this->addLocation($provinces, $provinceCode, [
                    'code' => $provinceCode,
                    'region_code' => $regionCode,
                    'name' => $name,
                ] + $timestamps, 'province');
            } elseif (in_array($level, ['city', 'municipality'], true)) {
                $cityCode = $code;
                $regionCode = substr($code, 0, 2).'00000000';
                $classification = $this->getValue($row, ['cityclass', 'cityclassification', 'classification']);
                $specialAreaCode = isset($specialGeographicAreas[substr($code, 0, 6).'0000'])
                    ? substr($code, 0, 6).'0000'
                    : null;
                $this->addLocation($cities, $cityCode, [
                    'code' => $cityCode,
                    'region_code' => $regionCode,
                    'province_code' => null,
                    'special_geographic_area_code' => $specialAreaCode,
                    'name' => $name,
                    'type' => $level,
                    'classification' => $specialAreaCode ? 'special_geographic_area' : ($classification ?: null),
                ] + $timestamps, 'city or municipality');
            } elseif ($level === 'submunicipality') {
                $submunicipalityCode = $code;
                $this->addLocation($submunicipalities, $submunicipalityCode, [
                    'code' => $submunicipalityCode,
                    'city_municipality_code' => substr($code, 0, 5).'00000',
                    'name' => $name,
                ] + $timestamps, 'submunicipality');
            } elseif ($level === 'barangay') {
                $parentCode = substr($code, 0, 9).'0';
                $submunicipalityCode = isset($submunicipalities[$parentCode]) ? $parentCode : null;
                $this->addLocation($barangays, $code, [
                    'code' => $code,
                    'city_municipality_code' => $submunicipalities[$parentCode]['city_municipality_code'] ?? $parentCode,
                    'submunicipality_code' => $submunicipalityCode,
                    'name' => $name,
                ] + $timestamps, 'barangay');
            }
        }

        foreach ($cities as $code => &$city) {
            $specialAreaCode = substr($code, 0, 6).'0000';
            $classification = Str::upper((string) $city['classification']);
            $independent = str_contains($classification, 'HUC')
                || str_contains($classification, 'ICC')
                || $classification === 'INDEPENDENT';
            if (isset($specialGeographicAreas[$specialAreaCode])) {
                $city['special_geographic_area_code'] = $specialAreaCode;
                $city['classification'] = 'special_geographic_area';
            }
            if ($city['special_geographic_area_code']) {
                $city['province_code'] = null;
            } elseif ($independent) {
                $city['province_code'] = null;
            } else {
                $matchingProvinceCode = null;
                $longestPrefixLength = 2;
                foreach (array_keys($provinceCodes) as $provinceCode) {
                    $provincePrefix = rtrim($provinceCode, '0');
                    $prefixLength = strlen($provincePrefix);
                    if ($prefixLength > $longestPrefixLength && str_starts_with($code, $provincePrefix)) {
                        $matchingProvinceCode = $provinceCode;
                        $longestPrefixLength = $prefixLength;
                    }
                }
                $city['province_code'] = $matchingProvinceCode;
            }
        }
        unset($city);

        foreach ($barangays as &$barangay) {
            $parentCode = substr($barangay['code'], 0, 7).'000';
            $cityCode = isset($cities[$parentCode])
                ? $parentCode
                : substr($barangay['code'], 0, 6).'0000';
            $submunicipalityCode = isset($submunicipalities[$parentCode]) ? $parentCode : null;
            $barangay['city_municipality_code'] = $submunicipalities[$parentCode]['city_municipality_code'] ?? $cityCode;
            $barangay['submunicipality_code'] = $submunicipalityCode;
        }
        unset($barangay);

        if (count($regions) !== 18 || ! $provinces || ! $cities || ! $barangays) {
            throw new RuntimeException(sprintf(
                'The file must contain all 18 PSGC regions and non-empty province, city/municipality, and barangay records; found %d, %d, %d, and %d.',
                count($regions),
                count($provinces),
                count($cities),
                count($barangays),
            ));
        }

        $cityCodes = array_fill_keys(array_keys($cities), true);
        $regionCodes = array_fill_keys(array_keys($regions), true);
        $specialGeographicAreaCodes = array_fill_keys(array_keys($specialGeographicAreas), true);
        foreach ($provinces as $province) {
            if (! isset($regionCodes[$province['region_code']])) {
                throw new RuntimeException("Province {$province['code']} has no matching region record.");
            }
        }
        foreach ($specialGeographicAreas as $specialGeographicArea) {
            if (! isset($regionCodes[$specialGeographicArea['region_code']])) {
                throw new RuntimeException("Special geographic area {$specialGeographicArea['code']} has no matching region record.");
            }
        }
        foreach ($cities as $city) {
            if (! isset($regionCodes[$city['region_code']])
                || ($city['province_code'] && ! isset($provinceCodes[$city['province_code']]))
                || ($city['special_geographic_area_code'] && ! isset($specialGeographicAreaCodes[$city['special_geographic_area_code']]))) {
                throw new RuntimeException("City or municipality {$city['code']} has an invalid parent location.");
            }
        }
        foreach ($submunicipalities as $submunicipality) {
            if (! isset($cityCodes[$submunicipality['city_municipality_code']])) {
                throw new RuntimeException("Submunicipality {$submunicipality['code']} has no matching city record.");
            }
        }
        $barangayCityCodes = [];
        foreach ($barangays as $barangay) {
            if (! isset($cityCodes[$barangay['city_municipality_code']])) {
                throw new RuntimeException("Barangay {$barangay['code']} has no matching city or municipality record.");
            }
            if ($barangay['submunicipality_code'] && ! isset($submunicipalities[$barangay['submunicipality_code']])) {
                throw new RuntimeException("Barangay {$barangay['code']} has no matching submunicipality record.");
            }
            $barangayCityCodes[$barangay['code']] = $barangay['city_municipality_code'];
        }

        return [
            'regions' => array_values($regions),
            'provinces' => array_values($provinces),
            'special_geographic_areas' => array_values($specialGeographicAreas),
            'cities' => array_values($cities),
            'submunicipalities' => array_values($submunicipalities),
            'barangays' => array_values($barangays),
            'region_codes' => array_fill_keys(array_column($regions, 'code'), true),
            'province_codes' => $provinceCodes,
            'city_codes' => $cityCodes,
            'barangay_codes' => array_fill_keys(array_keys($barangays), true),
            'barangay_city_codes' => $barangayCityCodes,
        ];
    }

    private function buildPostalCodes(string $file, array $locations): array
    {
        if (! is_file($file) || ! is_readable($file)) {
            throw new RuntimeException("Postal-code CSV file is not readable: {$file}");
        }
        $rows = $this->readCsv($file, true);
        $postalCodes = [];
        foreach ($rows as $row) {
            $geoCode = $this->getValue($row, ['psgccode', '10digitpsgc', '10digitpsgccode', 'psgccode10digit', 'psgc']);
            $postalCode = $this->getValue($row, ['zipcode', 'postalcode', 'postcode']);
            if (! $geoCode || ! $postalCode) {
                continue;
            }
            $geoCode = $this->normalizeCode($geoCode);
            if (isset($locations['barangay_codes'][$geoCode])) {
                $barangayCode = $geoCode;
                $cityCode = $locations['barangay_city_codes'][$geoCode];
            } elseif (isset($locations['city_codes'][$geoCode])) {
                $barangayCode = null;
                $cityCode = $geoCode;
            } else {
                throw new RuntimeException("Postal-code record references unknown PSGC code: {$geoCode}");
            }
            $key = implode('|', [$postalCode, $cityCode, $barangayCode ?? '']);
            $postalCodes[$key] = [
                'postal_code' => $postalCode,
                'city_municipality_code' => $cityCode,
                'barangay_code' => $barangayCode,
                'source' => $this->getValue($row, ['source']) ?: 'Verified postal-code supplement',
                'is_active' => true,
                'created_at' => now(),
                'updated_at' => now(),
            ];
        }

        return array_values($postalCodes);
    }

    private function addLocation(array &$locations, string $code, array $location, string $level): void
    {
        if (isset($locations[$code])) {
            throw new RuntimeException("Duplicate PSGC {$level} code: {$code}");
        }

        $locations[$code] = $location;
    }

    private function normalizeCode(string $code): string
    {
        $code = trim(str_replace(["'", '"', ',', ' '], '', $code));
        if (preg_match('/^\d+(?:\.\d+)?[eE][+-]?\d+$/', $code) === 1) {
            $numericCode = (float) $code;
            if (is_finite($numericCode) && $numericCode >= 0 && $numericCode <= 9999999999 && floor($numericCode) === $numericCode) {
                $code = sprintf('%.0f', $numericCode);
            }
        }
        if (preg_match('/^\d+(?:\.0+)?$/', $code) !== 1) {
            throw new RuntimeException("Invalid PSGC code: {$code}");
        }
        $digits = explode('.', $code)[0];
        if (strlen($digits) > 10) {
            throw new RuntimeException("PSGC code is longer than 10 digits: {$code}");
        }

        return str_pad($digits, 10, '0', STR_PAD_LEFT);
    }

    private function normalizeLevel(string $level): ?string
    {
        return match (Str::lower(preg_replace('/[^a-z]/i', '', $level))) {
            'reg', 'region' => 'region',
            'prov', 'province' => 'province',
            'city', 'cities' => 'city',
            'submun', 'submunicipality', 'submunicipalities' => 'submunicipality',
            'citymunicipality' => 'municipality',
            'mun', 'municipality', 'municipalities' => 'municipality',
            'bgy', 'brgy', 'barangay' => 'barangay',
            default => null,
        };
    }

    private function getValue(array $row, array $keys): string
    {
        foreach ($keys as $key) {
            if (isset($row[$key]) && $row[$key] !== '') {
                return $row[$key];
            }
        }

        return '';
    }

    private function upsertChunks(string $table, array $rows, array $updates): void
    {
        foreach (array_chunk($rows, 1000) as $chunk) {
            DB::table($table)->upsert($chunk, $table === 'postal_codes'
                ? ['postal_code', 'city_municipality_code', 'barangay_code']
                : ['code'], $updates);
        }
    }
}
