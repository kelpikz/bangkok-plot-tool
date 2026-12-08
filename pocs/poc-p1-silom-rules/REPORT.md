# Silom / Sala Daeng zoning rules

8 December 2026. The [app data](../../app/public/plot/rules-silom.json) contains 12 zone keys, 24 named subzones, 96 use entries, 16 bonus entries and 32 building-control rules. The primary texts support 80 use entries, all 16 bonus entries and all 32 building-control rules. The 16 military-land use entries are unknown. Draft verification means the entry matches BMA's published proposal.

## Zone coverage

The BMA layers have ten zone codes whose polygons overlap the box. The table retains the two extra zone codes from the requested bounds test. `*` marks a feature whose bounds overlap the box but whose polygon has no area inside it. The draft military polygon has no subzone code. [2013 BMA layer](../poc-z2-bma-zoning-data/data/zones-2556.geojson) · [Draft BMA layer](../poc-z2-bma-zoning-data/data/zones-2568-draft.geojson)

| Plan | Zone and subzones | FAR / OSR % |
| --- | --- | ---: |
| 2556 | ย.9-24* | 7 / 4.5 |
| 2556 | ย.10-9, ย.10-11 | 8 / 4 |
| 2556 | พ.3-25*, พ.3-30 | 7 / 4.5 |
| 2556 | พ.5-2, พ.5-6, พ.5-7 | 10 / 3 |
| 2556 | ส.-49, ส.-61, ส.-63 | — |
| 2556 | ทหาร21 | — |
| Draft | ย.13-25* | 7 / 6 |
| Draft | ย.15-9, ย.15-11 | 8 / 5 |
| Draft | พ.5-36 | 7 / 5.5 |
| Draft | พ.8-7, พ.8-10, พ.8-11, พ.8-12 | 10 / 3.5 |
| Draft | ส.-91, ส.-92, ส.-105, ส.-109 | — |
| Draft | ทห. | — |

## Source checks

| Rule group | Verification |
| --- | --- |
| 2013 FAR, OSR and uses | Checked clauses 3, 16, 17, 20, 22 and 33 against the Gazette. The existing ratio table comes from the same text. The relevant ratios apply at zone level. Clause 20 exempts detached and semi-detached houses. The March 2026 amendment changes the factory exceptions. [2013 Gazette](sources/plan.pdf) · [Amendment](sources/amendment.pdf) |
| Draft ratios and uses | Checked clauses 1, 18, 20, 25, 28 and 35 against the official 90-day draft. Numeric ratios agree with the BMA layer. Factory categories still depend on the schedule. [Draft text](sources/draft-land-use.pdf) · [Draft schedule](sources/draft-factory-schedule.pdf) |
| Road and station exceptions | Checked 2013 clauses 36–37 and the errata and draft clauses 42–45. The operative 500 m distance runs from the platform boundary. The draft has 500, 650 and 800 m station distances and distinct interchange and pier tests. [2013 Gazette](sources/plan.pdf#page=73) · [Draft text](sources/draft-land-use.pdf#page=110) |
| 2013 bonuses | Checked clauses 51–57. Housing, public open space, water retention and energy certification can qualify. The eight stations in the clause 54 public parking bonus are outside the window. [2013 Gazette](sources/plan.pdf#page=77) |
| Building control | Checked the national and Bangkok texts. MR 55 defines a large building and gives the road setbacks. MR 33 as amended by MR 50 sets the 10 m and 18 m access tiers for high-rise and extra-large buildings. The 18 m tier starts strictly above 30,000 m². Bangkok has its own open-space and parking-access rules. [MR 55](sources/mr55-consolidated.pdf) · [MR 33](sources/mr33.pdf) · [MR 50](sources/mr50.pdf) · [Bangkok ordinance](https://webportal.bangkok.go.th/public/user_files_editor/76/law/y07.pdf) |
| Local ordinances | Four BMA polygons overlap the box. The Narathiwat strip has a verified 12 m building cap. Area 3 retail and sign restrictions were checked. The sign exception has its own 12 m height limit. The Area 2 polygon is historical. A 2023 ordinance repealed all three underlying instruments. The old PDFs could not be read, so the historical height stays null. The retail Gazette facsimile gives Special Part 36 Ng, correcting the layer's part 31. [Narathiwat text](https://infocenter.oic.go.th/FILEWEB/CABINFOCENTER9/DRAWER017/GENERAL/DATA0003/00003161.PDF#page=115) · [Retail](sources/retail-overlay.pdf) · [Signs](sources/sign-overlay.pdf) · [Repeal](https://download.asa.or.th/03media/04law/cba/bb/bb66.pdf) |

## Open gaps

- The schema represents single numeric checks. Read the condition text for alternatives, lower bounds, strict cutoffs, measurement points and subtype rules. `maxFloorAreaM2` uses total building floor area. Operating area and hotel room counts remain in text. Building-control rows with road or water width bands also need the text to establish when they apply.
- A plot result still needs legal frontage and through access, station boundaries, matched ordinance geometry and the governing instrument for military land. The BMA layers also show open-space zones ล.1 and ล.5, roadside planting lines ล.2 and planned roads ข47, ข48, ข56 and ข57 in the box. The JSON flags these controls in zone notes. These geometries and legal annexes need a separate plot match. [2013 Gazette](sources/plan.pdf#page=72) · [BMA layers](../poc-z2-bma-zoning-data/data)

Run `pocs/building-heights/.venv/Scripts/python.exe pocs/poc-p1-silom-rules/build_rules.py` from the workspace root to rebuild the table.
