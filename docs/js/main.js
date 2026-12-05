// The page so far: it starts Relate on a worker, fills the store with the flights data, and runs a statement
// with PROFILE, printing Relate's timings, the first rows and the plan as text. The map and the panels of the
// design are not built yet; this is the base they will stand on.
import { Engine } from './engine.js';

const $ = (id) => document.getElementById(id);
const fmt = new Intl.NumberFormat('en-GB');
const ms = (x) => (x == null ? 'not reported' : x < 10 ? `${x.toFixed(2)} ms` : `${Math.round(x)} ms`);

const engine = new Engine();
const state = { ready: false, dataset: null, last: null };
window.hopByHop = { engine, state };   // for the browser check and the console

engine.addEventListener('state', ({ detail }) => {
  const status = $('status'), fill = $('fill');
  state.ready = detail.state === 'ready';
  $('run').disabled = !state.ready;
  if (detail.state === 'booting') status.textContent = 'Starting Relate in this tab…';
  else if (detail.state === 'filling') { status.textContent = `Filling the store… ${detail.step ?? ''}`; fill.hidden = false; fill.max = detail.total; fill.value = detail.done; }
  else if (detail.state === 'ready') {
    fill.hidden = true;
    const relate = detail.components.find((c) => c.name === 'Relate');
    status.textContent = `Relate ${relate ? relate.versions.join(', ') : ''} is running in this tab. ${fmt.format(detail.counts.nodes)} airports and ${fmt.format(detail.counts.relationships)} routes, filled in ${(detail.fillMs / 1000).toFixed(1)} s.`
      + (detail.reapplied ? ` ${detail.reapplied} applied statement(s) were run again.` : '');
  } else if (detail.state === 'broken') { fill.hidden = true; status.textContent = `Relate could not be started: ${detail.message}`; }
});

/** A plan as indented text: operator, details, estimated and actual rows, own time. */
function outline(node, depth = 0, lines = [], counter = { n: 0 }) {
  const id = counter.n++;
  const a = node.actual;
  lines.push(`${'  '.repeat(depth)}#${id} ${node.operator}  [${node.details}]  estimated ${node.estimated_rows ?? 'none'}${a ? `, actual ${fmt.format(a.rows)} rows, ${ms(a.time_ms)}` : ', not run'}${a?.kernel?.rung ? `, kernel ${a.kernel.rung}` : ''}${a?.frontier_decline ? `, frontier_decline ${a.frontier_decline}` : ''}${node.fused_into != null ? `, fused into #${node.fused_into}` : ''}`);
  for (const child of node.children || []) outline(child, depth + 1, lines, counter);
  return lines;
}

async function loadDataset(name) {
  const list = await (await fetch('data/datasets.json')).json();
  const entry = list.datasets.find((d) => d.name === name);
  const [data, load] = await Promise.all([fetch(entry.data).then((r) => r.json()), fetch(entry.load).then((r) => r.json())]);
  state.dataset = entry;
  $('credit').textContent = entry.credit;
  return { steps: load.steps, tables: data };
}

async function run() {
  const statement = $('statement').value.trim().replace(/^(PROFILE|EXPLAIN)\s+/i, '');
  if (!statement) return;
  const limitMs = Math.max(1, Number($('limit').value) || 20) * 1000;
  const out = $('out');
  $('run').disabled = true; $('stop').disabled = false;
  out.textContent = 'Running…';
  const result = await engine.run('PROFILE ' + statement, { limitMs });
  $('stop').disabled = true; $('run').disabled = !state.ready;
  state.last = result;
  if (result.status === 'stopped') {
    out.textContent = result.reason === 'limit'
      ? `Stopped after ${(result.afterMs / 1000).toFixed(1)} s: the statement passed the limit of ${result.limitMs / 1000} s. The store is being filled again.`
      : result.reason === 'trap' ? `Relate stopped with an error it cannot recover from (${result.message}). The store is being filled again.`
      : `Stopped by you after ${(result.afterMs / 1000).toFixed(1)} s. The store is being filled again.`;
    return;
  }
  if (result.status === 'too-large') { out.textContent = `The result is ${fmt.format(result.jsonLength)} characters of JSON, too large to show.`; return; }
  if (result.status === 'failed') { out.textContent = `The statement could not be run: ${result.message}`; return; }
  const e = result.envelope;
  if (e.error) { out.textContent = String(e.error); return; }
  const lines = [
    `This run, in this browser: parse ${ms(e.parse_ms)}, plan ${ms(e.plan_ms)}, execute ${ms(e.execute_ms)}, in all ${ms(e.elapsed_ms)}. plan_cache: ${e.plan_cache}.`,
    `${fmt.format(result.rowsTotal)} row(s)${result.rowsTotal > e.rows.length ? `, the first ${fmt.format(e.rows.length)} kept` : ''}.`,
    '',
    ...e.rows.slice(0, 20).map((row) => JSON.stringify(row)),
    ...(e.rows.length > 20 ? [`… ${fmt.format(e.rows.length - 20)} more`] : []),
    '',
    'Plan, as Relate reports it:',
    ...(e.plan ? outline(e.plan.root) : ['(no plan)']),
    '',
    ...(e.notifications?.length ? ['Notices:', ...e.notifications.map((n) => `  ${n.title} (operator #${n.operator_id}): ${n.description}\n    remedy: ${n.remedy}`)] : ['No notices.']),
  ];
  out.textContent = lines.join('\n');
}

$('run').addEventListener('click', run);
$('stop').addEventListener('click', () => engine.stop());
$('statement').addEventListener('keydown', (event) => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); run(); } });

try {
  await engine.start(await loadDataset('flights'));
} catch (error) {
  $('status').textContent = `The data could not be loaded: ${error.message}`;
}
