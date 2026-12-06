<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/img/logo.png">
    <img src="docs/img/logo-on-light.png" alt="Three hops between four dots, and a rabbit leaping over them" width="260">
  </picture>
</p>

# Hop by Hop

**See what your path query actually did.**

A path query comes back slow, or empty, or with a number you cannot trust, and you cannot see what it did. So
you guess, change something and run it again. Hop by Hop runs the query on
[Relate](https://github.com/relatedb/relate) and shows what happened: the graph lights one hop at a time, and
Relate's own plan, timings and notices sit beside it.

What you get from it:

- **Why it was slow, in seconds.** The plan says, in plain words, which strategy Relate used and why.
- **What to change.** Relate's own remedies, and two ways of asking side by side.
- **What it saved, measured.** On this graph one changed line took a count from
  <!-- fact:top.pathsMs -->1,316<!-- /fact --> ms to <!-- fact:top.airportsMs -->14.1<!-- /fact --> ms
  ([the measurement](#what-the-page-showed-about-how-a-question-is-asked)).

It is for people who write path queries on Relate, and for people who build agents that write them.

**Run it** (needs Node 22 or later, and nothing else):

```sh
git clone https://github.com/joslat/hop-by-hop
cd hop-by-hop
node tools/serve.mjs
```

Then open <http://127.0.0.1:8080/>. The first example runs by itself.

**Or open it online:** <https://joslat.github.io/hop-by-hop/>. There it needs nothing installed: Relate's
WebAssembly build runs in the tab, with no key and no server.

> **Status, 6 December 2026.** The online link is not live yet: the repository is private until its owner
> publishes it. Until then, use the three lines above.

![The page after the first example: the map with seven hops lit from Zurich, the hop table, Relate's plan, timings and notices](docs/img/opening-example.png)

## Three ways in

1. **The browser.** The page above. Pick an example, press an airport on the map, or change the Cypher.
2. **The command line**, on the same graph as one file. Once: `node tools/get-relate.mjs` downloads the pinned
   Relate 1.5.0 binary and checks its hash. Then, in any shell:

   ```sh
   node tools/query.mjs demo/queries/01-flights-from-zurich.cypher
   node tools/query.mjs demo/queries/01-flights-from-zurich.cypher --profile
   ```

   The script prints the `relate query -d demo/flights.rl --read-only …` command it runs, so you can run
   Relate directly instead. With `--profile` it prints Relate's own plan table, times and notices.
3. **An agent**, over Relate's own MCP server on that file, read-only. After `node tools/get-relate.mjs`, a
   coding agent that reads the repository's `.mcp.json` gets Relate's two tools, `read_cypher` and `get_schema`.
   This was checked with a scripted client (`node tools/check-mcp.mjs`), not yet with a coding agent.

## For judges

| What is scored | Where to look | Time |
|---|---|---|
| Relate and connected context | Example 1 on the page: the paths light hop by hop, and everything in the Timings, Plan and Notices panels is Relate's own `PROFILE` output. The same graph is `demo/flights.rl` for the command line and for an agent | 1 minute |
| Functionality and completeness | Examples 1 to 9. Press Apply on the "Missing index" notice. Press an airport on the map. Copy link. To see a run stopped: set "Stop a run after" to 1 second and run `MATCH p = (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,3}(x:Airport) RETURN count(p) AS paths` | 3 minutes |
| Usefulness | Run example 2, then example 3. Under Runs, press A on one and B on the other: the same walk, counting airports against counting paths, with Relate's plan saying why the work differs. Then example 3 against example 4 | 2 minutes |
| Documentation and reproducibility | This file. `node tools/check-numbers.mjs` compares every marked number below with the stores. `.github/workflows/judge-path.yml` runs the checks on three operating systems | 2 minutes |
| Creativity | The run itself is on screen, on a map drawn only from the data. In the data-set picker, the seven bridges of Königsberg: Relate answers Euler's question | 1 minute |

## Use case

Someone writes a path query. It returns rows, or nothing, or takes long, and they cannot see what it did: how
far it walked, which hop multiplied the rows, whether an index was used. Relate reports all of this, as JSON in
the result of `PROFILE`. Few people read JSON plans.

The page draws it:

- **The run.** The matched paths light on the graph one hop at a time. A table beside the map says the same in
  numbers: relationships lit, nodes reached, nodes reached for the first time, paths ending, per hop.
- **Relate's report.** One card per plan operator with estimated and actual rows and its time. The card also
  says which of Relate's strategies ran the pattern, and why it did not use the faster one (the plan fields
  `kernel.rung` and `frontier_decline`), with a sentence in plain words. The parse, plan and execute times.
  Relate's notices: its warnings about a query, each with a suggested fix that Relate calls a remedy.
- **Two runs side by side.** Every run of a visit is kept. Put two next to each other and what differs is
  marked. A notice's remedy is applied in one click, with five runs before and five after.

Relate's own website has a playground with an editor and results as a graph, a table or JSON. This page does
not replace it. It adds the run on the graph, the plan beside it, and the comparison.

## How it uses Relate

![How it is built: the page and Relate's WebAssembly build in a browser tab; the same graph as a Relate file for the command line and an agent](docs/img/architecture.png)

- **Mode.** In memory in the browser (Relate's WebAssembly build, on a worker), and the same graph as a single
  `.rl` file in the repository.
- **Why these modes.** In memory in a tab means a reader needs nothing installed. The file lets anyone inspect
  the store, repeat every number here with the command line, and point an agent at it.
- **What the graph models.** Airports and the direct routes between them, from OpenFlights:
  `(:Airport)-[:ROUTE]->(:Airport)`, <!-- fact:airports -->7,698<!-- /fact --> airports and
  <!-- fact:routes -->36,906<!-- /fact --> routes. <!-- fact:airports.withRoute -->3,214<!-- /fact --> of the
  airports have a route. The routes are OpenFlights' record as of June 2014, not today's flights.
- **Where the relationships matter.** Every example is a walk over `ROUTE`. The answer to each depends on paths
  of more than one hop, and the page exists to show those paths.

### What is used

- **Relate 1.5.0 capabilities:** quantified path patterns such as `-[:ROUTE]->{1,3}`; `ANY SHORTEST`,
  `ALL SHORTEST` and `SHORTEST 1`; `PROFILE` and `EXPLAIN`; notices with remedies; the plan's account of how a
  pattern was run; `SHOW INDEXES`, `CREATE INDEX` and `DROP INDEX`; the WebAssembly package; the command line;
  the MCP server; a store in one `.rl` file.
- **Third-party tools and data:** Node 22 for the scripts and the local static server. `puppeteer-core` with an
  installed Chrome or Edge, for the browser check and the pictures only. GitHub Actions for the checks on three
  operating systems. OpenFlights for the data. Nothing else: the page itself has no dependency and no build step.
- **AI tools:** see [How this was made](#how-this-was-made).

## Setup and run

Needs Node 22 or later. The page needs nothing else. The command line and the agent need the Relate 1.5.0 binary.

The page:

```sh
node tools/serve.mjs               # serves docs/ at http://127.0.0.1:8080/ until you stop it
```

The command line, in a second terminal:

```sh
node tools/get-relate.mjs          # once: the pinned Relate 1.5.0 binary into tools/bin, SHA-256 checked
node tools/query.mjs demo/queries/01-flights-from-zurich.cypher
node tools/query.mjs demo/queries/konigsberg/02-all-seven.cypher --store demo/konigsberg.rl
node tools/query.mjs "MATCH (a:Airport) RETURN count(a) AS airports"
```

To use your own Relate 1.5.0 instead of the downloaded one, set `HOPBYHOP_RELATE` to its path in your shell.

The checks:

```sh
npm test                           # unit tests of the modules that need no browser
node tools/check-numbers.mjs       # every marked number in this file, and every example's answer, against the stores
node tools/check-mcp.mjs           # Relate's MCP server on the store, asked as a client would
npm install                        # once: puppeteer-core, the only dependency, for the next line
node test/check-browser.mjs        # opens the page in headless Chrome or Edge and checks what a visitor sees
```

To rebuild the data file and the stores from the source:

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
| `demo/queries/` | the example queries on it, each with a comment that says what it returns, and `expected.json` |
| `demo/konigsberg.rl`, `demo/queries/konigsberg/` | the second store and its example queries |
| `docs/data/flights.json` | the same graph as data for the page; its `meta` block counts what was kept and left out |
| `docs/data/flights.load.json` | the three fixed statements that fill a store from that data, in the browser and on the command line |
| `docs/` | the page: one HTML file, one stylesheet, plain ES modules in `docs/js/`, no build step |
| `docs/vendor/relate-wasm/` | Relate's WebAssembly package 1.5.0, vendored, so the page depends on no CDN |
| `data/` | the scripts that fetch the source and build the data file and the stores |
| `tools/`, `test/` | the checks, the pinned-binary download, the query runner, the static server |
| `design/technical-design.md` | the design, and the measurements it rests on. Where it and this file differ, this file says what is built |
| `spike/` | the measurement scripts and their recorded output |
| `video/` | the animated scenes of the demo video, as pages; `tools/render-video.mjs` and `tools/record-demo.mjs` film them and the page |

## What the examples show on this graph

Each number is a query on `demo/flights.rl`; the query files are in `demo/queries/`.

| # | Question | Answer on the store |
|---|---|---|
| 1 | Fewest flights from Zurich to every airport it can reach | <!-- fact:zrh.reachable -->3,166<!-- /fact --> airports (the table below) |
| 2 | How many airports are within two flights of Zurich? | <!-- fact:zrh.within2 -->1,555<!-- /fact --> |
| 3, 4 | The same walk, counting its paths | <!-- fact:zrh.paths2 -->11,880<!-- /fact --> paths |
| 5 | Within three flights | <!-- fact:zrh.within3 -->2,792<!-- /fact --> airports, over <!-- fact:zrh.paths3 -->856,757<!-- /fact --> paths |
| 6 | Every way to Sydney with the fewest flights | <!-- fact:zrh.sydney -->12<!-- /fact --> ways |
| 7 | Example 1 from Goroka, a small airport | <!-- fact:gka.hops -->9<!-- /fact --> hops to reach everything |
| 8 | Within three flights of Zurich, no leg over 800 km | <!-- fact:zrh.shortLegs -->337<!-- /fact --> airports |
| 9 | Round trips of exactly three flights from Zurich | <!-- fact:zrh.roundTrips -->5,234<!-- /fact --> |

Example 1, hop by hop:

| Flights | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|
| Airports | <!-- fact:zrh.flights1 -->137<!-- /fact --> | <!-- fact:zrh.flights2 -->1,418<!-- /fact --> | <!-- fact:zrh.flights3 -->1,237<!-- /fact --> | <!-- fact:zrh.flights4 -->300<!-- /fact --> | <!-- fact:zrh.flights5 -->56<!-- /fact --> | <!-- fact:zrh.flights6 -->16<!-- /fact --> | <!-- fact:zrh.flights7 -->2<!-- /fact --> |

One of the airports at two flights is Zurich itself, out and back. So the hop table's column "reached for the
first time" shows <!-- fact:zrh.firstAt2 -->1,417<!-- /fact --> at hop 2, one fewer than the answer.

### A second, tiny graph: the seven bridges of Königsberg

![The four land masses of Königsberg and the seven bridges, drawn by the page as a diagram](docs/img/konigsberg.png)

The page's data-set picker has a second graph: the <!-- fact:bridges.lands -->4<!-- /fact --> land masses of
Königsberg and the <!-- fact:bridges.bridges -->7<!-- /fact --> bridges between them, as in the problem Euler
settled in the 1730s. It is small enough to see every hop. Its point is a rule of Cypher: a path never uses the
same relationship twice, which is exactly "cross each bridge only once".

- Walks over six bridges, each only once: <!-- fact:bridges.six -->256<!-- /fact -->.
- Walks over all seven: <!-- fact:bridges.seven -->0<!-- /fact -->. Relate answers the townspeople's question.
- Why, as Euler argued: such a walk can have at most two land masses with an odd number of bridges, its start
  and its end. Here all <!-- fact:bridges.oddLands -->4<!-- /fact --> have an odd number; the Kneiphof has
  <!-- fact:bridges.kneiphof -->5<!-- /fact -->.

The data was written by hand from the historical record (the source is named in `docs/data/konigsberg.json`);
the drawing is a diagram, not a map. The same graph is `demo/konigsberg.rl`.

### What the page showed about how a question is asked

These are measurements of single runs on one laptop, not claims about Relate in general. Each can be repeated
on the page (pin two runs as A and B) or with the commands given. The timings below are the medians of five
runs with the native binary, recorded in `spike/results/06-two-ways.json` by `node spike/06-two-ways.mjs`.

- **The same pattern, different work.** "How many airports within three flights?" and "how many paths within
  three flights?" walk the same pattern. Counting the airports took <!-- fact:ways.airportsMs -->14.1<!-- /fact --> ms;
  counting the paths took <!-- fact:ways.pathsMs -->1,316<!-- /fact --> ms, about
  <!-- fact:ways.times -->93<!-- /fact --> times as long. Relate's plan says why. For the airports the `Expand`
  operator ran as a frontier sweep; for the paths it ran path by path, because a count of paths was asked for.
  The page shows these as `kernel.rung` and `frontier_decline`; the command line prints them as
  `[kernel frontier-nfa]`, and as `[kernel walker] [frontier-declined path-count]`. To repeat it:

  ```sh
  node tools/query.mjs --profile "MATCH (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,3}(x:Airport) RETURN count(DISTINCT x) AS n"
  node tools/query.mjs --profile "MATCH (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,3}(x:Airport) RETURN count(*) AS n"
  ```

- **Binding the path to a variable is slower, even if you only count.** Examples 3 and 4 return the same
  number. Example 4, which writes `MATCH p = …`, took <!-- fact:named.times -->5.9<!-- /fact --> times as long.
- **The index remedy changes the plan and, on this graph, not the time.** Apply on example 1 turns a scan of
  all airports into an index lookup. Five runs before and five after overlap. The page's verdict is computed
  from the ten timings, not written in advance.
- **Notices come with `PROFILE` and `EXPLAIN`.** A plain run of the same statement carried none, which is why
  the page profiles every run.
- **A shortest path with a filter on each leg and no upper bound ended the command-line process.**
  `SHORTEST 1 (…)-[r:ROUTE WHERE r.km < 6000]->+(…)` stopped with "thread 'relate-query' has overflowed its
  stack" and no answer. With `{1,3}` in place of `+` it answered. Both statements and what came back are in the
  recorded file. In the browser the same statement stops Relate's engine with "Maximum call stack size
  exceeded"; the page says so, starts the engine again and fills the store again, and the browser check covers
  that. This is offered to the Relate team as a report, with the store to repeat it on.

## What works and what does not

**Works**, each covered by the browser check unless it says otherwise:

- The store fills in the tab, and the map draws each batch as Relate confirms it, then the whole graph as read
  back from the store.
- A statement runs as `EXPLAIN`, then `PROFILE`. Timings, plan, notices and rows are shown as Relate reports
  them. "Explain only" shows the plan without running.
- The matched paths light hop by hop: play, step, replay, fit, and a tooltip on each node. Pause, speed, zoom
  and drag are there and are not in the browser check. With reduced motion nothing travels.
- Pressing an airport on the map asks the first example's question from that airport. Two switches under the
  map: the view follows the hops, and the rabbit in the header hops along.
- If the result contains paths, those are lit; paths in one row that join end to start light as one journey.
  Otherwise the page writes a second, read-only query to fetch the paths, shows it, and runs it. Typing
  `office hops` in the statement box runs a trip of four such legs.
- At most <!-- fact:cap -->15,000<!-- /fact --> paths are lit. Beyond that the page lights the first ones Relate
  produced and says they are not a sample.
- A statement that passes its time limit ("Stop a run after") is stopped, and the store is filled again.
- Every run of a visit is kept; two runs side by side; Run 5 times; Apply and Remove for a remedy that is a
  statement.
- Two data sets, chosen in a picker: the flights on a map, and Königsberg as a diagram with its names.
- When a run lights nothing, the map says why in words.
- Copy link gives an address that reopens the same data set and query and runs it.

**Does not, or not yet:**

- "Paste your own script" is designed and not built. The page has two graphs: the flights and Königsberg.
- The sentences in plain words on a plan card cover which strategy ran a pattern and why the faster one was
  declined. Each is marked as the page's reading and links the Relate decision record it is read from. The
  other fields are shown as Relate names them, without a sentence.
- A statement with `UNION` or with a `CALL { }` subquery is not lit. The second query comes from a scanner, not
  a parser: what it cannot handle it refuses, with the reason on the page.
- A statement that writes is run once, is not repeated, and is not lit by a second run.
- Shortest paths are by number of hops. Shortest by distance is not offered.

**Not tried:** the page served by GitHub Pages (it is not published yet), Firefox, Safari, a phone, and a
visible (not headless) browser window for frame times. The agent's way in was checked with a scripted client,
not yet with a coding agent.

## What was run

On 6 December 2026, one Windows 11 laptop, Node 22.22, Relate 1.5.0, after the last change to the page. The
last line each command printed:

```text
npm test                                  # tests 46, # pass 46, # fail 0
node tools/check-numbers.mjs              49 passed, 0 failed
node tools/check-mcp.mjs                  6 passed, 0 failed
node test/check-browser.mjs               96 passed, 0 failed     (headless Chrome 158)
node test/check-browser.mjs --chrome …    96 passed, 0 failed     (headless Microsoft Edge 158)
```

Also run that day: `node spike/06-two-ways.mjs` (its output is `spike/results/06-two-ways.json`), and
`node tools/make-images.mjs`, which opens the page and photographs it for the pictures in this file.

On 5 December `.github/workflows/judge-path.yml` ran on GitHub's runners: the unit tests, the numbers check
and the MCP check on Windows, Ubuntu 24.04 and macOS, and the browser check on Ubuntu. Every job passed on its
second run. Its first run had failed one browser check: the check assumed the dark colour scheme, which the
runner's Chrome does not start in. The check was corrected; the page was not changed. The workflow now runs
only when started by hand, and it has not been run on the changes of 6 December. A link to a run is not given
here while the repository is private.

The first five scripts in `spike/` were run on 5 December; their output is in `spike/results/`.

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
agent measured Relate, wrote the design, the code, the checks, the pictures and this text; the owner reviews it.
No file was copied from another project. Three approaches are carried over from the owner's earlier project
Constellate: a pinned Relate binary checked by hash, a store built by fixed statements with parameters, and a
headless-browser check of the page.
