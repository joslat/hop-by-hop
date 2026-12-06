// The engine worker: one Relate store, in memory, on its own thread.
//
// Relate's WebAssembly build has no way to cancel a statement and no time limit, so a statement that runs too
// long can only be stopped by ending the thread it runs on. The page keeps the engine here for that reason, and
// replaces this worker when a limit passes (see engine.js).
//
// Messages in: { id, type, ... }. Messages out: { id, type: 'progress', ... } any number of times, then exactly
// one { id, type: 'done', result } or { id, type: 'failed', message, trap }.
import init, { RelateDb, renderResult } from '../vendor/relate-wasm/relate.js';
import { isWasmTrap } from '../vendor/relate-wasm/trap.js';
import { journeysOfRows } from './lens.js';

const BATCH = 5000;                        // rows per load statement run
const KEEP_ROWS = 500;                     // rows of a result sent to the page unless the caller asks for more
const MAX_PARSE_LENGTH = 32 * 1024 * 1024; // an envelope longer than this is not parsed
const MAX_RENDER_LENGTH = 512 * 1024;      // an envelope longer than this is not passed to Relate's renderer

let db = null;

const execute = (statement, params) => db.execute(statement, params == null ? null : JSON.stringify(params));

/** Runs a statement of the page's own (a load step, a count) and throws Relate's error if there is one. */
function own(statement, params) {
  const envelope = JSON.parse(execute(statement, params));
  if (envelope.error) throw new Error(typeof envelope.error === 'string' ? envelope.error : JSON.stringify(envelope.error));
  return envelope;
}

const handlers = {
  /** Starts the WebAssembly module and opens an empty store. */
  async boot() {
    const started = performance.now();
    await init({ module_or_path: new URL('../vendor/relate-wasm/relate_bg.wasm', import.meta.url) });
    db = new RelateDb();
    return { ms: performance.now() - started, components: own('CALL dbms.components()').rows };
  },

  /**
   * Fills the store. `steps` are the fixed statements of a data set's load file; a step with `rows` runs once for
   * each batch of that table, with the batch as the parameter $rows. No statement text is built from data.
   */
  load({ steps, tables }, progress) {
    const started = performance.now();
    const runsOf = (step) => (step.rows ? Math.max(1, Math.ceil(tables[step.rows].rows.length / BATCH)) : 1);
    const total = steps.reduce((n, step) => n + runsOf(step), 0);
    let done = 0;
    for (const step of steps) {
      if (!step.rows) { own(step.statement); progress({ step: step.name, done: ++done, total }); continue; }
      const { columns, rows } = tables[step.rows];
      for (let from = 0; from < rows.length; from += BATCH) {
        const batch = rows.slice(from, from + BATCH).map((row) => Object.fromEntries(columns.map((c, i) => [c, row[i]])));
        own(step.statement, { rows: batch });
        progress({ step: step.name, done: ++done, total, from, to: from + batch.length });
      }
    }
    return {
      ms: performance.now() - started,
      counts: {
        nodes: own('MATCH (n) RETURN count(n) AS n').rows[0].n,
        relationships: own('MATCH ()-[r]->() RETURN count(r) AS n').rows[0].n,
      },
    };
  },

  /** Runs one statement as given and returns Relate's envelope, with the rows beyond `keepRows` left out. */
  run({ statement, params, keepRows = KEEP_ROWS, render = false, pathsCap = 0 }) {
    const started = performance.now();
    // Relate reports a statement's own error in the envelope. If execute throws instead, the engine itself
    // stopped (a stack that ran out, a panic), and this store cannot be trusted again: the page replaces the worker.
    let text;
    try { text = execute(statement, params); } catch (error) { throw Object.assign(new Error(String(error?.message ?? error)), { engineStopped: true }); }
    const wallMs = performance.now() - started;
    if (text.length > MAX_PARSE_LENGTH) return { tooLarge: true, jsonLength: text.length, wallMs };
    const envelope = JSON.parse(text);
    const rowsTotal = Array.isArray(envelope.rows) ? envelope.rows.length : 0;
    // Paths in the result itself: their ids are taken here, from every row, before rows are left out. A whole
    // path carries every node's properties, so the paths themselves are not sent to the page in bulk.
    let resultPaths = null;
    const pathColumns = pathsCap > 0 && !envelope.error ? envelope.columns.filter((_, i) => envelope.columnTypes?.[i] === 'PATH') : [];
    if (pathColumns.length) resultPaths = { columns: pathColumns, ...journeysOfRows(envelope.rows, pathColumns, pathsCap) };
    if (rowsTotal > keepRows) envelope.rows = envelope.rows.slice(0, keepRows);
    // Relate's own rendering of the same envelope (a table, or Gram text for graph values), for small results.
    let rendered = null;
    if (render && !envelope.error && text.length <= MAX_RENDER_LENGTH) {
      try { const view = JSON.parse(renderResult([text])); rendered = { kind: view.kind, text: view.text }; } catch { rendered = null; }
    }
    return { envelope, rowsTotal, jsonLength: text.length, wallMs, rendered, resultPaths };
  },

  /**
   * Runs a script's statements in order on a scratch store of its own, to learn whether Relate accepts each of
   * them before the page fills a new store with them. The store in use is not touched. Stops at the first
   * statement Relate refuses and says which it was, with Relate's message.
   */
  check({ statements }) {
    const started = performance.now();
    const scratch = new RelateDb();
    // As in run: if execute throws, the engine itself stopped, and the page replaces this worker.
    const ask = (statement) => { try { return JSON.parse(scratch.execute(statement, null)); } catch (error) { throw Object.assign(new Error(String(error?.message ?? error)), { engineStopped: !(error instanceof SyntaxError) }); } };
    try {
      for (let i = 0; i < statements.length; i++) {
        const envelope = ask(statements[i]);
        if (envelope.error) return { ok: false, at: i + 1, of: statements.length, error: typeof envelope.error === 'string' ? envelope.error : JSON.stringify(envelope.error), ms: performance.now() - started };
      }
      return { ok: true, statements: statements.length, ms: performance.now() - started,
        counts: { nodes: ask('MATCH (n) RETURN count(n) AS n').rows[0].n, relationships: ask('MATCH ()-[r]->() RETURN count(r) AS n').rows[0].n } };
    } finally {
      try { scratch.free(); } catch { /* a store whose engine stopped cannot be freed; the worker is replaced */ }
    }
  },

  /** Runs a script of statements; Relate stops after the first error. Also returns Relate's own rendering. */
  script({ text }) {
    const started = performance.now();
    const envelopes = db.executeScript(text, null);
    return { envelopes: envelopes.map((e) => JSON.parse(e)), rendered: envelopes.length ? JSON.parse(renderResult(envelopes)) : null, wallMs: performance.now() - started };
  },

  /** Reads the whole graph back from the store, for the drawing. */
  snapshot() {
    const started = performance.now();
    const nodes = own('MATCH (n) RETURN id(n) AS id, labels(n) AS labels, properties(n) AS properties').rows;
    const rels = own('MATCH (a)-[r]->(b) RETURN id(r) AS id, id(a) AS start, id(b) AS end, type(r) AS type').rows;
    return { nodes, rels, ms: performance.now() - started };
  },
};

self.onmessage = async ({ data }) => {
  const { id, type } = data;
  try {
    const handler = handlers[type];
    if (!handler) throw new Error(`The engine worker has no handler for "${type}".`);
    const result = await handler(data, (info) => self.postMessage({ id, type: 'progress', ...info }));
    self.postMessage({ id, type: 'done', result });
  } catch (error) {
    self.postMessage({ id, type: 'failed', message: String(error?.message ?? error), trap: error?.engineStopped === true || isWasmTrap(error) });
  }
};
