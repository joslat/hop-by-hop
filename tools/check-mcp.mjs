// Checks the agent's way in: starts what .mcp.json starts, speaks the Model Context Protocol to it as a client
// would, and compares what Relate's server answers with demo/queries/expected.json.
//
//   node tools/check-mcp.mjs
//
// This is a scripted client, not a coding agent: it shows that the server starts on the committed store, lists
// its tools, answers the opening example and refuses a write. Exits 1 on any failure.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { root } from './relate.mjs';

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) passed++; else failed++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? `: ${detail}` : ''}`); };
const hashOf = () => createHash('sha256').update(readFileSync(path.join(root, 'demo/flights.rl'))).digest('hex');
const before = hashOf();

const config = JSON.parse(readFileSync(path.join(root, '.mcp.json'), 'utf8')).mcpServers.flights;
const server = spawn(config.command, config.args, { cwd: root, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
let buffer = '';
const waiting = new Map();
server.stdout.on('data', (chunk) => {
  buffer += chunk;
  for (let at; (at = buffer.indexOf('\n')) >= 0;) {
    const line = buffer.slice(0, at).trim(); buffer = buffer.slice(at + 1);
    if (!line.startsWith('{')) continue;
    const message = JSON.parse(line);
    waiting.get(message.id)?.(message); waiting.delete(message.id);
  }
});
let nextId = 1;
const request = (method, params) => new Promise((resolve, reject) => {
  const id = nextId++;
  const timer = setTimeout(() => reject(new Error(`${method}: no answer in 30 s`)), 30000);
  waiting.set(id, (message) => { clearTimeout(timer); resolve(message); });
  server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) }) + '\n');
});
const call = (name, args) => request('tools/call', { name, arguments: args });
/** The text of a tool's answer, and whether the server marked it as an error. */
const textOf = (message) => ({ text: (message.result?.content ?? []).map((c) => c.text ?? '').join('\n') || JSON.stringify(message.error ?? message.result), isError: Boolean(message.result?.isError || message.error) });

try {
  const hello = await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'hop-by-hop-check', version: '0' } });
  server.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  check('the server starts on the committed store', hello.result?.serverInfo?.name === 'relate-mcp', JSON.stringify(hello.result?.serverInfo));
  const tools = (await request('tools/list')).result?.tools ?? [];
  check('it offers Relate\'s read tools', tools.some((t) => t.name === 'read_cypher') && tools.some((t) => t.name === 'get_schema'), tools.map((t) => t.name).join(', '));

  const expected = JSON.parse(readFileSync(path.join(root, 'demo/queries/expected.json'), 'utf8')).answers.find((a) => a.n === 1);
  const statement = readFileSync(path.join(root, 'demo/queries', expected.file), 'utf8').split('\n').filter((l) => !l.startsWith('//')).join('\n').trim();
  const answer = textOf(await call('read_cypher', { statement }));
  // The numbers of the expected answer, in order, must appear in what the server returned.
  const numbers = (answer.text.match(/\d+/g) ?? []).map(Number);
  const want = expected.rows.flatMap((row) => [row.flights, row.airports]);
  let at = 0; for (const n of numbers) if (n === want[at]) at++;
  check('read_cypher answers the opening example as the command line does', !answer.isError && at === want.length, answer.text.replace(/\s+/g, ' ').slice(0, 160));

  const schema = textOf(await call('get_schema', {}));
  check('get_schema names the label and the relationship type', !schema.isError && /Airport/.test(schema.text) && /ROUTE/.test(schema.text), schema.text.replace(/\s+/g, ' ').slice(0, 140));

  const write = textOf(await call('read_cypher', { statement: 'CREATE (:Scratch {n: 1})' }));
  check('a write is refused', write.isError, write.text.replace(/\s+/g, ' ').slice(0, 160));
} catch (error) {
  check('the exchange completed', false, error.message);
} finally {
  server.stdin.end();
  await new Promise((resolve) => { const t = setTimeout(() => { server.kill(); resolve(); }, 5000); server.on('exit', () => { clearTimeout(t); resolve(); }); });
}
check('the store file is unchanged', hashOf() === before);
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
