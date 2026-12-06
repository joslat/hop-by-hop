// Asks Relate's own MCP server, as a client would, what its read tool gives an agent: the same statement plain,
// with EXPLAIN and with PROFILE, and for the plain one, what the answer holds (rows, times, notices, a plan, and
// whether that plan is profiled). Read-only, on demo/flights.rl. Writes spike/results/10-mcp-and-the-plan.json.
//
//   node spike/10-mcp-and-the-plan.mjs
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { findRelate, relate, root } from '../tools/relate.mjs';

const binary = findRelate();
const child = spawn(binary, ['serve', '-d', 'demo/flights.rl', '--read-only', '--mcp', 'stdio'], { cwd: root, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
let buffer = '';
const waiting = new Map();
child.stdout.on('data', (d) => {
  buffer += d;
  for (let i = buffer.indexOf('\n'); i >= 0; i = buffer.indexOf('\n')) {
    const line = buffer.slice(0, i).trim(); buffer = buffer.slice(i + 1);
    if (!line) continue;
    try { const m = JSON.parse(line); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } } catch { /* not a message */ }
  }
});
let id = 0;
const call = (method, params) => new Promise((resolve) => { const n = ++id; waiting.set(n, resolve); child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: n, method, params })}\n`); });

await call('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'hop-by-hop-spike', version: '1' } });
child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
const tools = (await call('tools/list', {})).result.tools;
// The slow count of paths: example 10 on the page.
const statement = "MATCH (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,3}(x:Airport) RETURN count(*) AS paths";
const asked = [];
for (const prefix of ['', 'EXPLAIN ', 'PROFILE ']) {
  const r = await call('tools/call', { name: 'read_cypher', arguments: { statement: prefix + statement } });
  const text = (r.result?.content ?? []).map((c) => c.text ?? '').join(' ') || JSON.stringify(r.error);
  const entry = { statement: prefix + statement, refused: Boolean(r.result?.isError ?? r.error), answer: text.replace(/\s+/g, ' ').slice(0, 300) };
  if (!entry.refused) {
    // What the answer holds, beyond the rows.
    const a = JSON.parse(text), ops = [];
    const walk = (op) => { if (!op) return; ops.push({ operator: op.operator, details: op.details, estimated_rows: op.estimated_rows, actual: op.actual }); for (const c of op.children ?? []) walk(c); };
    walk(a.plan?.root);
    entry.holds = { keys: Object.keys(a), rows: a.rows, execute_ms: Math.round(a.execute_ms), notices: (a.notifications ?? []).map((n) => ({ title: n.title, remedy: n.remedy })), plan: { schema: a.plan?.schema, profiled: a.plan?.profiled, operators: ops }, mentionsRung: /kernel|rung|frontier_decline/i.test(JSON.stringify(a.plan ?? {})) };
  }
  asked.push(entry);
}
child.kill();

const record = {
  about: 'What Relate\'s MCP read tool gives an agent for the slow count of paths: plain, with EXPLAIN and with PROFILE. One run, read-only, on demo/flights.rl.',
  date: new Date().toISOString().slice(0, 10),
  relate: relate(binary, ['--version']).stdout.trim(),
  tools: tools.map((t) => ({ name: t.name, takes: Object.keys(t.inputSchema?.properties ?? {}) })),
  asked,
};
writeFileSync(path.join(root, 'spike/results/10-mcp-and-the-plan.json'), `${JSON.stringify(record, null, 2)}\n`);
for (const a of asked) console.log(`${a.refused ? 'refused ' : 'answered'}  ${a.statement}\n          ${a.holds ? `keys ${a.holds.keys.join(', ')}; plan profiled: ${a.holds.plan.profiled}; rung named: ${a.holds.mentionsRung}; notices: ${a.holds.notices.map((n) => n.title).join(', ')}` : a.answer.slice(0, 150)}`);
console.log('wrote spike/results/10-mcp-and-the-plan.json');
