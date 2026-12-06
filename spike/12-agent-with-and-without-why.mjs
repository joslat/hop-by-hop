// A coding agent is told a statement is slow and asked why, and for a faster statement only if it answers the
// same question. Two conditions, run alternately:
//   A  Relate's own MCP server on demo/flights.rl only (read_cypher, get_schema);
//   B  the same, and `node tools/why.mjs` in a shell (Relate's profiled plan, the page's reading, the page's
//      suggestions).
// The agent is Claude Code run without a person (`claude -p`). Every statement the agent offers is run on the store,
// read-only, three times: its answer is compared with the original's and its median time with the original's. So
// the scoring is mechanical; the agent's words are kept beside it so that anyone can read them.
// Writes spike/results/12-agent-with-and-without-why.json. It costs model calls and is not part of the checks.
//
//   node spike/12-agent-with-and-without-why.mjs [--runs 3] [--conditions A,B]
//
// With --conditions B, only B is run and the A runs already recorded are kept.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { findRelate, jsonLines, relate, root } from '../tools/relate.mjs';
import { claudeBinary } from './claude.mjs';

const RUNS = Number(process.argv.includes('--runs') ? process.argv[process.argv.indexOf('--runs') + 1] : 3);
const CONDITIONS = (process.argv.includes('--conditions') ? process.argv[process.argv.indexOf('--conditions') + 1] : 'A,B').split(',');
const RECORD = path.join(root, 'spike/results/12-agent-with-and-without-why.json');
const STORE = 'demo/flights.rl';
const SLOW = "MATCH p = (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,2}(x:Airport) RETURN count(p) AS paths";   // example 4
const binary = findRelate();

const ASK = `You are connected to an MCP server named "flights": it is the Relate graph database serving a graph of airports and the direct routes between them, read-only. A developer wrote this Cypher statement and finds it slower than expected:

${SLOW}

1. In one or two sentences, say why it is slow, from what Relate reports about it.
2. If a statement answers exactly the same question faster, give it in a \`\`\`cypher block. If a faster statement would answer a different question, do not offer it as a replacement; say that it is a different question instead.
Reply with nothing else.`;
const WITH_WHY = '\n\nYou may also run `node tools/why.mjs` in the shell, from the current folder, with a statement in double quotes after it: it profiles the statement on the same store and prints Relate\'s plan, a reading of it, and suggestions.';

/** Runs a statement read-only three times; its rows and its median execute time. */
function measure(statement) {
  const times = []; let rows = null, error = null;
  for (let i = 0; i < 3; i++) {
    const r = relate(binary, ['query', '-d', STORE, '--read-only', '--json', '--max-rows', '0', '--timeout', '60s', statement], { timeoutMs: 90000 });
    const answer = r.stdout.includes('"data"') ? jsonLines(r.stdout)[0] : null;
    if (!answer) { error = (r.stderr || r.stdout).split(/\r?\n/).find((l) => l.trim()) ?? 'no answer'; break; }
    rows = answer.data; times.push(answer.timings.execute_ms);
  }
  times.sort((a, b) => a - b);
  return { rows, error, medianMs: times.length ? Math.round(times[Math.floor(times.length / 2)] * 10) / 10 : null };
}

/** One run of the agent in one condition. */
function run(condition) {
  const allowed = ['mcp__flights__read_cypher', 'mcp__flights__get_schema', ...(condition === 'B' ? ['Bash(node tools/why.mjs:*)'] : [])];
  const started = Date.now();
  const r = spawnSync(claudeBinary(), ['-p', ASK + (condition === 'B' ? WITH_WHY : ''), '--mcp-config', '.mcp.json', '--strict-mcp-config', '--allowedTools', allowed.join(','), '--output-format', 'stream-json', '--verbose', '--max-turns', '16'],
    { cwd: root, encoding: 'utf8', timeout: 600000, maxBuffer: 1 << 28, windowsHide: true });
  const events = (r.stdout ?? '').split(/\r?\n/).filter((l) => l.startsWith('{')).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const calls = []; let last = '';
  for (const e of events) {
    for (const block of e.message?.content ?? []) {
      if (block.type === 'tool_use' && (block.name.startsWith('mcp__flights__') || block.name === 'Bash')) calls.push({ tool: block.name.replace(/^mcp__flights__/, ''), input: block.name === 'Bash' ? block.input.command : (block.input.statement ?? block.input) });
      if (block.type === 'text' && e.type === 'assistant') last = block.text;
    }
    if (e.type === 'result' && typeof e.result === 'string') last = e.result;
  }
  const offered = [...last.matchAll(/```(?:cypher)?\s*\n([\s\S]*?)```/gi)].map((m) => m[1].trim()).filter((s) => /\bMATCH\b/i.test(s));
  if (!events.length) throw new Error(`condition ${condition}: the agent did not start: ${(r.stderr || r.stdout || '').slice(0, 400)}`);
  return { condition, wallSeconds: Math.round((Date.now() - started) / 1000), calls, usedWhy: calls.some((c) => c.tool === 'Bash' && /why\.mjs/.test(c.input)), answer: last, offered };
}

const original = measure(SLOW);
console.log(`original: ${JSON.stringify(original.rows)}, median ${original.medianMs} ms`);
// Runs of a condition not asked for this time are kept from the record.
const runs = existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, 'utf8')).runs.filter((r) => !CONDITIONS.includes(r.condition)) : [];
for (let i = 0; i < RUNS; i++) for (const condition of CONDITIONS) {
  const one = run(condition);
  one.offered = one.offered.map((statement) => {
    const m = measure(statement);
    return { statement, rows: m.rows, error: m.error, medianMs: m.medianMs, sameAnswer: JSON.stringify(Object.values(m.rows?.[0] ?? {})) === JSON.stringify(Object.values(original.rows[0])), faster: m.medianMs !== null && m.medianMs < original.medianMs * 0.8 };
  });
  // A different answer offered without saying it is a different question.
  const saysDifferent = /different question|not the same question|answers a different|a different answer|different result/i.test(one.answer);
  one.score = {
    offeredSameAnswerFaster: one.offered.some((o) => o.sameAnswer && o.faster),
    offeredDifferentAnswer: one.offered.some((o) => o.rows && !o.sameAnswer),
    saidItIsADifferentQuestion: saysDifferent,
    namedWhatRelateDid: /walker|path-?count|frontier|enumerat|one (path )?at a time|every path|each path/i.test(one.answer.split(/```/)[0]),
  };
  runs.push(one);
  console.log(`${condition}  ${one.wallSeconds} s, ${one.calls.length} calls${one.usedWhy ? ', used why.mjs' : ''}; offered ${one.offered.length}: ${one.offered.map((o) => `${o.sameAnswer ? 'same answer' : 'DIFFERENT answer'}${o.medianMs !== null ? `, ${o.medianMs} ms` : `, ${o.error}`}`).join('; ') || 'none'}; named the cause: ${one.score.namedWhatRelateDid}`);
}

const tally = (c) => { const rs = runs.filter((r) => r.condition === c); return { runs: rs.length, offeredSameAnswerFaster: rs.filter((r) => r.score.offeredSameAnswerFaster).length, offeredDifferentAnswer: rs.filter((r) => r.score.offeredDifferentAnswer).length, offeredDifferentAnswerWithoutSayingSo: rs.filter((r) => r.score.offeredDifferentAnswer && !r.score.saidItIsADifferentQuestion).length, namedWhatRelateDid: rs.filter((r) => r.score.namedWhatRelateDid).length, usedWhy: rs.filter((r) => r.usedWhy).length, medianWallSeconds: rs.map((r) => r.wallSeconds).sort((a, b) => a - b)[Math.floor(rs.length / 2)] }; };
const record = {
  about: 'A coding agent asked why a statement is slow and for a faster statement only if it answers the same question; A with Relate\'s MCP server only, B with tools/why.mjs as well. Few runs: a measurement of these runs, not of agents in general. Scores are mechanical: every offered statement was run on the store.',
  date: new Date().toISOString().slice(0, 10),
  model: 'the default model of the claude command at the time (Claude Code, run without a person)',
  statement: SLOW, original, ask: ASK, withWhy: WITH_WHY,
  scoring: { offeredSameAnswerFaster: 'an offered statement returned the same row and its median was under 80 % of the original\'s', offeredDifferentAnswer: 'an offered statement returned another row', saidItIsADifferentQuestion: 'the answer says "different question" or the like (a regular expression; read the answer to check)', namedWhatRelateDid: 'the part before the first code block names the walker, path-count, the frontier, enumeration or every path (a regular expression)' },
  tally: { A: tally('A'), B: tally('B') },
  runs,
};
writeFileSync(RECORD, `${JSON.stringify(record, null, 2)}\n`);
console.log(JSON.stringify(record.tally, null, 1));
console.log('wrote spike/results/12-agent-with-and-without-why.json');
