# Data

Voltmap builds its station list from public sources. Each source is imported as raw records, then a canonicaliser matches records that describe the same place and merges them into one station.

Numbers below are from a local run on 7 December 2026.

## Sources

| Source | How it is read | Licence | Refresh |
|---|---|---|---|
| [Open Charge Map](https://openchargemap.org) | API, one request for all of India, then changes since the last run | ODbL | nightly |
| [OpenStreetMap](https://www.openstreetmap.org) | Overpass query for `amenity=charging_station` inside India | ODbL | weekly |

Not imported yet:

- **BEE register.** The Bureau of Energy Efficiency publishes a PDF list of public charging stations (29,184 stations as of October 2025). BEE publishes no licence for it.
- **Community merged dataset** (`reclaimchennai/india-ev-charging-dataset`). It is ODbL, but most of its records come from operator apps, and the collection method is not documented.

## What each source gives

**Open Charge Map:** 2,020 stations in India. 2,018 are stored; 2 have coordinates outside India (one in the Gulf with an Ahmedabad pincode). 42 are marked not operational, planned or removed. Operator names come from OCM's reference data; 628 listings name no operator, though many say it in the station name ("Tata Power Charging Station"), which the canonicaliser uses.

**OpenStreetMap:** 652 elements. 34 are dropped because a car cannot use them: bus depots, scooter battery swap points with no plug, and stations tagged `motorcar=no`. Of the 618 kept, only 40 list a plug type and 443 list no connectors at all. OSM's value is in stations other sources miss and in confirming positions.

## Matching

A record joins an existing station when it is close and nothing contradicts it:

- Score = 0.45 distance + 0.25 operator + 0.20 name similarity + 0.10 connector overlap, over candidates within 300 m.
- 0.80 or more and under 75 m: matched. 0.65 to 0.80: matched and queued for review. 0.50 to 0.65: kept apart and queued for review.
- Records with no name, operator or plugs cannot reach 0.65 however close they are. Within 15 m they match; within 40 m they match and are queued for review; unless both sides name different operators or list different plugs.
- Two records from the same source never match.

Fields come from the highest-ranked source that has a value: manual edits, OCPI feeds, Delhi EV, Open Charge Map, BEE, OpenStreetMap, community.

Results:

| | |
|---|---|
| Stations | 2,563 (2,521 active) |
| Built from both sources | 73 |
| OSM records matched to an OCM station | 73 of 618 (30 confident, 43 for review) |
| OSM records with no OCM station within 300 m | 489 |
| Open review items | 54 (43 matched, 11 kept apart) |
| Stations with a known operator | 1,811 (71%) |
| Stations with at least one connector of known power | 1,923 (75%) |

## Known gaps

- 1,325 of 5,527 charge points (24%) have an unknown plug type, mostly from Open Charge Map listings and OSM capacity tags.
- Open Charge Map's incremental API does not report deleted listings, so a removed station stays until a full import.
- The main Overpass server asks automated jobs to use another instance. The importer defaults to the public instance at `maps.mail.ru`; set `OVERPASS_URL` to change it.
- No source here reports whether a charger works right now. That comes from driver reports.
