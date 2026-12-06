# Third-party notices

Hop by Hop's own code and text are under the Apache License 2.0 in `LICENSE`. This file lists the third-party
material that the repository redistributes, the licence of each, and the attribution that licence asks for.

## OpenFlights airport and route data

**Where it is:** `docs/data/flights.json` and `demo/flights.rl`.

**Source:** [OpenFlights](https://openflights.org/data.php), files `data/airports.dat` and `data/routes.dat` of
[jpatokal/openflights](https://github.com/jpatokal/openflights) at commit
`2e38b7b630b1ad1341e36357ede6eb8b8247d544`. Their SHA-256 hashes are in `data/source.json`.

**Licence:** the OpenFlights Airport, Airline, Plane and Route Databases are made available under the
[Open Database License](https://opendatacommons.org/licenses/odbl/1-0/) (ODbL 1.0). Any rights in individual
contents of the database are licensed under the
[Database Contents License](https://opendatacommons.org/licenses/dbcl/1-0/). OpenFlights states that its airport
data derives from OurAirports and DAFIF and its route data from Airline Route Mapper.

**Attribution:** Airport and route data from OpenFlights (https://openflights.org/data.php), made available
under the Open Database License.

**The two derived files are offered under the same licence.** `docs/data/flights.json` and `demo/flights.rl`
are an adapted database in the sense of the ODbL, and are made available under the ODbL 1.0. The full text of
the licence is at the address above.

**What was changed** (`data/build-data.mjs` does all of it, and counts it in the `meta` block of
`docs/data/flights.json`):

- Of each airport's fourteen columns, nine are kept: id, name, city, country, IATA code, ICAO code, latitude,
  longitude, altitude. Latitude and longitude are rounded to six decimal places.
- Route rows are reduced to one route per ordered pair of airports that has at least one direct listing. Rows
  without an airport id, rows whose airport is not in `airports.dat`, rows with a stop, and a row from an
  airport to itself are left out. The airline code, airline id, codeshare flag and equipment are not kept.
- Two values are added to each route: `listings`, the number of rows for that pair, and `km`, the great-circle
  distance between the two airports' coordinates.

**A note OpenFlights makes about this data:** its route data stopped being updated in June 2014 and is of
historical value only.

## Relate WebAssembly package

**Where it is:** `docs/vendor/relate-wasm/`, unmodified files of the npm package `@relate/relate-wasm` 1.5.0
(see `docs/vendor/relate-wasm/VENDORED.md` for the hashes).

**Source:** [relatedb/relate](https://github.com/relatedb/relate). Copyright 2026 Neo4j, Inc.

**Licence:** Apache License 2.0. A copy is in `docs/vendor/relate-wasm/LICENSE`.

Relate is a product of Neo4j. This project is not affiliated with or endorsed by Neo4j.

## The seven bridges of Königsberg

`docs/data/konigsberg.json` and `demo/konigsberg.rl` were written by hand for this project and are under the
repository's own licence. Which bridge joins which land masses was checked against the German Wikipedia page
[Königsberger Pregelbrücken](https://de.wikipedia.org/wiki/K%C3%B6nigsberger_Pregelbr%C3%BCcken), read on
6 December 2026. No text or picture was copied from it. The data file's `source` block says what the page states
and what was taken to follow from it.
