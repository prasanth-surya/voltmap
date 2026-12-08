# Voltmap

A map of India's public EV chargers that tells you, for each one, whether anyone has confirmed it works lately.

![Voltmap showing a charger in Bengaluru, confirmed working two months ago](docs/images/station.jpg)

Open lists of India's public chargers hold about 16,500 stations a car can use, and none of them says which chargers work today. Voltmap pulls the stations from three open sources, merges the duplicates, and keeps every dated statement about each charger: an Open Charge Map verification, a driver's check-in, a mapper's check, the date of the government list. A station only counts as working when that evidence is recent. For most stations it isn't, and the map says so. Drivers can change that: anyone can report whether a charger worked, without an account.

## What it shows

- **16,524 stations** from Open Charge Map, OpenStreetMap and the Bureau of Energy Efficiency's list, one record per site.
- **How fresh each status is.** Filled green: confirmed working in the last few months (71 stations). Green ring: confirmed in the past year. Grey ring: over a year ago. Faint ring: nobody has ever confirmed it, which is 14,472 of the 16,482. Red with a cross: reported not working. Larger pins charge at 50 kW or more.
- **Why, for each station.** The panel lists the evidence with its source and date, and links to the station on Open Charge Map or OpenStreetMap, where anyone can fix the listing.
- **Driver reports.** "Tried charging here?" sits under every status: one tap if it worked, two if it didn't, with what went wrong. One report shows in the panel; a second from another phone marks the station. A report can be undone for an hour.
- **Your car.** Choose from 140 electric cars sold in India since 2016, and the map keeps only the chargers your car can plug into. Each station then says how fast your car charges there: the charger's power or the car's limit, whichever is lower. Every figure links to its source.
- **Filters and a nearby list** for plug type, power, operator and "working only", sorted by distance from you or the map centre.

![All of India: stations confirmed recently or in the past year in green; listings nobody has confirmed fade into grey](docs/images/india.jpg)

<img src="docs/images/phone.jpg" alt="Nearby stations listed on a phone" width="300">

## How it works

- **Importers** read each source into raw records with a content hash, so a re-run only touches what changed. Positions are checked against India's land boundary.
- **The matcher** scores nearby records on distance, operator, name similarity and plugs. Confident matches merge; uncertain ones go to a review queue instead of being guessed.
- **The status engine** weighs each piece of evidence by kind and age, and runs again every hour as evidence fades. A listing, however official, is never a confirmation. The formula and every number are in [DATA.md](DATA.md).
- **Reports** are anonymous. The browser keeps a random id; the API stores a keyed hash of it, and of the network for two days, to count each phone once and to rate-limit.
- **The car list** was researched from makers' sites, brochures and owner's manuals, then checked a second time against every cited page. How, and what disagrees, is in [DATA.md](DATA.md#cars).
- **The API** is Go (chi, pgx) on PostgreSQL 16 with PostGIS. The map loads all stations as compact points, about 320 KB compressed.
- **The web app** is Next.js 16 with MapLibre GL and OpenFreeMap tiles. Station pages are server-rendered, with link previews.
- **Deployment:** GitHub Actions builds ARM Docker images, and Docker Compose runs them behind Caddy on one small VM.

## Run it locally

You need Docker, Go 1.26, Node 22 and pnpm.

```sh
cp .env.example .env     # add a free Open Charge Map key as OCM_API_KEY
make db migrate seed     # Postgres with PostGIS on port 5433
make import SRC=ocm
make import SRC=osm      # the public Overpass server can be slow
make import SRC=bee FILE=/path/to/stations.json   # see DATA.md
make api                 # http://localhost:8080
make web                 # http://localhost:3000
```

`make test` runs the Go tests. Database tests use `TEST_DATABASE_URL`, which `.env.example` points at a separate test database.

## Data and licences

Code is MIT ([LICENSE](LICENSE)). Station data from Open Charge Map and OpenStreetMap is ODbL; the BEE list is used with attribution. Details are in [DATA-LICENSE.md](DATA-LICENSE.md), and where each number comes from is in [DATA.md](DATA.md).
