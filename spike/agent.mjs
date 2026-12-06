// Has a coding agent ask a store a question over Relate's own MCP server, and records what it did.
// Used by spike/07-agent-over-mcp.mjs (the flights) and spike/09-agent-on-the-decision-trace.mjs.
//
// The agent is Claude Code run without a person (`claude -p`), given only the repository's .mcp.json, which starts
// `relate serve -d <store> --read-only --mcp stdio` through tools/serve-mcp.mjs, and allowed only that server's two
// tools. The server is Relate's own and unchanged: the page is not involved. What is kept: the agent's calls to
// that server, what Relate answered, and the agent's last message. Nothing else of the session is kept: no path,
// no account, no session number.
// It needs the `claude` command and an account. It is not part of the checks, because it costs a model call.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { root } from '../tools/relate.mjs';
import { claudeBinary } from './claude.mjs';

/** Runs the agent on one server of .mcp.json and writes the record. Returns the record. */
export function askAgent({ server, store, question, record: file, about }) {
  const storeFile = path.join(root, store);
  const hash = () => createHash('sha256').update(readFileSync(storeFile)).digest('hex');
  const before = hash(), prefix = `mcp__${server}__`;
  const r = spawnSync(claudeBinary(), ['-p', question, '--mcp-config', '.mcp.json', '--strict-mcp-config', '--allowedTools', `${prefix}read_cypher,${prefix}get_schema`, '--output-format', 'stream-json', '--verbose', '--max-turns', '12'],
    { cwd: root, encoding: 'utf8', timeout: 300000, maxBuffer: 1 << 28, windowsHide: true });
  if (r.error) throw r.error;
  const events = r.stdout.split(/\r?\n/).filter((l) => l.startsWith('{')).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  if (!events.length) { console.error((r.stderr || r.stdout).slice(0, 1500)); throw new Error('the agent printed no events'); }

  const calls = [], results = new Map();
  let model = null, version = null, last = '';
  for (const e of events) {
    if (e.type === 'system' && e.subtype === 'init') { model = e.model ?? null; version = e.claude_code_version ?? e.version ?? null; }
    for (const block of e.message?.content ?? []) {
      if (block.type === 'tool_use' && block.name.startsWith(prefix)) calls.push({ id: block.id, tool: block.name, input: block.input });   // only calls to Relate's server
      if (block.type === 'tool_result') results.set(block.tool_use_id, (Array.isArray(block.content) ? block.content.map((c) => c.text ?? '').join('') : String(block.content ?? '')));
      if (block.type === 'text' && e.type === 'assistant') last = block.text;
    }
    if (e.type === 'result' && typeof e.result === 'string') last = e.result;
  }
  const short = (s) => (s.length > 1400 ? `${s.slice(0, 1400)} … (${s.length} characters)` : s);
  /** The rows of an answer of read_cypher (at most 20), or null when the answer is not a result. */
  const rowsOf = (s) => { try { const rows = JSON.parse(s).rows; return Array.isArray(rows) ? rows.slice(0, 20) : null; } catch { return null; } };
  const record = {
    about,
    date: new Date().toISOString().slice(0, 10),
    agent: `Claude Code${version ? ` ${version}` : ''}, run without a person (claude -p)`,
    model,
    server: `relate serve -d ${store} --read-only --mcp stdio, started by .mcp.json ("${server}") through tools/serve-mcp.mjs. It is Relate's own server, unchanged; the page is not involved.`,
    allowedTools: ['read_cypher', 'get_schema'],
    question,
    calls: calls.map((c) => ({ tool: c.tool.slice(prefix.length), input: c.input, rows: rowsOf(results.get(c.id) ?? ''), answer: short(results.get(c.id) ?? '') })),
    lastMessage: last,
    storeUnchanged: hash() === before,
  };
  writeFileSync(path.join(root, file), `${JSON.stringify(record, null, 2)}\n`);
  console.log(`${record.agent}, model ${record.model}`);
  for (const c of record.calls) console.log(`  ${c.tool} ${JSON.stringify(c.input).slice(0, 260)}\n    -> ${c.answer.replace(/\s+/g, ' ').slice(0, 260)}`);
  console.log(`last message: ${record.lastMessage.replace(/\s+/g, ' ').slice(0, 600)}`);
  console.log(`the store file is ${record.storeUnchanged ? 'unchanged' : 'CHANGED'}; wrote ${file}`);
  return record;
}
