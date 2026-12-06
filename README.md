# Hop by Hop

**Hop by Hop. See what your path query actually did.**

Type a Cypher path query and watch it run on [Relate](https://github.com/relatedb/relate). The graph lights one
hop at a time, and Relate's own plan, timings and notices sit beside it. It is for people who write path queries
on Relate, and for people who build agents that write them. It runs in a browser tab on Relate's WebAssembly
build: nothing to install, no key, no server.

**Open it:** <https://joslat.github.io/hop-by-hop/>

> **Status, 5 December 2026.** The link above is not live yet: the repository is private until its owner
> publishes it. Until then the page runs on your own machine with one command (`node tools/serve.mjs`, see
> [Setup and run](#setup-and-run)). What is and is not built is listed under
> [What works and what does not](#what-works-and-what-does-not).

![The page after the first example: the map with seven hops lit from Zurich, the hop table, Relate's plan, timings and notices](docs/img/opening-example.png)

## Three ways in

1. **The browser.** Open the link, or serve `docs/` yourself. The first example runs by itself; then pick
   another, or change the Cypher.
2. **The command line**, on the same graph as one file:

   ```sh
   relate query -d demo/flights.rl --read-only --markdown --max-rows 0 < demo/queries/01-flights-from-zurich.cypher
   ```

   Put `PROFILE` in front of a statement to see Relate's plan table and notices in the terminal.
3. **An agent**, over Relate's own MCP server on that file, read-only. The repository's `.mcp.json` starts it;
   a coding agent that reads `.mcp.json` gets Relate's two tools, `read_cypher` and `get_schema`.

## For judges

| What is scored | Where to look | Time |
|---|---|---|
| Relate and connected context | Example 1 on the page: the paths light hop by hop, and everything in the Timings, Plan and Notices panels is Relate's own `PROFILE` output. The same graph is `demo/flights.rl` for the command line and for an agent | 1 minute |
| Functionality and completeness | Examples 1 to 9. Apply on the "Missing index" notice. A and B on two runs under Runs. Copy link. Stop on a statement that does not end | 3 minutes |
| Usefulness | Examples 2, 3, 4 and 5 side by side: the same question asked four ways, the work Relate did for each, and Relate's plan saying why | 2 minutes |
| Documentation and reproducibility | This file. `node tools/check-numbers.mjs` compares every number below with the store. `.github/workflows/judge-path.yml` runs the checks on three operating systems | 2 minutes |
| Creativity | The run itself is on screen, on a map drawn only from the data | |

## Use case

Someone writes a path query. It returns rows, or nothing, or takes long, and they cannot see what it did: how
far it walked, which hop multiplied the rows, whether an index was used. Relate reports all of this, as JSON in
the result of `PROFILE`. Few people read JSON plans.

The page draws it:

- **The run.** The matched paths light on the graph one hop at a time. A table beside the map says the same in
  numbers: relationships lit, nodes reached, nodes reached for the first time, paths ending, per hop.
- **Relate's report.** One card per plan operator with estimated and actual rows, its time, and how the pattern
  ran (`kernel.rung`, `frontier_decline`, the frontier counters). The parse, plan and execute times. The
  notices, each with its remedy.
- **Two runs side by side.** Every run is kept. Put two next to each other and what differs is marked. A
  notice's remedy is applied in one click, with five runs before and five after.

Relate's own website has a playground with an editor and results as a graph, a table or JSON. This page does
not replace it. It adds the run on the graph, the plan beside it, and the comparison.

## How it uses Relate

- **Mode.** In memory in the browser (Relate's WebAssembly build, on a worker), and the same graph as a single
  `.rl` file in the repository.
- **Why these modes.** In memory in a tab means a reader needs nothing installed. The file lets anyone inspect
  the store, repeat every number here with the command line, and point an agent at it.
- **What the graph models.** Airports and the direct routes between them, from OpenFlights:
  `(:Airport)-[:ROUTE]->(:Airport)`, <!-- fact:airports -->7,698<!-- /fact --> airports and
  <!-- fact:routes -->36,906<!-- /fact --> routes. <!-- fact:airports.withRoute -->3,214<!-- /fact --> of the
  airports have a route. The routes are OpenFlights' record as of June 2014, not today's flights.
- **What Relate does here.** Quantified path patterns, `ANY SHORTEST` and `ALL SHORTEST`; `PROFILE` and
  `EXPLAIN`; notices with remedies; the plan's account of how a pattern was run; the MCP server; one `.rl` file.
- **Where the relationships matter.** Every example is a walk over `ROUTE`. The answer to each depends on paths
  of more than one hop, and the page exists to show those paths.

### What the examples show on this graph

Each number is a query on `demo/flights.rl`; the query files are in `demo/queries/`.

| # | Question | Answer on the store |
|---|---|---|
| 1 | Fewest flights from Zurich to every airport it can reach | <!-- fact:zrh.reachable -->3,166<!-- /fact --> airports within 7 flights (the table below) |
| 2 | How many airports are within two flights of Zurich? | <!-- fact:zrh.within2 -->1,555<!-- /fact --> |
| 3, 4 | The same walk, counting its paths | <!-- fact:zrh.paths2 -->11,880<!-- /fact --> paths |
| 5 | Within three flights | <!-- fact:zrh.within3 -->2,792<!-- /fact --> airports, over <!-- fact:zrh.paths3 -->856,757<!-- /fact --> paths |
| 6 | Every way to Sydney with the fewest flights | <!-- fact:zrh.sydney -->12<!-- /fact --> ways, each of two flights |
| 7 | Example 1 from Goroka, a small airport | <!-- fact:gka.hops -->9<!-- /fact --> hops to reach everything |
| 8 | Within three flights of Zurich, no leg over 800 km | <!-- fact:zrh.shortLegs -->337<!-- /fact --> airports |
| 9 | Round trips of exactly three flights from Zurich | <!-- fact:zrh.roundTrips -->5,234<!-- /fact --> |

Example 1, hop by hop:

| Flights | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|
| Airports | <!-- fact:zrh.flights1 -->137<!-- /fact --> | <!-- fact:zrh.flights2 -->1,418<!-- /fact --> | <!-- fact:zrh.flights3 -->1,237<!-- /fact --> | <!-- fact:zrh.flights4 -->300<!-- /fact --> | <!-- fact:zrh.flights5 -->56<!-- /fact --> | <!-- fact:zrh.flights6 -->16<!-- /fact --> | <!-- fact:zrh.flights7 -->2<!-- /fact --> |

The page found something in this answer that the table does not show. One of the airports at two flights is
Zurich itself: the query also finds the shortest way from Zurich back to Zurich, out and back. The hop table's
column "reached for the first time" is one lower than the answer at hop 2 for that reason.

### A second, tiny graph: the seven bridges of Königsberg

The page's data-set picker has a second graph: the four land masses of Königsberg and the seven bridges between
them, as in the problem Euler settled in the 1730s. It is small enough to see every hop. Its point is a rule of
Cypher: a path never uses the same relationship twice, which is exactly "cross each bridge only once".

- Walks over six bridges, each only once: <!-- fact:bridges.six -->256<!-- /fact -->.
- Walks over all seven: <!-- fact:bridges.seven -->0<!-- /fact -->. Relate answers the townspeople's question.
- Why, as Euler argued: such a walk can have at most two land masses with an odd number of bridges, its start
  and its end. The third example counts them: the Kneiphof has <!-- fact:bridges.kneiphof -->5<!-- /fact --> and
  each of the other three has three.

The data was written by hand from the historical record (the source is named in `docs/data/konigsberg.json`);
the drawing is a diagram, not a map. The same graph is `demo/konigsberg.rl`.

### What the page showed about how a question is asked

These are measurements of single runs, not claims about Relate in general. Each can be repeated on the page
(pin two runs as A and B) or with the commands given.

- **The same question, different work.** "How many airports within three flights?" (example 5) and "how many
  paths within three flights?" walk the same pattern. On one laptop with the native binary, three runs each:
  about 13 ms for the airports and about 1.04 s for the paths. Relate's plan says why: for the airports the
  `Expand` operator reports `kernel.rung: frontier-nfa`; for the paths it reports `kernel.rung: walker` and
  `frontier_decline: path-count`. To repeat it:

  ```sh
  relate query -d demo/flights.rl --read-only --json "MATCH (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,3}(x:Airport) RETURN count(DISTINCT x) AS n"
  relate query -d demo/flights.rl --read-only --json "MATCH (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,3}(x:Airport) RETURN count(*) AS n"
  ```

- **Naming the path costs, even when it is only counted.** Examples 3 and 4 return the same number. In two runs
  of the browser check, example 4 took four times and seven times as long as example 3.
- **The index remedy changes the plan and, on this graph, not the time.** Apply on example 1 turns a label scan
  into an index seek. Five runs before and five after overlap. The page says so in a sentence it builds from
  the ten numbers; it would say the opposite if the numbers did.
- **Notices come with `PROFILE` and `EXPLAIN`.** A plain run of the same statement carried none, which is why
  the page profiles every run.

The recorded output behind these is in `spike/results/` and in `design/technical-design.md`, section 2.

## Setup and run

Needs Node 22 or later. Nothing else for the page; the command-line path needs Relate 1.5.0.

```sh
node tools/serve.mjs               # the page, at http://127.0.0.1:8080/
node tools/get-relate.mjs          # downloads the pinned Relate 1.5.0 binary into tools/bin and checks its SHA-256
```

`get-relate` prints the binary's path. Use it, or `relate` if you have 1.5.0 installed:

```sh
relate query -d demo/flights.rl --read-only --markdown --max-rows 0 < demo/queries/01-flights-from-zurich.cypher
```

The checks:

```sh
npm test                           # unit tests of the modules that need no browser
node tools/check-numbers.mjs       # every number in this file, and every example's answer, against the store
node tools/check-mcp.mjs           # Relate's MCP server on the store, asked as a client would
npm install                        # once: puppeteer-core, the only dependency, for the next line
node test/check-browser.mjs        # opens the page in headless Chrome or Edge and checks what a visitor sees
```

To rebuild the data file and the store from the source:

```sh
node data/fetch-openflights.mjs    # the two OpenFlights files at a pinned commit, hashes checked
node data/build-data.mjs           # docs/data/flights.json, the same bytes on every run
node data/build-store.mjs          # demo/flights.rl, counts read back and compared
node data/build-store.mjs --dataset konigsberg    # demo/konigsberg.rl, from docs/data/konigsberg.json
node tools/write-queries.mjs       # the example queries as files and their expected.json, from the page's examples
```

No key and no paid service is used anywhere. `.env.example` says so.

## Where the data lives

| Path | What |
|---|---|
| `demo/flights.rl` | the Relate store, one file of <!-- fact:store.megabytes -->8.8<!-- /fact --> MB |
| `demo/queries/` | the nine example queries, each with a comment that says what it returns, and `expected.json` |
| `demo/konigsberg.rl`, `demo/queries/konigsberg/` | the second store, four land masses and seven bridges, and its four example queries |
| `docs/data/flights.json` | the same graph as data for the page; its `meta` block counts what was kept and left out |
| `docs/data/flights.load.json` | the three fixed statements that fill a store from that data, in the browser and on the command line |
| `docs/` | the page: one HTML file, one stylesheet, plain ES modules in `docs/js/`, no build step |
| `docs/vendor/relate-wasm/` | Relate's WebAssembly package 1.5.0, vendored, so the page depends on no CDN |
| `data/` | the scripts that fetch the source and build the data file and the store |
| `tools/`, `test/` | the checks, the pinned-binary download, the static server |
| `design/technical-design.md` | the design, and the measurements it rests on |
| `spike/` | the measurement scripts and their recorded output |

## What works and what does not

**Works**, each covered by the browser check:

- The store fills in the tab, and the map draws each batch as Relate confirms it, then the whole graph as read
  back from the store.
- A statement runs as `EXPLAIN`, then `PROFILE`. Timings, plan, notices and rows are shown as Relate reports them.
- The matched paths light hop by hop: play, pause, step, replay, speed, fit, zoom, drag, a tooltip on each node.
  With reduced motion nothing travels.
- Pressing an airport on the map asks the first example's question from that airport. Two switches under the
  map: the view follows the hops, and the rabbit in the header hops along.
- Paths come from the result when it holds them; paths of one row that join end to start light as one journey. Otherwise the page derives a second statement, shows it, and
  runs it only if Relate's plan for it has read operators only.
- At most <!-- fact:cap -->15,000<!-- /fact --> paths are lit. Beyond that the page lights the first ones Relate
  produced and says they are not a sample.
- A statement that passes its time limit is stopped, and the store is filled again.
- Every run is kept; two runs side by side; Run 5 times; Apply and Remove for a remedy that is a statement.
- Two data sets, chosen in a picker: the flights on a map, and Königsberg as a diagram with its names.
- The address carries the question.

**Does not, or not yet:**

- "Paste your own script" is designed and not built. The page has two graphs: the flights and Königsberg.
- The sentences in plain words on a plan card cover how a pattern ran (`kernel.rung`) and why the frontier rung
  declined. Each is marked as the page's reading and links the Relate decision record it is read from. The
  other fields are shown as Relate names them, without a sentence.
- A statement with `UNION` is not lit. The statement the page derives comes from a scanner, not a parser: what
  it cannot handle it refuses, with the reason on the page.
- A statement that writes is run once and not lit by a second run.
- Shortest paths are by number of hops. Shortest by distance is not offered.

**Not tried:** Firefox, Safari, a phone, and a visible (not headless) browser window for frame times. The page
itself was run in Chrome only, on Windows and on Linux. The agent's way in was checked with a scripted client,
not yet with a coding agent.

## What was run

On 5 December 2026, one Windows 11 laptop, Node 22.22, Relate 1.5.0, headless Chrome 158:

```text
npm test                       38 tests, 38 pass
node tools/check-numbers.mjs   every mark in this file and nine example answers: 0 failed
node tools/check-mcp.mjs       6 passed, 0 failed
node test/check-browser.mjs    70 passed, 0 failed
```

On 6 December, after the header, the captions and Königsberg were added, on the same laptop:

```text
npm test                       39 tests, 39 pass
node tools/check-numbers.mjs   every mark in this file and thirteen example answers: 0 failed
node test/check-browser.mjs    86 passed, 0 failed
```

The same day `.github/workflows/judge-path.yml` ran on GitHub's runners: the unit tests, the numbers check and
the MCP check on Windows, Ubuntu 24.04 and macOS, and the browser check on Ubuntu. Every job passed. Its first
run had failed one browser check: the check assumed the dark colour scheme, which the runner's Chrome does not
start in. The check was corrected; the page was not changed.

The five scripts in `spike/` were run the same day; their output is in `spike/results/`.

## Data, licences and credits

- Airport and route data from [OpenFlights](https://openflights.org/data.php), made available under the Open
  Database License. `docs/data/flights.json` and `demo/flights.rl` are derived from it and are offered under the
  same licence. `THIRD-PARTY-NOTICES.md` says what was changed.
- The Königsberg data was written for this project and is under the repository's own licence.
- Relate and its WebAssembly package are Apache-2.0. This project is not affiliated with or endorsed by Neo4j.
- This repository's own code and text are under the Apache License 2.0 (`LICENSE`). The two data files named
  above are under the Open Database License, not under that one.

## How this was made

Built with an AI coding agent (Claude Code, model Claude Fable 5.2) directed by the repository's owner. The
agent measured Relate, wrote the design, the code, the checks and this text; the owner reviews it. No file was
copied from another project. Three approaches are carried over from the owner's earlier project Constellate: a
pinned Relate binary checked by hash, a store built by fixed statements with parameters, and a headless-browser
check of the page.
