// Spike 3: the lighting statement with a cap, a remedy that changes the time, how much timings vary from run to
// run, and which operators the plans of ordinary statements contain.
//   node spike/03-lighting-remedy-operators.mjs
import { Host, probe, outline } from './host.mjs';
import { engine, loadFlights, renderResult } from './lib.mjs';

const host = new Host();
await host.start();
const p = (title, statement, o) => probe(host, title, statement, o);
const Z = "(:Airport {iata: 'ZRH'})";

console.log('--- a. the lighting statement with a cap: relationship and node ids of each path, first 20,001 paths');
const lens = (pattern, cap) => `MATCH hop_path = ${pattern} RETURN [r IN relationships(hop_path) | id(r)] AS rels, [n IN nodes(hop_path) | id(n)] AS nodes LIMIT ${cap}`;
for (const [name, pattern] of [['GKA {1,3}', "(:Airport {iata: 'GKA'})-[:ROUTE]->{1,3}(x:Airport)"], ['ZRH {1,2}', `${Z}-[:ROUTE]->{1,2}(x:Airport)`], ['ZRH {1,3}', `${Z}-[:ROUTE]->{1,3}(x:Airport)`], ['ZRH {1,4}', `${Z}-[:ROUTE]->{1,4}(x:Airport)`]]) {
  const env = await p(`lens ${name} LIMIT 20001`, lens(pattern, 20001));
  if (env.rows) {
    const byLen = {}; const perHop = [];
    for (const r of env.rows) { byLen[r.rels.length] = (byLen[r.rels.length] || 0) + 1; r.rels.forEach((id, i) => (perHop[i] ??= new Set()).add(id)); }
    console.log(`        paths by length ${JSON.stringify(byLen)}; distinct relationships per hop ${JSON.stringify(perHop.map((s) => s.size))}`);
  }
}

console.log('\n--- b. a remedy that should change the time: a lookup repeated for every row');
const many = `PROFILE MATCH ${Z}-[:ROUTE]->{1,2}(x:Airport) WITH DISTINCT x MATCH (y:Airport {city: x.city}) WHERE y <> x AND y.country = x.country RETURN x.city AS city, x.country AS country, count(DISTINCT y) + 1 AS airports ORDER BY airports DESC, city LIMIT 5`;
const b1 = await p('before: other airports in the same city', many, { show: 5 });
const times = async (title, statement, n) => { const list = []; for (let i = 0; i < n; i++) { const e = await host.run(statement); list.push(+e.execute_ms.toFixed(2)); } console.log(`   ${title}: execute_ms of ${n} runs: ${list.join(', ')}`); return list; };
await times('before the index', many, 6);
const remedies = [...new Set((b1.notifications || []).map((n) => n.remedy))];
console.log('   remedies offered:', JSON.stringify(remedies));
for (const r of remedies) {
  const ex = await host.run('EXPLAIN ' + r);
  console.log(`   EXPLAIN ${r} -> error=${JSON.stringify(ex.error)} indexes_added=${ex.stats?.indexes_added} plan=${ex.plan ? ex.plan.root.operator + ' [' + ex.plan.root.details + ']' : null}`);
}
console.log('   indexes after the EXPLAINs: ' + (await host.run('SHOW INDEXES')).rows.map((r) => r.name).join(', '));
const cityRemedy = remedies.find((r) => /city/.test(r));
if (cityRemedy) { const a = await host.run(cityRemedy); console.log(`   applied ${cityRemedy}: indexes_added=${a.stats.indexes_added} in ${a.elapsed_ms.toFixed(1)} ms`); }
await p('after: other airports in the same city', many);
await times('after the index', many, 6);

console.log('\n--- c. how much one statement varies from run to run (same worker, nothing else running)');
await times('PROFILE ZRH {1,2} count(DISTINCT x)', `PROFILE MATCH ${Z}-[:ROUTE]->{1,2}(x:Airport) RETURN count(DISTINCT x) AS airports`, 8);
await times('plain   ZRH {1,2} count(DISTINCT x)', `MATCH ${Z}-[:ROUTE]->{1,2}(x:Airport) RETURN count(DISTINCT x) AS airports`, 8);
await times('PROFILE ZRH {1,2} count(p)', `PROFILE MATCH p = ${Z}-[:ROUTE]->{1,2}(x:Airport) RETURN count(p) AS paths`, 8);
await times('plain   ZRH {1,2} count(p)', `MATCH p = ${Z}-[:ROUTE]->{1,2}(x:Airport) RETURN count(p) AS paths`, 8);
const again = await host.run(`PROFILE MATCH ${Z}-[:ROUTE]->{1,2}(x:Airport) RETURN count(DISTINCT x) AS airports`);
console.log(`   plan_cache on a repeated statement: ${again.plan_cache}; with a parameter:`);
for (let i = 0; i < 3; i++) { const e = await host.run('PROFILE MATCH (a:Airport {iata: $code})-[:ROUTE]->{1,2}(x:Airport) RETURN count(DISTINCT x) AS airports', { code: 'ZRH' }); console.log(`      run ${i + 1}: plan_cache=${e.plan_cache} plan_ms=${e.plan_ms.toFixed(3)} execute_ms=${e.execute_ms.toFixed(2)}`); }

console.log('\n--- d. operators in the plans of ordinary statements');
const seen = new Map();
const collect = (node, id = { n: 0 }) => { const my = id.n++; const key = node.operator; if (!seen.has(key)) seen.set(key, new Set()); seen.get(key).add(node.details.replace(/'[^']*'/g, "'…'").slice(0, 110)); for (const c of node.children || []) collect(c, id); return my; };
const catalogue = [
  'MATCH (a:Airport) RETURN count(a) AS n',
  "MATCH (a:Airport) WHERE a.country = 'Switzerland' RETURN a.iata AS code ORDER BY code",
  "MATCH (a:Airport) WHERE a.altitude > 4000 RETURN a.name AS name, a.altitude AS feet ORDER BY feet DESC LIMIT 5",
  "MATCH (a:Airport) WHERE a.name STARTS WITH 'Z' RETURN count(a) AS n",
  "MATCH (a:Airport {id: 1678}) RETURN a.name AS name",
  "MATCH (a:Airport) WHERE a.id IN [1678, 1665] RETURN a.name AS name",
  "MATCH (a:Airport) WHERE a.id > 14000 RETURN count(a) AS n",
  "MATCH (a:Airport {iata: 'ZRH'})-[r:ROUTE]->(b:Airport) RETURN b.iata AS code, r.km AS km ORDER BY km DESC LIMIT 3",
  "MATCH (a:Airport {iata: 'ZRH'})-[r:ROUTE]->(b:Airport) WHERE r.km > 9000 RETURN b.iata AS code",
  "MATCH (a:Airport {iata: 'ZRH'})-[:ROUTE]->(b:Airport)-[:ROUTE]->(c:Airport) WHERE c <> a RETURN count(*) AS n",
  "MATCH (a:Airport {iata: 'ZRH'})-[:ROUTE]->(b:Airport) WHERE NOT (b)-[:ROUTE]->(a) RETURN b.iata AS oneWay",
  "MATCH (a:Airport {iata: 'ZRH'}) OPTIONAL MATCH (a)-[:ROUTE]->(b:Airport {country: 'Iceland'}) RETURN a.iata AS a, b.iata AS b",
  "MATCH (a:Airport {iata: 'ZRH'}), (b:Airport {iata: 'GVA'}) RETURN a.name AS a, b.name AS b",
  "MATCH (a:Airport) WITH a.country AS country, count(*) AS airports WHERE airports > 300 RETURN country, airports ORDER BY airports DESC",
  "UNWIND ['ZRH', 'GVA', 'BSL'] AS code MATCH (a:Airport {iata: code}) RETURN code, a.city AS city",
  "MATCH (a:Airport {iata: 'ZRH'})-[:ROUTE]->(b) RETURN b.country AS country, count(*) AS n ORDER BY n DESC LIMIT 3 UNION MATCH (a:Airport {iata: 'GVA'})-[:ROUTE]->(b) RETURN b.country AS country, count(*) AS n ORDER BY n DESC LIMIT 3",
  "MATCH (a:Airport {iata: 'ZRH'}) CALL (a) { MATCH (a)-[:ROUTE]->(b) RETURN count(b) AS out } RETURN a.iata AS code, out",
  "MATCH (a:Airport {iata: 'ZRH'}) RETURN COUNT { (a)-[:ROUTE]->() } AS out, EXISTS { (a)-[:ROUTE]->(:Airport {iata: 'SYD'}) } AS direct",
  "MATCH p = (z:Airport {iata: 'ZRH'})-[:ROUTE]->{3}(z) RETURN count(p) AS roundTripsOfThree",
  "MATCH (z:Airport {iata: 'ZRH'})-[:ROUTE]->{2}(z) RETURN count(*) AS thereAndBack",
  "MATCH p = (a:Airport {iata: 'ZRH'})-[:ROUTE]->{1,3}(b:Airport {iata: 'GKA'}) RETURN count(p) AS paths, min(length(p)) AS fewest",
  "MATCH p = (a:Airport {iata: 'ZRH'})-[:ROUTE]-{1,2}(b:Airport {iata: 'GVA'}) RETURN count(p) AS eitherDirection",
  "MATCH (a:Airport {iata: 'ZRH'})-[:ROUTE]->{1,2}(x:Airport) RETURN x.country AS country, count(DISTINCT x) AS airports ORDER BY airports DESC LIMIT 5",
  "MATCH p = ANY SHORTEST (a:Airport {iata: 'ZRH'})-[:ROUTE]->+(b:Airport {country: 'Papua New Guinea'}) RETURN b.iata AS code, length(p) AS flights ORDER BY flights, code LIMIT 5",
  "MATCH p = SHORTEST 1 (a:Airport {iata: 'ZRH'})-[r:ROUTE WHERE r.km < 1500]->+(b:Airport {iata: 'IST'}) RETURN [n IN nodes(p) | n.iata] AS via",
  "MATCH (a:Airport) RETURN a.country AS country, count(*) AS n ORDER BY n DESC SKIP 2 LIMIT 3",
  "MATCH (a:Airport) WHERE a.iata IS NULL RETURN count(a) AS withoutCode",
  "MATCH (a:Airport) WHERE NOT (a)-[:ROUTE]-() RETURN count(a) AS withoutAnyRoute",
  'MATCH (a:Airport)-[:ROUTE]->() WITH a, count(*) AS out ORDER BY out DESC LIMIT 5 RETURN a.iata AS code, out',
];
let failed = 0;
for (const q of catalogue) {
  const env = await host.run('PROFILE ' + q, null, 20000);
  if (env.stopped) { console.log(`   STOPPED  ${q}`); failed++; continue; }
  if (env.error) { console.log(`   ERROR    ${q}\n            ${JSON.stringify(env.error).slice(0, 240)}`); failed++; continue; }
  collect(env.plan.root);
  const ops = outline(env.plan.root).map((l) => l.trim().split(' [')[0]).join(' > ');
  console.log(`   ${String(env.execute_ms.toFixed(1)).padStart(7)} ms  rows ${String(env.rows.length).padStart(4)}  ${ops}\n            ${q.slice(0, 150)}${env.rows.length === 1 ? '\n            = ' + JSON.stringify(env.rows[0]).slice(0, 150) : ''}${env.notifications.length ? '\n            notices: ' + [...new Set(env.notifications.map((n) => n.title + ' @' + n.operator_id))].join(', ') : ''}`);
}
console.log(`\n   ${catalogue.length - failed} of ${catalogue.length} statements ran. Operators seen:`);
for (const [op, details] of [...seen].sort()) console.log(`   ${op}\n${[...details].slice(0, 4).map((d) => '        ' + d).join('\n')}`);

console.log('\n--- e. writes: what the envelope says, and whether EXPLAIN of a write changes the store');
const ex = await host.run("EXPLAIN CREATE (:Scratch {n: 1})"); console.log(`   EXPLAIN CREATE -> error=${JSON.stringify(ex.error)} nodes_created=${ex.stats?.nodes_created} plan=${ex.plan?.root.operator} [${ex.plan?.root.details}]`);
console.log('   count of :Scratch after EXPLAIN CREATE: ' + JSON.stringify((await host.run('MATCH (s:Scratch) RETURN count(s) AS n')).rows));
const wr = await host.run("PROFILE CREATE (:Scratch {n: 1})"); console.log(`   PROFILE CREATE -> stats=${JSON.stringify(Object.fromEntries(Object.entries(wr.stats).filter(([, v]) => v)))} plan=${wr.plan ? outline(wr.plan.root).map((l) => l.trim().split(' est=')[0]).join(' > ') : null}`);
const del = await host.run('MATCH (s:Scratch) DELETE s'); console.log(`   DELETE -> stats=${JSON.stringify(Object.fromEntries(Object.entries(del.stats).filter(([, v]) => v)))}`);
await host.stop();

console.log('\n--- f. renderResult on a statement that returns nodes and relationships; a script with parameters');
const db = engine(); loadFlights(db);
const envs = db.executeScript("MATCH (a:Airport {iata: $code})-[r:ROUTE]->(b:Airport) WHERE r.km < 150 RETURN a, r, b", JSON.stringify({ code: 'ZRH' }));
const view = JSON.parse(renderResult(envs));
console.log('   kind', view.kind, '| text head:', JSON.stringify(view.text.slice(0, 160)));
console.log('   graph:', JSON.stringify(view.graph).slice(0, 900));
const script = db.executeScript("RETURN 1 AS one; RETURN nope; RETURN 3 AS three", null);
console.log(`   a script of three statements whose second fails returns ${script.length} envelopes; errors: ${script.map((s) => JSON.stringify(JSON.parse(s).error)).join(' | ')}`);
