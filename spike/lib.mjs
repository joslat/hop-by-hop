// Shared by the spike scripts: starts Relate's WebAssembly build in Node and fills a store with the flights data,
// using the same statements the page uses (docs/data/flights.load.json).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initSync, RelateDb, renderResult } from '../docs/vendor/relate-wasm/relate.js';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export { renderResult };

let started = false;
export function engine() {
  if (!started) { initSync({ module: readFileSync(path.join(root, 'docs/vendor/relate-wasm/relate_bg.wasm')) }); started = true; }
  return new RelateDb();
}

/** Runs one statement; returns the parsed envelope with the wall time and the size of the JSON added. */
export function run(db, statement, params) {
  const t = performance.now();
  const text = db.execute(statement, params == null ? null : JSON.stringify(params));
  const wall = performance.now() - t;
  const t2 = performance.now();
  const env = JSON.parse(text);
  env._wall_ms = +wall.toFixed(2); env._bytes = text.length; env._parse_json_ms = +(performance.now() - t2).toFixed(2);
  return env;
}

export function must(db, statement, params) {
  const env = run(db, statement, params);
  if (env.error) throw new Error(`${statement.slice(0, 80)}: ${typeof env.error === 'string' ? env.error : JSON.stringify(env.error)}`);
  return env;
}

export function rowsOf(table) { return table.rows.map((r) => Object.fromEntries(table.columns.map((c, i) => [c, r[i]]))); }

/** Fills an empty store with the flights data. Returns the time of each step in milliseconds. */
export function loadFlights(db, { batch = 5000 } = {}) {
  const data = JSON.parse(readFileSync(path.join(root, 'docs/data/flights.json'), 'utf8'));
  const load = JSON.parse(readFileSync(path.join(root, 'docs/data/flights.load.json'), 'utf8'));
  const times = {};
  for (const step of load.steps) {
    const t = performance.now();
    if (!step.rows) must(db, step.statement);
    else { const rows = rowsOf(data[step.rows]); for (let i = 0; i < rows.length; i += batch) must(db, step.statement, { rows: rows.slice(i, i + batch) }); }
    times[step.name] = +(performance.now() - t).toFixed(1);
  }
  return { times, meta: data.meta };
}

export const brief = (env) => ({ error: env.error, rows: env.rows?.length, wall_ms: env._wall_ms, bytes: env._bytes, elapsed_ms: env.elapsed_ms, parse_ms: env.parse_ms, plan_ms: env.plan_ms, execute_ms: env.execute_ms, plan_cache: env.plan_cache, notifications: env.notifications?.length });
