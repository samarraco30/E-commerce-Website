# Philippine shipping addresses

The buyer address book and checkout use a bundled September 30, 2026 Philippine
Statistics Authority (PSA) Philippine Standard Geographic Code (PSGC) snapshot.
It contains all 18 regions, 82 provinces, 149 cities, 1,493 municipalities,
42,010 barangays, the 14 Manila submunicipalities, and the BARMM Special
Geographic Area. See the [dataset source and provenance](../backend/database/data/psgc/2026-3q/SOURCE.md).
The PSA workbook is not contacted when a customer opens the address form.

## Install the local database

From `backend`, run:

```powershell
php artisan migrate --seed
```

The seeder imports the bundled CSV into the local database; no download or
external API call is needed. It preserves PSGC codes as strings and validates
the region and parent-child hierarchy before writing. Run the same command
after a fresh database setup. The configured database connection must be
available before migrating or seeding.

To synchronize a newer PSA workbook or CSV export, keep it outside the public
web root and run:

```powershell
php artisan psgc:sync "C:\private-data\PSGC.xlsx"
```

The importer reads the first worksheet containing PSGC Code, Name, and
Geographic Level columns. It accepts the PSA workbook directly or a CSV
export. Existing addresses keep their saved location names and codes;
locations removed from the current source are marked inactive rather than
deleted. A sync invalidates cached location responses.

PSGC does not provide authoritative ZIP-code assignments. ZIP codes are
optional and are only suggested when verified supplemental data is imported.
A supplemental CSV must have `PSGC Code` and `ZIP Code` columns, where each
PSGC code refers to a city/municipality or barangay:

```powershell
php artisan psgc:sync "C:\private-data\PSGC.xlsx" --postal-codes="C:\private-data\verified-postal-codes.csv"
```

When exactly one known ZIP code applies, it is filled automatically. If
multiple codes apply, none is assumed; the buyer chooses or enters the
appropriate code. With no supplemental data, ZIP codes remain optional.

The importer requires PHP's `zip` and `simplexml` extensions to read `.xlsx`
workbooks. The bundled CSV seeder does not need those extensions.

## Location API

These read-only endpoints return `{ "data": [...] }` and cache results for one
day:

| Endpoint | Returns |
|---|---|
| `GET /api/locations/regions` | Active PSGC regions |
| `GET /api/locations/regions/{regionCode}/provinces` | Provinces in a region |
| `GET /api/locations/regions/{regionCode}/independent-cities` | Cities/municipalities without a province, including NCR and BARMM SGA municipalities |
| `GET /api/locations/provinces/{provinceCode}/cities` | Cities/municipalities in a province |
| `GET /api/locations/cities/{cityCode}/submunicipalities` | Manila submunicipalities, if applicable |
| `GET /api/locations/cities/{cityCode}/barangays?submunicipality={code}` | Barangays in one selected city or submunicipality |
| `GET /api/locations/cities/{cityCode}/postal-codes?barangay={barangayCode}` | Optional ZIP codes for the selected area |

Location codes are PSGC codes. The frontend fetches only the selected region,
province, city, and (where applicable) Manila submunicipality; it does not
download the barangay database up front. Changing a parent clears its
dependent selections. The API independently validates each submitted code
against its selected parent. Philippine addresses do not offer a country
selector.

## Saving an address

`POST /api/addresses` requires authentication and accepts Philippine
destinations only. Buyers choose a region, province where applicable,
city/municipality, Manila submunicipality where applicable, and barangay. The
server requires and validates the PSGC codes, then resolves official names
rather than trusting browser-supplied names. A city with no province
(including NCR) submits `provinceCode: null`.

```json
{
  "label": "Home",
  "fullName": "<recipient name>",
  "email": "<recipient email>",
  "phone": "<contact number>",
  "country": "Philippines",
  "regionCode": "<region PSGC code>",
  "provinceCode": "<province PSGC code or null>",
  "cityMunicipalityCode": "<city/municipality PSGC code>",
  "submunicipalityCode": "<Manila submunicipality PSGC code or null>",
  "barangayCode": "<barangay PSGC code>",
  "houseNumber": "<house number>",
  "buildingSubdivision": "<optional building or subdivision>",
  "street": "<street>",
  "postalCode": "",
  "deliveryNotes": ""
}
```

`PATCH /api/addresses/{id}` accepts the same address fields for editing, or
the existing `label` / `isDefault` fields for label and default-address
changes. Orders store a snapshot of the formatted delivery address so later
PSGC updates do not alter old order details.

## Seller promotions

Seller discounts are restricted server-side to approved sellers whose saved
pickup city and province are Sta. Maria and Bulacan. Sellers can update these
values in Shop Settings; the buyer voucher list, voucher claiming, checkout
validation, and discount creation all enforce the same restriction.
