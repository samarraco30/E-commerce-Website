# PSGC dataset source

- Reference date: 30 September 2026 (PSA 2026 Third Quarter PSGC)
- PSA announcement: <https://psa.gov.ph/classification/psgc/node/1684084314>
- Official PSA workbook: <https://psa.gov.ph/system/files/scd/PSGC-3Q-2026-Publication-Datafile.xlsx>
- Official workbook SHA-256, as recorded by the pinned extract: `8aad47f84e4f6317dc4222b9fe35d36b5d71f2b74ad8f0c7622289c131dc9a59`
- Machine-readable extract: <https://github.com/faeldon/philippines-psgc-shapefiles/tree/141b2063ac22b5d2faf2f80336bb135b0f3c0010/data/psgc/2026-3q>
- Pinned raw CSV SHA-256 before the documented name correction: `83cbac96063b9227994b5fd17f791a3ac9ddac76427b3b01c3fe5a2a9f2f796b`
- Bundled curated CSV SHA-256: `2938ce2d74c868486c3209b04946f779c7fe02bc325d2569a8faa8d7fbd7e6dd`
- Extract repository commit: `141b2063ac22b5d2faf2f80336bb135b0f3c0010`
- Extract license: MIT; see [LICENSE](./LICENSE).

The extract's national summary reports 18 regions, 82 provinces, 149 cities,
1,493 municipalities, and 42,010 barangays. The importer validates these
counts in the bundled-data feature test and keeps the separate 14 Manila
submunicipalities and BARMM Special Geographic Area parent record.

The pinned extract contains an unexplained `City of Lucenaa/` spelling at PSGC
`0431200000`; the same repository's Q2 2026 extract spells it `City of Lucena`,
and its Q3 change log reports only the Lambagan barangay correction. The
bundled CSV therefore retains `City of Lucena`, rather than propagating that
unexplained extraction anomaly.
