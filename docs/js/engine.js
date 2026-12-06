// The page's side of the engine: starts the worker, fills its store, runs one statement at a time, and replaces
// the worker when a statement passes its time limit or the person presses Stop.
//
//   const engine = new Engine();
//   engine.addEventListener('state', (e) => ...);        // e.detail: { state, ... }
//   await engine.start({ steps, tables });               // boot and fill
//   const r = await engine.run('PROFILE MATCH ...', { limitMs: 20000 });
//   r.status: 'ok' (envelope, rowsTotal, jsonLength, wallMs) | 'too-large' | 'stopped' (reason, afterMs) | 'failed' (message)
//   r.reason of 'stopped': 'limit' (the time limit), 'stop' (the person), 'trap' (Relate's engine threw: message says what)

const DEFAULT_LIMIT_MS = 20000;

export class Engine extends EventTarget {
  constructor({ workerUrl = new URL('./engine-worker.js', import.meta.url) } = {}) {
    super();
    this.workerUrl = workerUrl;
    this.worker = null;
    this.nextId = 1;
    this.pending = new Map();      // id -> { resolve, reject, onProgress }
    this.queue = Promise.resolve(); // statements run one at a time
    this.ready = null;             // resolves when the store is filled
    this.dataset = null;           // { steps, tables } of the current data set
    this.applied = [];             // statements applied on top of the data set (remedies); run again after a restart
    this.current = null;           // the run in flight: { stop(reason) }
    this.info = { state: 'idle' };
  }

  #emit(state, extra = {}) {
    this.info = { state, ...extra };
    this.dispatchEvent(new CustomEvent('state', { detail: this.info }));
  }

  #spawn() {
    this.worker = new Worker(this.workerUrl, { type: 'module' });
    this.worker.onmessage = ({ data }) => {
      const entry = this.pending.get(data.id);
      if (!entry) return;
      if (data.type === 'progress') { entry.onProgress?.(data); return; }
      this.pending.delete(data.id);
      if (data.type === 'done') entry.resolve(data.result);
      else entry.reject(Object.assign(new Error(data.message), { trap: data.trap }));
    };
    this.worker.onerror = (event) => {
      const error = new Error(event.message || 'The engine worker failed to start.');
      for (const entry of this.pending.values()) entry.reject(error);
      this.pending.clear();
    };
  }

  #request(type, payload = {}, onProgress) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onProgress });
      this.worker.postMessage({ id, type, ...payload });
    });
  }

  /** Ends the worker; everything still waiting on it is rejected. */
  #end() {
    if (this.worker) this.worker.terminate();
    this.worker = null;
    for (const entry of this.pending.values()) entry.reject(new Error('The engine worker was ended.'));
    this.pending.clear();
  }

  async #bootAndFill() {
    this.#spawn();
    this.#emit('booting');
    const boot = await this.#request('boot');
    this.#emit('filling', { done: 0, total: 1 });
    const fill = await this.#request('load', this.dataset, (p) => this.#emit('filling', { done: p.done, total: p.total, step: p.step, to: p.to }));
    for (const statement of this.applied) await this.#request('run', { statement, keepRows: 0 });
    this.booted = boot;
    this.filled = fill;
    this.#emit('ready', { bootMs: boot.ms, fillMs: fill.ms, counts: fill.counts, components: boot.components, reapplied: this.applied.length });
  }

  /**
   * Ends the worker, starts another and fills it. A fill that this one replaces is rejected, and says nothing:
   * it was replaced on purpose, so the engine is not broken. Only the fill in flight reports that it failed.
   */
  #fill() {
    this.#end();
    const ready = this.ready = this.#bootAndFill();
    ready.catch((error) => { if (this.ready === ready) this.#emit('broken', { message: error.message }); });
    return ready;
  }

  /** Resolves when the store is filled. A fill that was replaced is not waited for: the one that replaced it is. */
  async #filled() {
    for (;;) {
      const ready = this.ready;
      try { await ready; return; } catch (error) { if (this.ready === ready) throw error; }
    }
  }

  /** Boots a worker and fills its store with a data set. Resolves when the store is ready. */
  start(dataset) {
    this.dataset = dataset;
    this.applied = [];
    return this.#fill();
  }

  /** Replaces the worker and fills the store again, with the remedies that had been applied. */
  #restart() { return this.#fill(); }

  /**
   * Runs one statement. Never rejects: the result says what happened, also when the engine could not be started.
   * A statement's own error is in result.envelope.error, as Relate reports it.
   */
  run(statement, { params = null, limitMs = DEFAULT_LIMIT_MS, keepRows, render = false, pathsCap = 0 } = {}) {
    return this.#call('run', { statement, params, keepRows, render, pathsCap }, limitMs, (r) => (r.tooLarge ? { status: 'too-large', jsonLength: r.jsonLength, wallMs: r.wallMs } : { status: 'ok', ...r }));
  }

  /**
   * Asks whether a script's statements are accepted, each in order, on a scratch store of the worker's: the store
   * in use is not touched. Resolves like run(): status 'ok' with { ok: true, statements, counts } or
   * { ok: false, at, of, error } (the number of the statement Relate refused, and its message), or 'stopped'.
   */
  check(statements, { limitMs = DEFAULT_LIMIT_MS } = {}) {
    return this.#call('check', { statements }, limitMs, (r) => ({ status: 'ok', ...r }));
  }

  /** One request to the worker, in its turn, with a time limit; `done` makes the result of a reply. */
  #call(type, payload, limitMs, done) {
    const task = async () => {
      try { await this.#filled(); } catch (error) { return { status: 'failed', message: error.message }; }
      const started = performance.now();
      return new Promise((resolve) => {
        let settled = false;
        const settle = (value) => { if (!settled) { settled = true; clearTimeout(timer); this.current = null; resolve(value); } };
        const stop = (reason) => {
          if (settled) return;
          const afterMs = performance.now() - started;
          this.#restart();
          settle({ status: 'stopped', reason, afterMs, limitMs });
        };
        const timer = limitMs > 0 ? setTimeout(() => stop('limit'), limitMs) : null;
        this.current = { stop };
        this.#request(type, payload).then(
          (r) => settle(done(r)),
          (error) => {
            if (settled) return;                       // the worker was ended by stop(): already reported
            // Relate's engine threw on the statement: this worker's store is not used again.
            if (error.trap) { this.#restart(); settle({ status: 'stopped', reason: 'trap', message: error.message, afterMs: performance.now() - started, limitMs }); }
            else settle({ status: 'failed', message: error.message });
          },
        );
      });
    };
    const result = this.queue.then(task, task);
    this.queue = result.catch(() => {});
    return result;
  }

  /** Ends the statement in flight, if any. The store is filled again. */
  stop() { this.current?.stop('stop'); }

  /** Replaces the worker and fills the store again, for when the store may no longer be what the data set holds. */
  refill() { return this.#restart(); }

  /** Runs a statement that changes the store on purpose (a remedy) and remembers it for restarts. */
  async apply(statement) {
    const result = await this.run(statement, { keepRows: 0 });
    if (result.status === 'ok' && !result.envelope.error) this.applied.push(statement);
    return result;
  }

  /** Forgets an applied statement, so that it is not run again after a restart (its effect is undone by the caller). */
  unapply(statement) { this.applied = this.applied.filter((s) => s !== statement); }

  /** Every node and relationship in the store, read back for the drawing. */
  snapshot() {
    const task = async () => { await this.#filled(); return this.#request('snapshot'); };
    const result = this.queue.then(task, task);
    this.queue = result.catch(() => {});
    return result;
  }
}
