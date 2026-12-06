// Asks Relate's own MCP server, as a client would, whether its read tool gives a plan: the same statement plain,
// with EXPLAIN and with PROFILE. Read-only, on demo/flights.rl. Writes spike/results/10-mcp-and-the-plan.json.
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
const statement = 'MATCH (a:Airport) RETURN count(a) AS n';
const asked = [];
for (const prefix of ['', 'EXPLAIN ', 'PROFILE ']) {
  const r = await call('tools/call', { name: 'read_cypher', arguments: { statement: prefix + statement } });
  const text = (r.result?.content ?? []).map((c) => c.text ?? '').join(' ') || JSON.stringify(r.error);
  asked.push({ statement: prefix + statement, refused: Boolean(r.result?.isError ?? r.error), answer: text.replace(/\s+/g, ' ').slice(0, 300) });
}
child.kill();

const record = {
  about: 'Whether Relate\'s MCP read tool gives a plan. One run, read-only, on demo/flights.rl.',
  date: new Date().toISOString().slice(0, 10),
  relate: relate(binary, ['--version']).stdout.trim(),
  tools: tools.map((t) => ({ name: t.name, takes: Object.keys(t.inputSchema?.properties ?? {}) })),
  asked,
};
writeFileSync(path.join(root, 'spike/results/10-mcp-and-the-plan.json'), `${JSON.stringify(record, null, 2)}\n`);
for (const a of asked) console.log(`${a.refused ? 'refused ' : 'answered'}  ${a.statement}\n          ${a.answer.slice(0, 150)}`);
console.log('wrote spike/results/10-mcp-and-the-plan.json');
