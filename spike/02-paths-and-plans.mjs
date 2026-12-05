// Spike 2: the two risky things. Can a quantified path over the flights graph be profiled and its plan read?
// What does a path walk cost, and how does the way the question is written change it?
// Every statement runs on a worker thread with a time limit (see host.mjs).
//   node spike/02-paths-and-plans.mjs
import { Host, probe } from './host.mjs';

const host = new Host();
await host.start();
console.log(`store filled on the worker in ${host.loadMs.toFixed(0)} ms\n`);
const p = (title, statement, o) => probe(host, title, statement, o);
const Z = "(:Airport {iata: 'ZRH'})";
const G = "(:Airport {iata: 'GKA'})";

console.log('--- a. counting paths with a path variable, by bound (Zurich has 137 routes out)');
await p('PROFILE ZRH {1,1} count(p)', `PROFILE MATCH p = ${Z}-[:ROUTE]->{1,1}(x:Airport) RETURN count(p) AS paths`);
await p('PROFILE ZRH {1,2} count(p)', `PROFILE MATCH p = ${Z}-[:ROUTE]->{1,2}(x:Airport) RETURN count(p) AS paths`);
await p('plain   ZRH {1,2} count(p)', `MATCH p = ${Z}-[:ROUTE]->{1,2}(x:Airport) RETURN count(p) AS paths`);

console.log('\n--- b. the same walk without a path variable');
await p('PROFILE ZRH {1,2} count(*)', `PROFILE MATCH ${Z}-[:ROUTE]->{1,2}(x:Airport) RETURN count(*) AS paths`);
await p('PROFILE ZRH {1,2} count(DISTINCT x)', `PROFILE MATCH ${Z}-[:ROUTE]->{1,2}(x:Airport) RETURN count(DISTINCT x) AS airports`);
await p('PROFILE ZRH {1,3} count(DISTINCT x)', `PROFILE MATCH ${Z}-[:ROUTE]->{1,3}(x:Airport) RETURN count(DISTINCT x) AS airports`);
await p('PROFILE ZRH {1,3} DISTINCT x.iata', `PROFILE MATCH ${Z}-[:ROUTE]->{1,3}(x:Airport) RETURN DISTINCT x.iata AS airport`);
await p('PROFILE ZRH {1,3} count(*)', `PROFILE MATCH ${Z}-[:ROUTE]->{1,3}(x:Airport) RETURN count(*) AS paths`, { limit: 30000 });
await p('PROFILE ZRH {1,4} count(DISTINCT x)', `PROFILE MATCH ${Z}-[:ROUTE]->{1,4}(x:Airport) RETURN count(DISTINCT x) AS airports`, { limit: 30000 });
await p('PROFILE ZRH + count(DISTINCT x)  (unbounded)', `PROFILE MATCH ${Z}-[:ROUTE]->+(x:Airport) RETURN count(DISTINCT x) AS airports`, { limit: 30000 });

console.log('\n--- c. a small start: Goroka has 4 routes out');
await p('PROFILE GKA {1,3} count(p)', `PROFILE MATCH p = ${G}-[:ROUTE]->{1,3}(x:Airport) RETURN count(p) AS paths`);
await p('PROFILE GKA {1,3} length(p), count(*)', `PROFILE MATCH p = ${G}-[:ROUTE]->{1,3}(x:Airport) RETURN length(p) AS hops, count(*) AS paths ORDER BY hops`, { show: 5 });
await p('PROFILE GKA {1,4} count(p)', `PROFILE MATCH p = ${G}-[:ROUTE]->{1,4}(x:Airport) RETURN count(p) AS paths`, { limit: 30000 });

console.log('\n--- d. what the lighting needs: the relationships at each hop position');
const light = (start, bound) => `MATCH p = ${start}-[:ROUTE]->${bound}(x:Airport) UNWIND range(0, length(p) - 1) AS i WITH i, relationships(p)[i] AS r RETURN i + 1 AS hop, count(*) AS traversals, collect(DISTINCT id(r)) AS rels ORDER BY hop`;
for (const [name, start, bound] of [['ZRH {1,2}', Z, '{1,2}'], ['GKA {1,3}', G, '{1,3}']]) {
  const env = await p(`lighting ${name}: per hop, distinct rel ids`, light(start, bound));
  env.rows?.forEach((r) => console.log('        ' + JSON.stringify({ hop: r.hop, traversals: r.traversals, distinctRels: r.rels.length })));
}
await p('lighting ZRH {1,2}: rel ids of each path', `MATCH p = ${Z}-[:ROUTE]->{1,2}(x:Airport) RETURN [r IN relationships(p) | id(r)] AS rels`);
await p('lighting GKA {1,3}: rel ids of each path', `MATCH p = ${G}-[:ROUTE]->{1,3}(x:Airport) RETURN [r IN relationships(p) | id(r)] AS rels`);
await p('ZRH {1,2}: RETURN p (whole paths)', `MATCH p = ${Z}-[:ROUTE]->{1,2}(x:Airport) RETURN p`);
await p('ZRH {1,2}: RETURN p LIMIT 100', `PROFILE MATCH p = ${Z}-[:ROUTE]->{1,2}(x:Airport) RETURN p LIMIT 100`);

console.log('\n--- e. shortest paths');
await p('PROFILE SHORTEST 1 ZRH to SYD', "PROFILE MATCH p = SHORTEST 1 (a:Airport {iata: 'ZRH'})-[:ROUTE]->+(b:Airport {iata: 'SYD'}) RETURN [n IN nodes(p) | n.iata] AS via, length(p) AS flights");
await p('PROFILE SHORTEST 1 ZRH to GKA', "PROFILE MATCH p = SHORTEST 1 (a:Airport {iata: 'ZRH'})-[:ROUTE]->+(b:Airport {iata: 'GKA'}) RETURN [n IN nodes(p) | n.iata] AS via, length(p) AS flights");
await p('PROFILE ALL SHORTEST ZRH to SYD', "PROFILE MATCH p = ALL SHORTEST (a:Airport {iata: 'ZRH'})-[:ROUTE]->+(b:Airport {iata: 'SYD'}) RETURN count(p) AS paths, min(length(p)) AS flights");
await p('PROFILE ALL SHORTEST ZRH to SYD, rel ids', "PROFILE MATCH p = ALL SHORTEST (a:Airport {iata: 'ZRH'})-[:ROUTE]->+(b:Airport {iata: 'SYD'}) RETURN [n IN nodes(p) | n.iata] AS via", { show: 4 });
await p('PROFILE shortestPath() ZRH to SYD', "PROFILE MATCH p = shortestPath((a:Airport {iata: 'ZRH'})-[:ROUTE*]->(b:Airport {iata: 'SYD'})) RETURN length(p) AS flights");
await p('PROFILE SHORTEST 3 ZRH to SYD', "PROFILE MATCH p = SHORTEST 3 (a:Airport {iata: 'ZRH'})-[:ROUTE]->+(b:Airport {iata: 'SYD'}) RETURN [n IN nodes(p) | n.iata] AS via", { show: 4 });

console.log('\n--- f. a predicate inside the quantified pattern');
await p('PROFILE ZRH {1,3} legs under 400 km, count(p)', `PROFILE MATCH p = ${Z}(()-[r:ROUTE WHERE r.km < 400]->()){1,3}(x:Airport) RETURN count(p) AS paths`);
await p('PROFILE ZRH {1,3} legs under 400 km (short form)', `PROFILE MATCH p = ${Z}-[r:ROUTE WHERE r.km < 400]->{1,3}(x:Airport) RETURN count(p) AS paths`);

console.log('\n--- g. explained only: an unbounded pattern, and a wide bound');
await p('EXPLAIN ZRH + count(p)', `EXPLAIN MATCH p = ${Z}-[:ROUTE]->+(x:Airport) RETURN count(p) AS paths`);
await p('EXPLAIN ZRH {1,4} count(p)', `EXPLAIN MATCH p = ${Z}-[:ROUTE]->{1,4}(x:Airport) RETURN count(p) AS paths`);

console.log('\n--- h. a statement inside a subquery');
await p('CALL () { ... RETURN p } RETURN count(*)', `CALL () { MATCH p = ${G}-[:ROUTE]->{1,2}(x:Airport) RETURN p } RETURN count(*) AS n`);
await p('CALL { ... RETURN p } RETURN count(*)', `CALL { MATCH p = ${G}-[:ROUTE]->{1,2}(x:Airport) RETURN p } RETURN count(*) AS n`);

console.log('\n--- i. reading the whole graph back for the drawing');
await p('all nodes: id, labels, properties', 'MATCH (n) RETURN id(n) AS id, labels(n) AS labels, properties(n) AS p');
await p('all relationships: id, start, end, type', 'MATCH (a)-[r]->(b) RETURN id(r) AS id, id(a) AS s, id(b) AS e, type(r) AS t');
await p('all relationships, as relationships', 'MATCH ()-[r]->() RETURN r');

console.log('\n--- j. a notice on a deeper operator');
await p('PROFILE lookup, two hops, filter on the far end', "PROFILE MATCH (a:Airport {iata: 'ZRH'})-[:ROUTE]->(b:Airport)-[:ROUTE]->(c:Airport {country: 'Japan'}) RETURN b.iata AS via, c.iata AS to ORDER BY via LIMIT 5", { show: 5 });

console.log('\n--- k. errors');
for (const q of ['MATCH (a:Airport RETURN a', 'MATCH (a:Airport) RETURN b', 'RETURN 1/0', 'MATCH p = (a)-[:ROUTE]->{1,600}(b) RETURN count(p)', 'FOO']) { const env = await host.run(q); console.log(`   ${q}\n      -> ${JSON.stringify(env.error)}${env.notifications?.length ? '  notices=' + JSON.stringify(env.notifications) : ''}`); }

console.log('\n--- l. what the store says about itself');
for (const q of ['SHOW INDEXES', 'CALL db.labels()', 'CALL db.relationshipTypes()', 'CALL db.propertyKeys()', 'SHOW SETTINGS', 'CALL dbms.components()']) { const env = await host.run(q); console.log(`   ${q} -> ${env.error ? 'ERROR ' + JSON.stringify(env.error).slice(0, 200) : JSON.stringify(env.rows).slice(0, 600)}`); }

console.log('\n--- m. apply the remedy, run again');
const q = `PROFILE MATCH p = ${Z}-[:ROUTE]->{1,2}(x:Airport) RETURN count(p) AS paths`;
const before = await p('before the index', q);
const remedy = before.notifications[0].remedy;
const applied = await host.run(remedy);
console.log(`   applied: ${remedy} -> ${JSON.stringify({ error: applied.error, indexes_added: applied.stats?.indexes_added, elapsed_ms: applied.elapsed_ms })}`);
await p('after the index, first run', q);
await p('after the index, second run', q);
await p('lookup alone, after the index', "PROFILE MATCH (a:Airport {iata: 'ZRH'}) RETURN a.name AS name");
console.log('   SHOW INDEXES -> ' + JSON.stringify((await host.run('SHOW INDEXES')).rows).slice(0, 900));

console.log('\n--- n. the limit: a walk that does not end in time');
await p('ZRH {1,3} count(p), limit 15 s', `MATCH p = ${Z}-[:ROUTE]->{1,3}(x:Airport) RETURN count(p) AS paths`, { limit: 15000 });
await p('first statement after the stop', 'MATCH (a:Airport) RETURN count(a) AS airports');
console.log(`   store filled again in ${host.loadMs.toFixed(0)} ms`);
await host.stop();
