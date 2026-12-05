// Captures real envelopes from Relate's WebAssembly build for the unit tests: test/fixtures/plans.json.
//
//   node test/fixtures/make-plans.mjs
//
// Run it again after changing Relate's version. Times in the file are of the run that wrote it.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { engine, loadFlights, run, root } from '../../spike/lib.mjs';

const db = engine();
loadFlights(db);
const keep = (env) => ({ columns: env.columns, columnTypes: env.columnTypes, rows: env.rows.slice(0, 10), notifications: env.notifications, plan: env.plan, error: env.error });
const Z = "(:Airport {iata: 'ZRH'})";
const out = {};
out.opening = keep(run(db, `PROFILE MATCH p = ANY SHORTEST ${Z}-[:ROUTE]->+(x:Airport) RETURN length(p) AS flights, count(*) AS airports ORDER BY flights`));
out.openingExplained = keep(run(db, `EXPLAIN MATCH p = ANY SHORTEST ${Z}-[:ROUTE]->+(x:Airport) RETURN length(p) AS flights, count(*) AS airports ORDER BY flights`));
out.frontier = keep(run(db, `PROFILE MATCH ${Z}-[:ROUTE]->{1,3}(x:Airport) RETURN count(DISTINCT x) AS airports`));
out.walker = keep(run(db, `PROFILE MATCH ${Z}-[:ROUTE]->{1,2}(x:Airport) RETURN count(*) AS paths`));
out.twoNotices = keep(run(db, `PROFILE MATCH ${Z}-[:ROUTE]->{1,2}(x:Airport) WITH DISTINCT x MATCH (y:Airport {city: x.city}) WHERE y <> x RETURN count(*) AS n`));
out.union = keep(run(db, `PROFILE MATCH ${Z}-[:ROUTE]->(b) RETURN b.country AS country LIMIT 2 UNION MATCH (:Airport {iata: 'GVA'})-[:ROUTE]->(b) RETURN b.country AS country LIMIT 2`));
out.createExplained = keep(run(db, 'EXPLAIN CREATE (:Scratch {n: 1})'));
out.indexExplained = keep(run(db, 'EXPLAIN CREATE INDEX relate_Airport__iata FOR (n:Airport) ON (n.iata)'));
run(db, 'CREATE INDEX relate_Airport__iata FOR (n:Airport) ON (n.iata)');
out.fused = keep(run(db, `PROFILE MATCH p = ${Z}-[:ROUTE]->{1,2}(x:Airport) RETURN count(p) AS paths`));
for (const [name, env] of Object.entries(out)) if (env.error) throw new Error(`${name}: ${env.error}`);
const file = path.join(root, 'test/fixtures/plans.json');
writeFileSync(file, JSON.stringify(out, null, 1) + '\n');
console.log(`wrote ${path.relative(root, file)}: ${Object.keys(out).join(', ')}`);
