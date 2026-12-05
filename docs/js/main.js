// Wires the page: starts Relate on a worker, fills the store, draws the graph as read back from the store, runs
// a statement (EXPLAIN, PROFILE, then the lens) and hands the run record to the map and the panels.
import { Engine } from './engine.js';
import { number } from './format.js';
import { hopModel } from './hops.js';
import { GraphMap, hopColor } from './map.js';
import { runStatement } from './pipeline.js';
import { el, renderHops, renderNotices, renderPlan, renderResult, renderTimings } from './views.js';

const $ = (id) => document.getElementById(id);

const engine = new Engine();
const state = {
  ready: false,       // the store is filled and no statement is running
  busy: false,        // a statement is running
  dataset: null,      // the entry of data/datasets.json in use
  tables: null,       // the data file's tables, as sent to the store
  examples: [],
  current: null,      // the run record on screen
  graph: null,        // a promise of the graph as read back from the store: { nodes, ends, rels }
  runs: [],           // every run record of this visit, oldest first
  selected: null,     // the operator number marked in the plan
  lighting: { hop: 0, hops: 0, playing: false, done: true, fading: false },
};

/** What the tooltip says about a node: its name, what it is, a few of its properties, and when a path first reached it. */
function describe(node, firstReached) {
  if (!node) return [];
  const p = node.properties;
  const lines = [String(p.name ?? p.title ?? `${node.labels.join(':')} ${node.id}`)];
  const place = [p.iata ?? p.icao, [p.city, p.country].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
  lines.push(place || node.labels.map((l) => ':' + l).join(''));
  if (firstReached === 0) lines.push('A start of the lit paths');
  else if (firstReached !== undefined) lines.push(`First reached at hop ${firstReached}`);
  return lines;
}

const map = new GraphMap($('map'), { describe, onState: (lighting) => { state.lighting = lighting; drawLighting(); } });
window.hopByHop = { engine, state, map };   // for the browser check and the console

// ---- Engine state -------------------------------------------------------------------------------------------

function setControls() {
  $('run').disabled = !state.ready || state.busy;
  $('explain').disabled = !state.ready || state.busy;
  $('stop').disabled = !state.busy;
  for (const button of document.querySelectorAll('#examples button')) button.disabled = !state.ready || state.busy;
}

engine.addEventListener('state', ({ detail }) => {
  const status = $('status'), fill = $('fill');
  state.ready = detail.state === 'ready';
  if (detail.state === 'booting') { status.textContent = 'Starting Relate in this tab…'; if (state.tables) map.fillBegin(state.tables); }
  else if (detail.state === 'filling') {
    status.textContent = `Filling the store${detail.step ? `: ${detail.step}` : ''}…`; fill.hidden = false; fill.max = detail.total; fill.value = detail.done;
    map.fillBatch(detail.step, detail.to);
  } else if (detail.state === 'ready') {
    fill.hidden = true;
    const relate = detail.components.find((c) => c.name === 'Relate');
    const d = state.dataset;
    status.textContent = `Relate ${relate ? relate.versions.join(', ') : ''} is running in this tab: ${number(detail.counts.nodes)} ${d?.nodeWord ?? 'nodes'} and ${number(detail.counts.relationships)} ${d?.relationshipWord ?? 'relationships'}, filled in ${(detail.fillMs / 1000).toFixed(1)} s.`
      + (detail.reapplied ? ` ${number(detail.reapplied)} applied ${detail.reapplied === 1 ? 'statement was' : 'statements were'} run again.` : '');
    $('changed').hidden = true;
    readGraph();
  } else if (detail.state === 'broken') { fill.hidden = true; status.textContent = `Relate could not be started: ${detail.message}`; }
  setControls();
});

/**
 * Reads the graph back from the store and draws it: the map and the hop model use what the store holds, not the
 * data file. Done when the store has been filled and after any statement that changed it.
 */
function readGraph() {
  state.graph = engine.snapshot().then((snapshot) => {
    const graph = { nodes: new Map(snapshot.nodes.map((n) => [n.id, n])), ends: new Map(snapshot.rels.map((r) => [r.id, [r.start, r.end]])), rels: snapshot.rels, ms: snapshot.ms };
    graph.notDrawn = map.setGraph(graph);
    return graph;
  });
  state.graph.catch(() => {});
  return state.graph;
}

// ---- Panels and lighting ------------------------------------------------------------------------------------

function selectOperator(id) {
  state.selected = id;
  draw();
  document.getElementById(`op-${id}`)?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

function drawHops() {
  renderHops($('hops'), state.current, { nodeWord: state.dataset?.nodeWord ?? 'nodes', colorOf: hopColor, current: state.lighting.hops ? state.lighting.hop : null, onHop: (hop) => map.showUpTo(hop) });
}

function draw() {
  const record = state.current;
  renderTimings($('timings'), record);
  renderPlan($('plan'), record, { selected: state.selected, onSelect: (id) => { state.selected = id; draw(); } });
  renderNotices($('notices'), record, { onSelect: selectOperator });
  drawHops();
  renderResult($('result'), record);
}

/** The controls under the map and the line that says where the lighting is. */
function drawLighting() {
  const l = state.lighting, any = l.hops > 0;
  $('play').disabled = !any; $('play').textContent = l.playing ? 'Pause' : 'Play';
  $('prev').disabled = !any || l.playing || l.hop === 0;
  $('next').disabled = !any || l.playing || l.hop >= l.hops;
  $('replay').disabled = !any;
  $('fit').disabled = !any && !state.current?.lens?.nodes?.length;
  $('hopstate').textContent = !any ? ''
    : l.playing ? `Hop ${Math.min(l.hop + 1, l.hops)} of ${l.hops} is ${l.fading ? 'fading in' : 'travelling'}…`
    : l.hop === 0 ? `Nothing lit yet: ${l.hops} ${l.hops === 1 ? 'hop' : 'hops'} to play.`
    : `Lit: ${l.hop === l.hops ? `all ${l.hops} ${l.hops === 1 ? 'hop' : 'hops'}` : `hops 1 to ${l.hop} of ${l.hops}`}.`;
  drawHops();
}

/** Puts a finished run's paths on the map. */
function light(record) {
  if (record?.hops) map.setPaths(record.hops);
  else if (record?.lens?.source === 'elements') map.setElements({ nodes: record.lens.nodes, rels: record.lens.rels });
  else map.clearLit();
}

function say(text) { $('runstate').textContent = text; }

// ---- Running ------------------------------------------------------------------------------------------------

async function run({ explainOnly = false } = {}) {
  const text = $('statement').value;
  if (!text.trim() || !state.ready || state.busy) return;
  const limitMs = Math.min(120, Math.max(1, Number($('limit').value) || 20)) * 1000;
  state.busy = true; state.selected = null; setControls();
  map.clearLit();
  const started = performance.now();
  const ticker = setInterval(() => say(`Running… ${((performance.now() - started) / 1000).toFixed(1)} s. Stop ends it.`), 100);
  say('Asking Relate to explain the statement…');
  let record;
  try {
    record = await runStatement(engine, text, { limitMs, explainOnly, onStage: (stage, partial) => { state.current = partial; draw(); } });
    // A statement that changed the store: read the graph again, and say that the store is no longer the data set.
    const changed = Object.values(record.profile?.stats ?? {}).some((v) => v);
    if (changed) { $('changed').hidden = false; readGraph(); }
    if (record.lens?.paths) record.hops = hopModel(record.lens.paths, (await state.graph).ends);
    else if (record.lens) await state.graph;
  } finally {
    clearInterval(ticker);
    state.busy = false;
  }
  state.current = record;
  state.runs.push(record);
  draw();
  light(record);
  say(record.status === 'ok' ? `Run ${record.id} finished: ${number(record.rowsTotal)} ${record.rowsTotal === 1 ? 'row' : 'rows'}.`
    : record.status === 'explained' ? `Run ${record.id}: explained, not run.`
    : record.status === 'error' ? `Run ${record.id}: Relate refused the statement.`
    : record.status === 'stopped' ? `Run ${record.id} was stopped, and the store was filled again.`
    : `Run ${record.id} did not finish.`);
  setControls();
}

$('run').addEventListener('click', () => run());
$('explain').addEventListener('click', () => run({ explainOnly: true }));
$('stop').addEventListener('click', () => engine.stop());
$('refill').addEventListener('click', () => { if (!state.busy) { map.clearLit(); engine.refill(); } });
$('statement').addEventListener('keydown', (event) => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); run(); } });

// The hop colours differ between the light and the dark scheme: the table's swatches follow the map.
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => drawHops());

$('play').addEventListener('click', () => (state.lighting.playing ? map.pause() : map.play()));
$('prev').addEventListener('click', () => map.step(-1));
$('next').addEventListener('click', () => map.step(1));
$('replay').addEventListener('click', () => map.replay());
$('speed').addEventListener('change', (event) => map.setSpeed(Number(event.target.value) || 1));
$('fit').addEventListener('click', () => map.fitLit());
$('world').addEventListener('click', () => map.world());
$('zoomin').addEventListener('click', () => map.zoom(1.5));
$('zoomout').addEventListener('click', () => map.zoom(1 / 1.5));

// ---- Data set and examples ----------------------------------------------------------------------------------

function drawExamples() {
  $('examples').replaceChildren(...state.examples.map((x) => el('li', {},
    el('button', { type: 'button', 'data-example': x.n, disabled: true, onclick: () => { $('statement').value = x.statement; $('example-note').textContent = x.shows; run(); } },
      el('span', { class: 'n', text: x.n }), el('span', { text: x.title })))));
}

async function open(name) {
  const json = (path) => fetch(path).then((r) => { if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`); return r.json(); });
  const list = await json('data/datasets.json');
  const entry = list.datasets.find((d) => d.name === name);
  if (!entry) throw new Error(`There is no data set named ${name}.`);
  state.dataset = entry;
  $('credit').replaceChildren(entry.credit, ' ', el('a', { href: entry.creditUrl, rel: 'noopener', text: 'Source' }));
  const [data, load, examples] = await Promise.all([json(entry.data), json(entry.load), json(entry.examples)]);
  state.examples = examples.examples;
  state.tables = data;
  drawExamples();
  if (!$('statement').value.trim()) { $('statement').value = state.examples[0].statement; $('example-note').textContent = state.examples[0].shows; }
  await engine.start({ steps: load.steps, tables: data });
}

draw();
drawLighting();
try { await open('flights'); } catch (error) { $('status').textContent = `The data could not be loaded: ${error.message}`; }
