# Data

Voltmap builds its station list from public sources. Each source is imported as raw records, then a canonicaliser matches records that describe the same place and merges them into one station.

Numbers below are from a local run on 7 December 2026, after a full rebuild from all three sources.

## Sources

| Source | How it is read | Licence | Refresh |
|---|---|---|---|
| [Open Charge Map](https://openchargemap.org) | API, one request for all of India, then changes since the last run | ODbL | nightly |
| [OpenStreetMap](https://www.openstreetmap.org) | Overpass query for `amenity=charging_station` inside India | ODbL | weekly |
| [BEE](https://beeindia.gov.in) public charging station list | JSON extracted from BEE's PDF by the [`shrinivas-sn/ev-charging-stations-api`](https://github.com/shrinivas-sn/ev-charging-stations-api) mirror (commit `7723b7c`), imported with `make import SRC=bee FILE=...` | none published; credited to BEE | by hand when BEE publishes a new list |

Not used: the community merged dataset `reclaimchennai/india-ev-charging-dataset`. It is ODbL, but most of its records come from operator apps (ChargeZone, Ather Grid, Bolt.Earth, MG eHUB and others) and it does not say how they were collected. Voltmap does not take data from operator apps.

## What each source gives

**Open Charge Map:** 2,020 stations in India. 2,018 are stored; 2 have coordinates outside India (one in the Gulf with an Ahmedabad pincode). 42 are marked not operational, planned or removed. Operator names come from OCM's reference data; 628 listings name no operator, though many say it in the station name ("Tata Power Charging Station"), which the canonicaliser uses.

**BEE:** the list "till 26th October 2025" has 29,184 stations. 14,788 serve only two- and three-wheelers and 115 have coordinates the mirror flags as broken (often the longitude copied from the latitude); both are skipped, leaving 14,387. BEE names the site owner (BPCL, HPCL, IOCL, KSEB) rather than the network running the chargers, and gives no station names, so a BEE-only station is shown as "operator, town". Power is per gun, which is what a car gets; Bharat DC-001 guns listed above 20 kW lose their power value.

**OpenStreetMap:** 652 elements. 34 are dropped because a car cannot use them: bus depots, scooter battery swap points with no plug, and stations tagged `motorcar=no`. Of the 618 kept, only 40 list a plug type and 443 list no connectors at all. OSM's value is in stations other sources miss and in confirming positions.

## Matching

A record joins an existing station when it is close and nothing contradicts it:

- Score = 0.45 distance + 0.25 operator + 0.20 name similarity + 0.10 connector overlap, over candidates within 300 m.
- 0.80 or more and under 75 m: matched. 0.65 to 0.80: matched and queued for review. 0.50 to 0.65: kept apart and queued for review.
- Records with no name, operator or plugs cannot reach 0.65 however close they are. Within 15 m they match; within 40 m they match and are queued for review; unless both sides name different operators or list different plugs.
- Two records from the same source never match.

Fields come from the highest-ranked source that has a value: manual edits, OCPI feeds, Delhi EV, Open Charge Map, BEE, OpenStreetMap, community.

Fuel retailers and power utilities (BPCL, HPCL, IOCL, KSEB, BESCOM, MSEDCL) are marked as site hosts. A host's name counts as unknown when matching, so BEE's "BPCL" and OCM's "Statiq" on the same forecourt are one station, shown under the network.

Results:

| | |
|---|---|
| Stations | 16,537 (16,495 active) |
| Built from more than one source | 454 |
| Stations only BEE lists | 13,974 |
| BEE records matched to an OCM or OSM station | 413 of 14,387 (43 confident, 370 for review) |
| OSM records matched to an OCM station | 73 of 618 (30 confident, 43 for review) |
| Open review items | 537 (413 matched, 124 kept apart) |
| Stations with a known operator | 15,519 (94%) |
| Stations with at least one connector of known power | 15,997 (97%) |
| Active stations with a 50 kW or faster connector | 5,088 |

## Working status

No open source in India says, live, whether a charger works. What the sources do say becomes dated evidence, and the status engine (`api/internal/status`) weighs it by kind and age:

| Evidence | Where it comes from | Weight | Fades over |
|---|---|---|---|
| Driver check-in | Open Charge Map check-ins ("charged successfully", "failed to charge") | 0.6 | about 2 months |
| Confirmed | Open Charge Map's last verification of the status; OSM `check_date` | 0.5 | about 4 months |
| Listing | The BEE list's date; an OSM element's last edit | 0.15 | about 8 months |

Weights decay exponentially. Confidence is the margin between working and not-working evidence over all of it, scaled down when little weight is left, so contradicting evidence reads as unknown. A station needs 0.4 to be called working or not working; below that the map shows what the newest evidence said and when. A listing alone tops out at 0.3: being on a list, or a mapper editing a node, never counts as a confirmation.

Active stations on 7 December 2026:

| | |
|---|---|
| Working (confirmed in the last few months) | 82 |
| Listed as working (only listings, or confirmations older than that) | 16,401 |
| Last reported not working | 12 |
| No information | 0 |

Driver reports, and Delhi's live feed, are the next sources of status.

## Known gaps

- 1,325 of 31,014 charge points (4%) have an unknown plug type, all from Open Charge Map listings and OSM capacity tags.
- Positions are only checked against India's bounding box, so a few pins with wrong coordinates land in Tibet or the Bay of Bengal. A check against India's land boundary would catch them.
- The map loads every station at once: about 4.5 MB of JSON, 1 MB compressed. A smaller points-only response would cut that.
- Open Charge Map's incremental API does not report deleted listings, so a removed station stays until a full import.
- The main Overpass server asks automated jobs to use another instance. The importer defaults to the public instance at `maps.mail.ru`; set `OVERPASS_URL` to change it. That instance is often busy: the India query sometimes times out (HTTP 504) for several minutes, and the importer's retries may not outlast it; such a run fails and has to be run again.
- No source here reports whether a charger works right now. That comes from driver reports.
