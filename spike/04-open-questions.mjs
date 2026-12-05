// Spike 4: the questions spikes 2 and 3 left open.
//   node spike/04-open-questions.mjs
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Host, probe } from './host.mjs';
import { root, rowsOf } from './lib.mjs';

const host = new Host();
await host.start();
const p = (title, statement, o) => probe(host, title, statement, o);
const Z = "(:Airport {iata: 'ZRH'})";
const times = async (title, statement, n, params) => { const list = []; let last; for (let i = 0; i < n; i++) { last = await host.run(statement, params, 60000); if (last.stopped || last.error) { console.log(`   ${title}: ${last.stopped ? 'STOPPED' : last.error}`); return last; } list.push(+last.execute_ms.toFixed(2)); } console.log(`   ${title}: execute_ms of ${n} runs: ${list.join(', ')}`); return last; };

console.log('--- a. the lens: what each form costs on the 11,880 paths of ZRH {1,2}');
const pat = `${Z}-[:ROUTE]->{1,2}(x:Airport)`;
await times('relationship ids only', `MATCH hop_path = ${pat} RETURN [r IN relationships(hop_path) | id(r)] AS rels LIMIT 15001`, 4);
await times('relationship ids and the id of the first node', `MATCH hop_path = ${pat} RETURN id(nodes(hop_path)[0]) AS start, [r IN relationships(hop_path) | id(r)] AS rels LIMIT 15001`, 4);
await times('relationship ids and every node id', `MATCH hop_path = ${pat} RETURN [r IN relationships(hop_path) | id(r)] AS rels, [n IN nodes(hop_path) | id(n)] AS nodes LIMIT 15001`, 4);
await times('the path itself (RETURN hop_path)', `MATCH hop_path = ${pat} RETURN hop_path LIMIT 15001`, 3);
const e = await host.run(`MATCH hop_path = ${pat} RETURN id(nodes(hop_path)[0]) AS start, [r IN relationships(hop_path) | id(r)] AS rels LIMIT 15001`);
console.log(`   json of the second form: ${e._bytes} B, ${e.rows.length} rows; first row ${JSON.stringify(e.rows[0])}`);
await p('a pattern written backwards: path order and rel direction', "MATCH hop_path = (g:Airport {iata: 'GVA'})<-[:ROUTE]-(z:Airport {iata: 'ZRH'}) RETURN id(nodes(hop_path)[0]) AS start, id(g) AS gva, id(z) AS zrh, [r IN relationships(hop_path) | [id(startNode(r)), id(endNode(r))]] AS ends");

console.log('\n--- b. does an index change the time when a lookup is repeated 6,072 times?');
const data = JSON.parse(readFileSync(path.join(root, 'docs/data/flights.json'), 'utf8'));
const codes = rowsOf(data.airports).map((a) => a.iata).filter(Boolean);
const batch = 'UNWIND $codes AS code MATCH (a:Airport {iata: code}) RETURN count(a) AS found';
const before = await times(`before: ${codes.length} lookups by iata`, 'PROFILE ' + batch, 4, { codes });
console.log('   notices: ' + (before.notifications || []).map((n) => `${n.title} @${n.operator_id}: ${n.remedy}`).join(' | '));
const remedy = (before.notifications || []).map((n) => n.remedy).find((r) => /^CREATE INDEX/.test(r));
if (remedy) { const a = await host.run(remedy); console.log(`   applied ${remedy}: indexes_added=${a.stats.indexes_added}`); }
const after = await times(`after:  ${codes.length} lookups by iata`, 'PROFILE ' + batch, 4, { codes });
console.log('   plan after: ' + JSON.stringify({ op: after.plan.root.children[0]?.operator, details: after.plan.root.children[0]?.details, rows: after.rows }));
await host.run('DROP INDEX relate_Airport__iata');

console.log('\n--- c. the route load with and without the index on Airport.id (first 3,000 routes, into a scratch label)');
const routes = rowsOf(data.routes).slice(0, 3000);
await host.run('UNWIND $rows AS r CREATE (:Tmp {id: r.id})', { rows: rowsOf(data.airports).map((a) => ({ id: a.id })) });
const noIndex = await host.run('UNWIND $rows AS r MATCH (a:Tmp {id: r.src}) MATCH (b:Tmp {id: r.dst}) CREATE (a)-[:TMP]->(b)', { rows: routes }, 120000);
console.log(`   without an index on :Tmp(id): ${noIndex.stopped ? 'STOPPED' : noIndex.execute_ms.toFixed(0) + ' ms, relationships_created=' + noIndex.stats.relationships_created}`);
await host.run('MATCH (:Tmp)-[r:TMP]->() DELETE r');
await host.run('CREATE INDEX tmp_id FOR (t:Tmp) ON (t.id)');
const withIndex = await host.run('UNWIND $rows AS r MATCH (a:Tmp {id: r.src}) MATCH (b:Tmp {id: r.dst}) CREATE (a)-[:TMP]->(b)', { rows: routes }, 120000);
console.log(`   with the index:                 ${withIndex.execute_ms.toFixed(0)} ms, relationships_created=${withIndex.stats.relationships_created}`);
await host.run('MATCH (t:Tmp) DETACH DELETE t'); await host.run('DROP INDEX tmp_id');
console.log('   store after the clean-up: ' + JSON.stringify((await host.run('MATCH (n) RETURN labels(n)[0] AS label, count(*) AS n')).rows) + ' indexes ' + (await host.run('SHOW INDEXES')).rows.map((r) => r.name).join(','));

console.log('\n--- d. a shortest path with a predicate on each leg');
await p('SHORTEST 1 ZRH to IST, legs under 1,500 km, bound {1,6}', "PROFILE MATCH p = SHORTEST 1 (a:Airport {iata: 'ZRH'})-[r:ROUTE WHERE r.km < 1500]->{1,6}(b:Airport {iata: 'IST'}) RETURN [n IN nodes(p) | n.iata] AS via", { limit: 20000 });
await p('SHORTEST 1 ZRH to SYD, legs under 6,000 km, unbounded', "PROFILE MATCH p = SHORTEST 1 (a:Airport {iata: 'ZRH'})-[r:ROUTE WHERE r.km < 6000]->+(b:Airport {iata: 'SYD'}) RETURN [n IN nodes(p) | n.iata] AS via", { limit: 20000 });
await p('SHORTEST 1 ZRH to IST, legs under 1,500 km, long form', "PROFILE MATCH p = SHORTEST 1 (a:Airport {iata: 'ZRH'}) (()-[r:ROUTE]->() WHERE r.km < 1500)+ (b:Airport {iata: 'IST'}) RETURN [n IN nodes(p) | n.iata] AS via", { limit: 20000 });

console.log('\n--- e. candidates for the examples (each as the page would run it)');
for (const q of [
  "MATCH (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,2}(x:Airport) RETURN count(DISTINCT x) AS airports",
  "MATCH (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,2}(x:Airport) RETURN count(*) AS paths",
  "MATCH p = (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,2}(x:Airport) RETURN count(p) AS paths",
  "MATCH (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,3}(x:Airport) RETURN count(DISTINCT x) AS airports",
  "MATCH (:Airport {iata: 'ZRH'})-[:ROUTE]->+(x:Airport) RETURN count(DISTINCT x) AS airports",
  "MATCH (a:Airport) WHERE (a)-[:ROUTE]-() RETURN count(a) AS airportsWithARoute",
  "MATCH p = ALL SHORTEST (:Airport {iata: 'ZRH'})-[:ROUTE]->+(:Airport {iata: 'SYD'}) RETURN count(p) AS ways, min(length(p)) AS flights",
  "MATCH p = SHORTEST 1 (:Airport {iata: 'GKA'})-[:ROUTE]->+(:Airport {iata: 'ZRH'}) RETURN [n IN nodes(p) | n.iata] AS via, length(p) AS flights",
  "MATCH (:Airport {iata: 'GKA'})-[:ROUTE]->{1,3}(x:Airport) RETURN count(DISTINCT x) AS airports",
  "MATCH p = (z:Airport {iata: 'ZRH'})-[:ROUTE]->{3}(z) RETURN count(p) AS roundTrips",
  "MATCH (z:Airport {iata: 'ZRH'})-[r:ROUTE WHERE r.km < 800]->{1,3}(x:Airport) RETURN count(DISTINCT x) AS airports",
  "MATCH p = (z:Airport {iata: 'ZRH'})-[r:ROUTE WHERE r.km < 800]->{1,3}(x:Airport) RETURN count(p) AS paths",
]) await p(q.slice(0, 54), 'PROFILE ' + q, { limit: 30000 });
await host.stop();
