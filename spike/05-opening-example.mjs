// Spike 5: the opening example. Fewest flights from Zurich to every airport it can reach: the statement, the
// lens the page derives from it, and the numbers both give.
//   node spike/05-opening-example.mjs
import { Host, probe } from './host.mjs';

const host = new Host();
await host.start();
const prefix = "MATCH p = ANY SHORTEST (:Airport {iata: 'ZRH'})-[:ROUTE]->+(x:Airport)";
const statement = `${prefix}\nRETURN length(p) AS flights, count(*) AS airports ORDER BY flights`;
const lens = `${prefix}\nRETURN id(nodes(p)[0]) AS start, [r IN relationships(p) | id(r)] AS rels LIMIT 15001`;
for (let i = 0; i < 3; i++) await probe(host, `run ${i + 1}: the statement`, 'PROFILE ' + statement, { show: i === 0 ? 8 : 0 });
let env;
for (let i = 0; i < 3; i++) env = await probe(host, `run ${i + 1}: the lens`, lens);
const perHop = []; const ending = {}; const reached = [];
for (const r of env.rows) { ending[r.rels.length] = (ending[r.rels.length] || 0) + 1; r.rels.forEach((id, i) => (perHop[i] ??= new Set()).add(id)); }
console.log(`lens: ${env.rows.length} paths, ${env._bytes} B; paths ending at each hop ${JSON.stringify(ending)}; distinct relationships at each hop ${JSON.stringify(perHop.map((s) => s.size))}`);
await probe(host, 'the same question from Goroka', "PROFILE MATCH p = ANY SHORTEST (:Airport {iata: 'GKA'})-[:ROUTE]->+(x:Airport) RETURN length(p) AS flights, count(*) AS airports ORDER BY flights", { show: 12 });
await probe(host, 'ALL SHORTEST ZRH to SYD, RETURN p', "PROFILE MATCH p = ALL SHORTEST (:Airport {iata: 'ZRH'})-[:ROUTE]->+(:Airport {iata: 'SYD'}) RETURN p");
await host.stop();
