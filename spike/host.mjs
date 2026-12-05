// Runs statements on a worker thread with a time limit. When the limit passes, the thread is ended and a new one
// is started and filled again; the statement is reported as stopped.
import { Worker } from 'node:worker_threads';

export class Host {
  constructor() { this.worker = null; this.next = 1; }
  async start() {
    this.worker = new Worker(new URL('./engine-worker.mjs', import.meta.url));
    const t = performance.now();
    await new Promise((resolve, reject) => { this.worker.once('message', (m) => (m.ready ? resolve(m) : reject(new Error('worker did not start')))); this.worker.once('error', reject); });
    this.loadMs = performance.now() - t;
  }
  /** Resolves to the parsed envelope, with _wall_ms and _bytes; or to { stopped: true, after_ms } when the limit passed. */
  async run(statement, params, limitMs = 20000) {
    if (!this.worker) await this.start();
    const id = this.next++;
    const worker = this.worker;
    return new Promise((resolve) => {
      const timer = setTimeout(async () => {
        worker.off('message', onMessage);
        await worker.terminate();
        this.worker = null;
        resolve({ stopped: true, after_ms: limitMs });
      }, limitMs);
      const onMessage = (m) => {
        if (m.id !== id) return;
        clearTimeout(timer); worker.off('message', onMessage);
        const t = performance.now(); const env = JSON.parse(m.text);
        env._wall_ms = +m.wall.toFixed(2); env._bytes = m.text.length; env._parse_json_ms = +(performance.now() - t).toFixed(2);
        resolve(env);
      };
      worker.on('message', onMessage);
      worker.postMessage({ id, statement, params });
    });
  }
  async stop() { if (this.worker) await this.worker.terminate(); this.worker = null; }
}

/** A plan as an indented outline: operator, details, estimated and actual rows, time, and every counter that is not zero. */
export function outline(node, depth = 0, out = []) {
  const a = node.actual;
  const extra = a ? Object.entries({ db_hits: a.db_hits, hops: a.hops, neighbor_walks: a.neighbor_walks, node_reads: a.node_reads, seek_ms: a.seek_ms, walk_ms: a.walk_ms, loops: a.loops, memory_bytes: a.memory_bytes, batched: a.batched, zone_skips: a.zone_skips })
    .filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join(' ') : '';
  const fr = a?.frontier && Object.entries(a.frontier).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join(' ');
  out.push(`${'  '.repeat(depth)}${node.operator} [${node.details}] est=${node.estimated_rows}(${node.estimate_provenance}) ${a ? `rows=${a.rows} time=${a.time_ms} total=${a.total_time_ms}` : 'not run'} ${extra}${fr ? ` | frontier: ${fr}` : ''}${a?.frontier_decline ? ` | frontier_decline=${a.frontier_decline}` : ''}${a?.kernel ? ` | kernel=${JSON.stringify(a.kernel)}` : ''}${a?.start ? ` | start=${JSON.stringify(a.start)}` : ''}${node.fused_into != null ? ` | fused_into=${JSON.stringify(node.fused_into)}` : ''}${node.fused_metrics != null ? ` | fused_metrics=${JSON.stringify(node.fused_metrics)}` : ''}${node.body_of != null ? ` | body_of=${JSON.stringify(node.body_of)}` : ''}${node.identifiers?.length ? ` | ids=${node.identifiers.join(',')}` : ''}${node.warnings?.length ? ` | WARN ${node.warnings.map((w) => w.title).join('; ')}` : ''}`);
  for (const c of node.children || []) outline(c, depth + 1, out);
  return out;
}

/** Prints one probe: a line of timings, the plan outline if there is one, the notices, and up to `show` rows. */
export async function probe(host, title, statement, { params = null, limit = 20000, show = 0, width = 200 } = {}) {
  const env = await host.run(statement, params, limit);
  const pad = title.padEnd(56);
  if (env.stopped) { console.log(`${pad} STOPPED after ${env.after_ms} ms (thread ended, store filled again on next run)`); return env; }
  if (env.error) { console.log(`${pad} ERROR ${JSON.stringify(env.error).slice(0, 400)}`); return env; }
  const one = env.rows.length === 1 ? ' ' + JSON.stringify(env.rows[0]).slice(0, width) : '';
  console.log(`${pad} rows ${String(env.rows.length).padStart(6)}  wall ${String(env._wall_ms).padStart(9)} ms  execute ${String(env.execute_ms?.toFixed(2)).padStart(9)}  plan ${env.plan_ms?.toFixed(2)}  parse ${env.parse_ms?.toFixed(2)}  json ${String(env._bytes).padStart(9)} B (${env._parse_json_ms} ms to parse)  cache ${env.plan_cache}${one}`);
  if (env.plan) console.log(outline(env.plan.root).map((l) => '      ' + l).join('\n'));
  if (env.notifications?.length) console.log('      notices: ' + env.notifications.map((n) => `[${n.code}] ${n.title} -> operator ${n.operator_id} | ${n.description} | remedy: ${n.remedy}`).join('\n               '));
  if (show && env.rows.length > 1) env.rows.slice(0, show).forEach((r) => console.log('        ' + JSON.stringify(r).slice(0, width)));
  return env;
}
