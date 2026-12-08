# Data

Voltmap builds its station list from open sources. Each source is imported as raw records; a matcher then finds records that describe the same place and merges them into one station.

Numbers below are from a local run on 7 December 2026, after a full rebuild from all three sources.

## Sources

| Source | How it is read | Licence | Refresh |
|---|---|---|---|
| [Open Charge Map](https://openchargemap.org) | API, one request for all of India, then changes since the last run | ODbL | nightly |
| [OpenStreetMap](https://www.openstreetmap.org) | Overpass query for `amenity=charging_station` inside India | ODbL | weekly |
| [BEE](https://beeindia.gov.in) list of public charging stations | JSON extracted from BEE's PDF by the [`shrinivas-sn/ev-charging-stations-api`](https://github.com/shrinivas-sn/ev-charging-stations-api) mirror (commit `7723b7c`) | none published; credited to BEE | by hand when BEE publishes a new list |

BEE is the Bureau of Energy Efficiency, under India's Ministry of Power. Its list is the official register of public charging stations.

Not used: the community merged dataset `reclaimchennai/india-ev-charging-dataset`. It is ODbL, but most of its records come from operator apps (ChargeZone, Ather Grid, Bolt.Earth, MG eHUB and others) and it does not say how they were collected. Voltmap takes no data from operator apps.

## What each source gives

**Open Charge Map:** 2,020 stations in India. 2,018 are stored; 2 have coordinates outside India (one in the Gulf with an Ahmedabad pincode). 42 are marked not operational, planned or removed. 628 listings name no operator, though many say it in the station name ("Tata Power Charging Station"), which the matcher uses.

**BEE:** the list "till 26th October 2025" has 29,184 stations. Skipped: 14,788 that serve only two- and three-wheelers, 115 whose coordinates the mirror flags as broken (often the longitude copied from the latitude), and 13 more whose pins fall outside India's land, such as "Meerut" in Tibet. That leaves 14,374. BEE names the site owner (BPCL, HPCL, IOCL, KSEB) rather than the network running the chargers, and gives no station names, so a station only BEE lists is shown as "operator, town". Power is per gun, which is what a car gets; Bharat DC-001 guns listed above 20 kW lose their power value, because the standard does not go that high.

**OpenStreetMap:** 652 elements. 34 are dropped because a car cannot use them: bus depots, scooter battery swap points with no plug, and stations tagged `motorcar=no`. Of the 618 kept, only 40 list a plug type and 443 list no plugs at all. OSM's value is in stations other sources miss and in confirming positions.

Every position is checked against India's land boundary ([Natural Earth](https://www.naturalearthdata.com), India's view), widened by 3 km so coastal stations whose pins sit just offshore are kept.

## Matching

Each new record is scored against stations within 300 m:

```
score = 0.45 × distance + 0.25 × operator + 0.20 × name similarity + 0.10 × plug overlap
```

- 0.80 or more and under 75 m apart: merged. 0.65 to 0.80: merged and sent to review. 0.50 to 0.65: kept apart and sent to review.
- Records with no name, operator or plugs can't match on similarity, so distance decides: within 15 m they merge; within 40 m they merge and go to review. Neither applies if the two name different operators or list different plugs.
- Two records from the same source never merge.
- Fuel retailers and power utilities (BPCL, HPCL, IOCL, KSEB, BESCOM, MSEDCL) own sites that other networks run chargers on. Their names count as unknown when matching, so BEE's "BPCL" and Open Charge Map's "Statiq" on the same forecourt become one station, shown under Statiq.

Each field comes from the highest-ranked source that has a value: Open Charge Map, then BEE, then OpenStreetMap. Manual corrections and live operator feeds will rank above all three once they exist.

| | |
|---|---|
| Stations | 16,524 (16,482 active) |
| Built from more than one source | 454 |
| Listed only by BEE | 13,961 |
| BEE records merged into an Open Charge Map or OSM station | 413 (43 confident, 370 for review) |
| OSM records merged into an Open Charge Map station | 73 (30 confident, 43 for review) |
| Open review items | 537 (413 merged, 124 kept apart) |
| Stations with a known operator | 15,506 (94%) |
| Stations with a plug of known power | 15,984 (97%) |
| Active stations with a 50 kW or faster plug | 5,084 |

## Working status

No open source in India says, live, whether a charger works. What the sources say, and what drivers tell Voltmap, becomes dated evidence:

| Evidence | Where it comes from | Weight | Time constant |
|---|---|---|---|
| Driver check-in | Open Charge Map check-ins ("charged successfully", "failed to charge") | 0.6 | 60 days |
| Confirmation | Open Charge Map's last verification; OSM `check_date` | 0.5 | 120 days |
| Driver report | Voltmap's "Tried charging here?", each phone's latest report | 0.18 | 21 days |
| Listing | The BEE list's date; an OSM element's last edit | 0 | |

The status engine (`api/internal/status`) adds up each side, with each item fading exponentially from the day it was made:

```
W = Σ working evidence   weight × e^(−age / time constant)
B = Σ not-working evidence, the same way
confidence = |W − B| / (W + B) × min(1, (W + B) / 0.5)
```

A station is called working, or not working, when confidence reaches 0.4. Below that, the map shows a failure if the newest evidence is one, and otherwise how long ago anyone saw the station work. Contradicting evidence cancels out.

A listing weighs nothing: being on a list, or a mapper editing a node, is not a confirmation. It only supplies the date shown when nothing newer exists. One driver report is worth 0.36, under the bar, because reports are anonymous; two from different phones are worth 0.72 and stay above 0.4 for about twelve days. A report can also back up an older confirmation that has faded on its own.

The API recomputes every station's status each hour, so evidence fades without waiting for an import.

Active stations on 7 December 2026:

| Map | Meaning | Stations |
|---|---|---|
| Working | confirmed recently enough to reach 0.4 | 71 |
| Confirmed in the past year | someone saw it work in the last 12 months, but not recently enough | 776 |
| Confirmed over a year ago | the last time anyone saw it work is older than that | 1,151 |
| Never confirmed | only listings: on the BEE list, mapped, or listed with no check | 14,472 |
| Last reported not working | the newest evidence says it failed | 12 |

"Saw it work" means a driver's report, an Open Charge Map check-in or verification, or an OSM `check_date`. The status sweep records the latest one for each station.

Most stations can't be called working from open data alone. Driver reports are how that changes; live operator feeds would be the other way.

## Driver reports

A driver says whether the charger worked. If it didn't, they can say why: charger off or offline, app or payment failed, plug or cable damaged, or something else. There is no free text, so there is nothing to moderate.

There are no accounts. The browser makes a random id and keeps it in local storage. The API stores an HMAC-SHA256 of that id and of the address the report came from (IPv6 cut to its /64), keyed with `REPORT_SECRET`. The address hash is cleared after two days. No name, location or raw address is stored.

- Only each phone's latest report on a station counts, so changing your mind replaces your report rather than adding one.
- A report can be undone for an hour.
- Limits: 10 reports an hour and 30 a day from one phone; 60 an hour and 300 a day from one network, since mobile networks put many people behind one address; 6 a day from one phone on one station. Undone reports still count.

Someone who clears their browser storage gets a new id, so the network limits are what stop one person from marking a city broken. They slow that down but cannot prevent it.

## Cars

Voltmap lists 140 electric cars sold in India since 2016, from 22 makers: 85 on sale now, the rest older or fleet-only. Each record holds the car's plugs, its top DC and AC charging power, charge times and battery, and cites where each figure comes from. The list is `api/data/vehicles.json`.

No open dataset covers Indian cars. [Open EV Data](https://github.com/OpenChargingCloud/open-ev-data), the main open list, stops in July 2020 and has no Tata, Mahindra or BYD; its updates moved into a paid API. So the list was researched by hand in December 2026:

- The maker's Indian site, brochures, spec sheets and owner's manuals come first. The Indian motoring press (Autocar India, CarDekho, CarWale, ZigWheels and others) fills in only where the maker gives no figure. Where a maker names only the charger for a quoted time ("with a 60 kW charger"), that rating is the car's DC limit.
- A second pass re-read every cited page for each car's plug, DC and AC power and battery: 523 fields. 472 matched the page word for word, 37 are empty because no source states them, and 14 were questioned. Four were corrected. Ten were not, because the alternative was a press-only figure, a figure worked out rather than stated, or a footnote BYD repeats word for word across models and that contradicts its own charge times.
- Makers' own documents often disagree with each other, brochure against owner's manual or launch figures against later ones, so most records are rated low: 27 high (every charging figure from the maker, and consistent), 26 medium, 87 low. Each record's notes say what disagrees.
- 43 cars, mostly imports, have sourced DC charging but no source names the plug. They are marked CCS2, the DC connector the [PM E-DRIVE guidelines](https://pmedrive.heavyindustries.gov.in/docs/policy_document/EV%20PCS%20operational%20guidelines_F.pdf) set for four-wheelers, and the app says so on the car.
- 13 cars have no published DC limit. For them the app says the maker doesn't publish how fast the car charges, instead of showing the charger's power.
- Left out: five cars no source gives a plug or charging figure for (two Maserati Folgore models, the DENZA Z9 GT, the 2021 MG ZS EV and BYD's discontinued eMax 7 Premium), and the Lotus and DENZA cars that were researched.

### Which plugs fit a car

- A car fits a station plug of the same standard: CCS2, Type 2, CHAdeMO.
- Bharat AC-001 sockets are [industrial IEC 60309 outlets](https://www.eai.in/blog/2020/02/bharat-charging-infrastructure-in-india-standards-and-specification-summary-for-bharat-ac001-charger.html). They fit the fleet cars built for them; a Type 2 car would need an adapter cable, so they don't count.
- Bharat DC-001 chargers use the [GB/T connector](https://www.eai.in/blog/2020/02/bharat-charging-infrastructure-in-india-standards-and-specification-summary-for-bharat-dc001-charge.html), so the early fleet cars with a GB/T inlet (the first Tata Tigor EVs, the Mahindra e-Verito) fit them. Full-voltage GB/T fast chargers are left out, as these 72 V cars may not work on them.
- A car whose portable charger works from a 15 A household socket fits a 15 A socket.
- The speed shown for a car is the lower of the plug's power and the car's limit for that current.

## Running the imports

- Open Charge Map needs a free API key in `OCM_API_KEY`.
- OpenStreetMap: the main Overpass server asks automated jobs to use another instance, so the importer uses the public one at `maps.mail.ru` (change it with `OVERPASS_URL`). That instance is often busy; when the India query times out for longer than the importer's retries, the run fails and has to be run again.
- BEE: download `backend/data/stations.json` from the mirror and run `make import SRC=bee FILE=stations.json`.

Every import ends by rebuilding the stations it touched and recomputing every station's status.

## Known gaps

- 1,325 of 30,998 charge points (4%) have an unknown plug type, from Open Charge Map listings and OSM capacity tags.
- Open Charge Map's incremental API does not report deleted listings, so a removed station stays until a full import.
- The BEE list is from October 2025, and BEE publishes a new one irregularly.
- Anonymous reports can be gamed by someone with many phones and networks. The weights keep any one report from deciding a station.
