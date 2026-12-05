# Hop by Hop

**Hop by Hop. See what your path query actually did.**

Type a Cypher path query and watch it run on [Relate](https://github.com/relatedb/relate): the graph lights one
hop at a time, and Relate's own plan, timings and advice sit beside it. It runs in a browser tab on Relate's
WebAssembly build, with nothing to install and no key.

> **Status, 5 December 2026: being built.** In the repository today: the data, the store, the measurements the
> design rests on, the design, and the page's core: Relate running on a worker in the tab, nine examples and a
> statement box, the map drawn from the store with a query's paths lighting hop by hop, and panels for Relate's
> timings, plan, notices and rows. Not built yet: comparing two runs, applying a remedy in one click, a second
> data set, and a link that carries a query. There is no public link yet. This README says only what can be run
> now; it is rewritten when the page is whole.

## Use case

Someone writes a path query. It returns rows, or nothing, or takes long, and they cannot see what it did: how
far it walked, which hop multiplied the rows, whether an index was used. Relate reports all of this, as JSON in
the result of `PROFILE`. This page draws it: the run on the graph, the plan beside it, and two runs side by side.

It is for people who write path queries on Relate, and for people who build agents that write them.

## How it uses Relate

- **Mode:** in memory in the browser (Relate's WebAssembly build, on a worker), and the same graph as a single
  `.rl` file in the repository for the command line and for an agent over Relate's MCP server.
- **Why these modes:** the page needs no server and no install; the file lets anyone inspect the store and
  repeat every number.
- **What the graph models:** airports and the direct routes between them, from OpenFlights.
  `(:Airport)-[:ROUTE]->(:Airport)`: <!-- fact:airports -->7,698<!-- /fact --> airports and
  <!-- fact:routes -->36,906<!-- /fact --> routes. The routes are OpenFlights' record as of June 2014, not
  today's flights.
- **What Relate does here:** quantified path patterns and `SHORTEST`, `PROFILE` and `EXPLAIN`, the notices with
  their remedies, and the plan's own account of how a pattern was run.

### A first finding on the store

Fewest flights from Zurich to every airport that can be reached from it:

| Flights | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|
| Airports | <!-- fact:zrh.flights1 -->137<!-- /fact --> | <!-- fact:zrh.flights2 -->1,418<!-- /fact --> | <!-- fact:zrh.flights3 -->1,237<!-- /fact --> | <!-- fact:zrh.flights4 -->300<!-- /fact --> | <!-- fact:zrh.flights5 -->56<!-- /fact --> | <!-- fact:zrh.flights6 -->16<!-- /fact --> | <!-- fact:zrh.flights7 -->2<!-- /fact --> |

That is <!-- fact:zrh.reachable -->3,166<!-- /fact --> airports, counting Zurich itself: the query also finds the
shortest way from Zurich back to Zurich, out and back in two flights, so one of the 1,418 is Zurich.
<!-- fact:airports.withRoute -->3,214<!-- /fact --> airports in the data have any route at all. The query is
`demo/queries/01-flights-from-zurich.cypher`, and the command below repeats it.

## Setup and run

What works today needs Node 22 or later, or a Relate 1.5.0 binary of your own.

```sh
node tools/get-relate.mjs          # downloads the pinned Relate 1.5.0 binary into tools/bin and checks its SHA-256
```

Then, with the path it prints (or with `relate` if you have 1.5.0 installed):

```sh
relate query -d demo/flights.rl --read-only --markdown --max-rows 0 < demo/queries/01-flights-from-zurich.cypher
```

Put `PROFILE` in front of the statement to see Relate's plan table and notices in the terminal.

To open the page as it stands, on your own machine:

```sh
node tools/serve.mjs               # serves docs/ at http://127.0.0.1:8080/
```

To check it (needs `npm install` once, and an installed Chrome or Edge for the second command):

```sh
npm test                           # unit tests of the modules that need no browser
node test/check-browser.mjs        # opens the page in headless Chrome and checks what a visitor sees
```

To rebuild the data file and the store from the source:

```sh
node data/fetch-openflights.mjs    # the two OpenFlights files at a pinned commit, hashes checked
node data/build-data.mjs           # docs/data/flights.json, the same bytes on every run
node data/build-store.mjs          # demo/flights.rl, counts read back and compared
```

No key and no paid service is used. `.env.example` says so.

## Where the data lives

| Path | What |
|---|---|
| `demo/flights.rl` | the Relate store, one file, 8.8 MB |
| `demo/queries/` | the example queries, each with a comment that says what it returns |
| `docs/data/flights.json` | the same graph as data for the page, with a `meta` block that counts what was kept and left out |
| `docs/data/flights.load.json` | the three fixed statements that fill a store from that data, in the browser and on the command line |
| `data/` | the scripts that fetch the source and build the data file and the store |
| `docs/vendor/relate-wasm/` | Relate's WebAssembly package 1.5.0, vendored |
| `design/technical-design.md` | the design, and the measurements it rests on |
| `spike/` | the measurement scripts and their recorded output |

## What was run, and what was not

Run on 5 December 2026 on one Windows 11 laptop, Node 22.22, Relate 1.5.0: the three build scripts, the query
above on the store, the five scripts in `spike/` (their output is in `spike/results/`), the unit tests, and
`test/check-browser.mjs` in headless Chrome 158. Not run yet: Firefox, Safari, a phone, Linux, macOS, and the
page served from GitHub Pages.

## Data, licences and credits

- Airport and route data from [OpenFlights](https://openflights.org/data.php), made available under the Open
  Database License. `docs/data/flights.json` and `demo/flights.rl` are derived from it and are offered under the
  same licence. See `THIRD-PARTY-NOTICES.md` for what was changed.
- Relate and its WebAssembly package are Apache-2.0. This project is not affiliated with or endorsed by Neo4j.
- The licence of this repository's own code is not yet chosen.

## How this was made

Built with an AI coding agent (Claude Code, model Claude Fable 5.2) directed by the repository's owner: the
agent measured Relate, wrote the code and this text, and the owner reviews it. Approaches are carried over from
the owner's earlier project Constellate (a pinned Relate binary checked by hash, building a store with fixed
statements and parameters); each piece of reused code will be listed here when it lands.
