// Spike 1: does the flights data load quickly, and what do Relate's envelopes look like?
//   node spike/01-load-and-shapes.mjs
import { engine, run, must, loadFlights, brief, renderResult } from './lib.mjs';

const db = engine();
const t0 = performance.now();
const { times } = loadFlights(db);
console.log('LOAD times ms', JSON.stringify(times), 'total', (performance.now() - t0).toFixed(0));
console.log('COUNTS', JSON.stringify(must(db, 'MATCH (a:Airport) RETURN count(a) AS airports').rows), JSON.stringify(must(db, 'MATCH ()-[r:ROUTE]->() RETURN count(r) AS routes').rows));

const show = (title, env, max = 1800) => { console.log(`\n=== ${title}`); console.log(JSON.stringify(brief(env))); const s = JSON.stringify(env, (k, v) => (k.startsWith('_') ? undefined : v), 1); console.log(s.length > max ? s.slice(0, max) + `\n... (${s.length} chars)` : s); };

// A. The whole envelope of a tiny statement: every field name.
show('A. envelope of RETURN 1', run(db, 'RETURN 1 AS n'), 3000);

// B. Missing index: the notice and its remedy.
show('B. lookup by iata, no index', run(db, "MATCH (a:Airport {iata: 'ZRH'}) RETURN a.name AS name, a.city AS city"), 4000);

// C. PROFILE of the same: where does the plan sit, do operators carry an id the notice points at?
show('C. PROFILE lookup by iata', run(db, "PROFILE MATCH (a:Airport {iata: 'ZRH'}) RETURN a.name AS name"), 6000);

// D. How a node, a relationship and a path arrive in rows; column types.
show('D. node, relationship, path values', run(db, "MATCH p = (a:Airport {iata: 'ZRH'})-[r:ROUTE]->(b:Airport {iata: 'GVA'}) RETURN a, r, p, id(a) AS ida, elementId(a) AS eida, id(r) AS idr, elementId(r) AS eidr, length(p) AS len"), 6000);

// E. EXPLAIN of a quantified path: estimates without running.
show('E. EXPLAIN {1,3} count', run(db, "EXPLAIN MATCH p = (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,3}(x:Airport) RETURN count(p) AS paths"), 6000);

// F. renderResult on a small script.
const envs = db.executeScript("MATCH (a:Airport {iata: 'ZRH'})-[r:ROUTE]->(b:Airport) RETURN a, r, b LIMIT 2; RETURN 1 AS one", null);
const view = JSON.parse(renderResult(envs));
console.log('\n=== F. renderResult keys', Object.keys(view), 'kind', view.kind);
console.log(JSON.stringify(view, null, 1).slice(0, 2500));
