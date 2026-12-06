// Has a coding agent ask the store a question over Relate's own MCP server, and records what it did.
//
//   node spike/07-agent-over-mcp.mjs
//
// The agent is Claude Code run without a person (`claude -p`), given only the repository's .mcp.json, which starts
// `relate serve -d demo/flights.rl --read-only --mcp stdio` through tools/serve-mcp.mjs, and allowed only that
// server's two tools. This script keeps the agent's tool calls, what Relate answered and the agent's last message,
// and writes them to spike/results/07-agent-over-mcp.json. It keeps nothing else of the session: no path, no
// account, no session number.
// It needs the `claude` command and an account; it is not part of the checks, because it costs a model call.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { root } from '../tools/relate.mjs';

const QUESTION = 'You are connected to an MCP server named "flights": it is the Relate graph database serving a graph of airports and the direct routes between them, read-only. Use only that server. First read the schema. Then answer with Cypher: starting from the airport whose iata code is ZRH, how many different airports can be reached with one or two flights, and how many paths of one or two flights are there? Reply with the two numbers and the Cypher statements you ran, and nothing else.';
const store = path.join(root, 'demo/flights.rl');
const hash = () => createHash('sha256').update(readFileSync(store)).digest('hex');
const before = hash();

const r = spawnSync('claude', ['-p', JSON.stringify(QUESTION), '--mcp-config', '.mcp.json', '--strict-mcp-config', '--allowedTools', 'mcp__flights__read_cypher,mcp__flights__get_schema', '--output-format', 'stream-json', '--verbose', '--max-turns', '12'],
  { cwd: root, encoding: 'utf8', shell: true, timeout: 300000, maxBuffer: 1 << 28 });
if (r.error) throw r.error;
const events = r.stdout.split(/\r?\n/).filter((l) => l.startsWith('{')).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
if (!events.length) { console.error((r.stderr || r.stdout).slice(0, 1500)); throw new Error('the agent printed no events'); }

const calls = [], results = new Map();
let model = null, version = null, last = '';
for (const e of events) {
  if (e.type === 'system' && e.subtype === 'init') { model = e.model ?? null; version = e.claude_code_version ?? e.version ?? null; }
  for (const block of e.message?.content ?? []) {
    if (block.type === 'tool_use' && block.name.startsWith('mcp__flights__')) calls.push({ id: block.id, tool: block.name, input: block.input });   // only calls to Relate's server
    if (block.type === 'tool_result') results.set(block.tool_use_id, (Array.isArray(block.content) ? block.content.map((c) => c.text ?? '').join('') : String(block.content ?? '')));
    if (block.type === 'text' && e.type === 'assistant') last = block.text;
  }
  if (e.type === 'result' && typeof e.result === 'string') last = e.result;
}
const short = (s) => (s.length > 900 ? `${s.slice(0, 900)} … (${s.length} characters)` : s);
const record = {
  about: 'A coding agent asked demo/flights.rl a question over Relate\'s MCP server. One run; an agent may word its statements differently on another run.',
  date: new Date().toISOString().slice(0, 10),
  agent: `Claude Code${version ? ` ${version}` : ''}, run without a person (claude -p)`,
  model,
  server: 'relate serve -d demo/flights.rl --read-only --mcp stdio, started by .mcp.json through tools/serve-mcp.mjs',
  allowedTools: ['read_cypher', 'get_schema'],
  question: QUESTION,
  calls: calls.map((c) => ({ tool: c.tool.replace(/^mcp__flights__/, ''), input: c.input, answer: short(results.get(c.id) ?? '') })),
  lastMessage: last,
  storeUnchanged: hash() === before,
};
writeFileSync(path.join(root, 'spike/results/07-agent-over-mcp.json'), `${JSON.stringify(record, null, 2)}\n`);
console.log(`${record.agent}, model ${record.model}`);
for (const c of record.calls) console.log(`  ${c.tool} ${JSON.stringify(c.input).slice(0, 200)}\n    -> ${c.answer.replace(/\s+/g, ' ').slice(0, 200)}`);
console.log(`last message: ${record.lastMessage.replace(/\s+/g, ' ').slice(0, 400)}`);
console.log(`the store file is ${record.storeUnchanged ? 'unchanged' : 'CHANGED'}; wrote spike/results/07-agent-over-mcp.json`);
