// Wires the page: starts Relate on a worker, fills the store, draws the graph as read back from the store, runs
// a statement (EXPLAIN, PROFILE, then the lens) and hands the run record to the map and the panels. Every run is
// kept, so that two can be put side by side; a notice's remedy is applied with a before and an after.
import { decode, encode } from './address.js';
import { Engine } from './engine.js';
import { number } from './format.js';
import { hopModel } from './hops.js';
import { GraphMap, hopColor } from './map.js';
import { indexesOf, runStatement } from './pipeline.js';
import { engineStopped, haltedAt, remedyOutcome } from './runs.js';
import { el, renderCompare, renderHops, renderNotices, renderPlan, renderResult, renderRuns, renderTimings } from './views.js';

const $ = (id) => document.getElementById(id);
const REPEATS = 5;

const engine = new Engine();
const state = {
  ready: false,       // the store is filled
  busy: false,        // a statement, or a sequence of them, is running, or a data set is being opened
  opening: false,     // a data set is being opened: its files are loading or its store is filling
  dataset: null,      // the entry of data/datasets.json in use
  tables: null,       // the data file's tables, as sent to the store
  examples: [],
  current: null,      // the run record on screen
  graph: null,        // a promise of the graph as read back from the store: { nodes, ends, rels }
  runs: [],           // every run record of this visit, oldest first
  selected: null,     // the operator number marked in the plan
  lighting: { hop: 0, hops: 0, playing: false, done: true, fading: false },
  pinA: null, pinB: null,   // the ids of the two runs put side by side
  outcome: null,      // what applying a remedy did: { a, b, remedy, text, ... } for the runs it compared
  baseIndexes: null,  // the indexes the data set ships with
  indexes: null,      // the indexes in the store now
  added: new Map(),   // index name → the applied statement that created it
  rabbitHops: 0,      // how many hops the rabbit in the header has taken
};

/** What the tooltip says about a node: its name, what it is, and when a lit path first reached it. */
function describe(node, firstReached) {
  if (!node) return [];
  const p = node.properties;
  const lines = [String(p.name ?? p.title ?? `${node.labels.join(':')} ${node.id}`)];
  const place = [p.iata ?? p.icao, [p.city, p.country].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
  lines.push(place || node.labels.map((l) => ':' + l).join(''));
  if (firstReached === 0) lines.push('A start of the lit paths');
  else if (firstReached !== undefined) lines.push(`First reached at hop ${firstReached}`);
  if (state.dataset?.askFrom) lines.push(state.dataset.askFrom.hint);
  return lines;
}

/**
 * Pressing a node on the map asks the data set's question from it. The statement is the data set's own text
 * with the node's code (checked against a pattern) or its whole-number id put in; it is shown in the box and run.
 */
function askFrom(node) {
  const ask = state.dataset?.askFrom;
  if (!ask || !node || !state.ready || state.busy) return;
  const code = node.properties[ask.property], id = node.properties[ask.fallbackProperty];
  const key = typeof code === 'string' && new RegExp(ask.pattern).test(code) ? `${ask.property}: '${code}'` : Number.isInteger(id) ? `${ask.fallbackProperty}: ${id}` : null;
  if (key === null) return;
  setStatement(ask.statement.replace('KEY', key));
  run();
}

/** The rabbit in the header takes a hop each time a hop starts on the map, if that is switched on. */
function hopRabbit() {
  if (!$('rabbit').checked || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const rabbit = document.querySelector('.logo .rabbit');
  rabbit.classList.remove('hopping');
  rabbit.getBoundingClientRect();          // so that the animation starts again
  rabbit.classList.add('hopping');
  state.rabbitHops++;
}

const map = new GraphMap($('map'), { describe, onPick: askFrom, onState: (lighting) => { state.lighting = lighting; if (lighting.playing) hopRabbit(); drawLighting(); } });
window.hopByHop = { engine, state, map };   // for the browser check and the console

// ---- Engine state -------------------------------------------------------------------------------------------

/**
 * Marks the step the page is at, in the header: 1 until a question has been run, 2 while it runs and its hops
 * play, 3 when there is something to read. The example whose run is on screen is marked in the list.
 */
function setStep() {
  const running = state.busy && !state.opening;
  const step = state.runs.length === 0 && !running ? 1 : running || state.lighting.playing ? 2 : 3;
  $('steps').dataset.active = String(step);
  const shown = state.current ? exampleOf(state.current.statement)?.n ?? null : null;
  for (const button of document.querySelectorAll('#examples button')) button.classList.toggle('is-shown', Number(button.dataset.example) === shown);
}

function setControls() {
  setStep();
  const idle = state.ready && !state.busy;
  $('run').disabled = !idle; $('explain').disabled = !idle; $('repeat').disabled = !idle;
  $('stop').disabled = !state.busy;
  $('dataset').disabled = !idle;
  for (const button of document.querySelectorAll('#examples button, #notices .apply, #indexes button')) button.disabled = !idle;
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
    refreshIndexes();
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
    // A relationship that touches a node without a position has nowhere to be drawn either.
    const one = graph.notDrawn === 1, undrawn = graph.rels.length - map.stats().relationships;
    $('mapnote').textContent = graph.notDrawn ? `${number(graph.notDrawn)} of the store's ${number(graph.nodes.size)} nodes ${one ? 'has' : 'have'} no position (lat and lon, or x and y) and ${one ? 'is' : 'are'} not drawn`
      + `${undrawn ? `, nor ${undrawn === 1 ? 'is the 1 relationship that touches' : `are the ${number(undrawn)} relationships that touch`} ${one ? 'it' : 'them'}` : ''}.` : '';
    return graph;
  });
  state.graph.catch(() => {});
  return state.graph;
}

/** Asks Relate which indexes the store has, and shows them; one added here can be removed again. */
async function refreshIndexes() {
  const names = await indexesOf(engine);
  if (names === null) return;
  state.indexes = names;
  if (state.baseIndexes === null) state.baseIndexes = names.filter((n) => !state.added.has(n));
  const box = $('indexes');
  const extra = names.filter((n) => !state.baseIndexes.includes(n));
  box.replaceChildren(`Indexes in the store, as Relate lists them: ${state.baseIndexes.length ? state.baseIndexes.join(', ') : 'none'}.`,
    ...(extra.length ? [' Added here: ', ...extra.flatMap((name) => [el('code', { text: name }), ' ', el('button', { type: 'button', 'data-index': name, text: 'Remove', onclick: () => removeIndex(name) }), ' '])] : []));
  setControls();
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

const runById = (id) => state.runs.find((r) => r.id === id) ?? null;

function drawRuns() {
  renderRuns($('runs'), state.runs, { current: state.current?.id ?? null, a: state.pinA, b: state.pinB, onShow: showRun, onPin: pin });
  const a = runById(state.pinA), b = runById(state.pinB);
  renderCompare($('compare'), a, b, state.outcome && a && b && state.outcome.a === a.id && state.outcome.b === b.id ? state.outcome : null);
}

function draw() {
  const record = state.current;
  renderTimings($('timings'), record);
  renderPlan($('plan'), record, { selected: state.selected, onSelect: (id) => { state.selected = id; draw(); } });
  renderNotices($('notices'), record, { onSelect: selectOperator, onApply: applyRemedy });
  drawHops();
  renderResult($('result'), record);
  drawRuns();
  setControls();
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
  setStep();
  drawHops();
}

/**
 * What to say over the map when a run gives no hop to play: [headline, explanation], or null when hops play.
 * A run that lights nothing looks like a run that did nothing, so the reason is said where the reader looks.
 */
function mapMessage(record) {
  const lens = record?.lens;
  if (!lens) return record?.status === 'error' ? ['Relate refused the statement.', 'Its message is under Result.'] : null;
  const note = exampleOf(record.statement)?.shows ?? '';
  const nodeWord = state.dataset?.nodeWord ?? 'nodes';
  if (lens.source === 'none') return ['Nothing lights up.', lens.why];
  if (lens.source === 'elements') return ['No hops to play.', `The statement gives no paths the page can order, so the ${number(lens.nodes.length)} nodes and ${number(lens.rels.length)} relationships in its rows are marked together.`];
  if (lens.paths.length === 0) return ['Nothing lights up: no path matches.', `Relate found no path for this pattern, so there is no hop to show. ${note}`];
  if (record.hops && record.hops.hops.length === 0) {
    const starts = number(record.hops.starts.size);
    // That the statement matches nodes only is said only when its text holds no relationship pattern anywhere.
    if (lens.source === 'statement' && lens.statementWalks === false) return ['No relationship is walked.', `This statement matches ${nodeWord} only, so the ${starts} it matches are ringed and nothing travels. ${note}`];
    // Otherwise only what is known: the paths that were lit hold no relationship. The statement may walk some
    // in a pattern the lighting does not follow (a subquery, or another pattern than the named one).
    const which = lens.source === 'result' ? 'The paths in the result' : `The paths that ${lens.inserted ? `the pattern the page named ${lens.pathVariable}` : lens.pathVariable} matched`;
    const elsewhere = lens.source === 'statement' && !lens.patternWalks ? ' The statement has a relationship pattern elsewhere, which the page did not light.' : '';
    return ['No relationship is lit.', `${which} hold no relationship, so only where they start is ringed (${starts} of the ${nodeWord}) and nothing travels.${elsewhere} ${note}`];
  }
  return null;
}

/** Puts a finished run's paths on the map, or says over the map why there are none. */
function light(record) {
  if (record?.hops) map.setPaths(record.hops);
  else if (record?.lens?.source === 'elements') map.setElements({ nodes: record.lens.nodes, rels: record.lens.rels });
  else map.clearLit();
  const message = mapMessage(record), box = $('mapmsg');
  box.hidden = message === null;
  if (message) { box.firstElementChild.textContent = message[0]; box.lastElementChild.textContent = message[1]; }
}

/** Shows an earlier run again: its panels and its paths. Nothing is run. */
function showRun(id) {
  const record = runById(id);
  if (!record || state.busy) return;
  state.current = record; state.selected = null;
  setStatement(record.statement);
  setAddress(record.statement);
  draw();
  light(record);
  say(`Showing run ${record.id} again. Nothing was run.`);
}

/** Puts a run on one side of the comparison; choosing the same run again takes it off. */
function pin(slot, id) {
  const key = slot === 'a' ? 'pinA' : 'pinB', other = slot === 'a' ? 'pinB' : 'pinA';
  state[key] = state[key] === id ? null : id;
  if (state[other] === state[key]) state[other] = null;
  drawRuns();
}

function say(text) { $('runstate').textContent = text; }

/** The example a statement is, if it is one of them as written; null otherwise. */
const exampleOf = (statement) => state.examples.find((x) => x.statement.trim() === statement.trim()) ?? null;

/** Puts a statement in the box, with the example's note if it is an example. */
function setStatement(statement) {
  $('statement').value = statement;
  $('example-note').textContent = exampleOf(statement)?.shows ?? '';
}

/** Makes the address carry the question on screen, so that copying it shares the question. */
function setAddress(statement) {
  const example = exampleOf(statement);
  const fragment = encode({ dataset: state.dataset.name, ...(example ? { example: example.n } : { statement }) });
  history.replaceState(null, '', fragment ?? location.pathname + location.search);
  $('share').disabled = fragment === null;
  $('share-note').textContent = fragment === null ? 'This statement is too long for a link.' : '';
}

// ---- Running ------------------------------------------------------------------------------------------------

/** Runs the statement in the box and shows the run. Returns its record. `held`: the caller keeps the page busy. */
async function run({ explainOnly = false, repeat = 1, label = null, held = false } = {}) {
  if (!state.ready || (state.busy && !held)) return null;
  // A phrase the data set knows stands for a statement: the statement replaces it in the box, and is what runs.
  const phrase = state.dataset?.phrases?.[$('statement').value.trim().toLowerCase()];
  if (phrase?.statement) { setStatement(phrase.statement); $('example-note').textContent = phrase.says; }
  const text = $('statement').value;
  if (!text.trim()) return null;
  const limitMs = Math.min(120, Math.max(1, Number($('limit').value) || 20)) * 1000;
  state.busy = true; state.selected = null; setControls();
  map.clearLit();
  $('mapmsg').hidden = true;
  if (!phrase) $('example-note').textContent = exampleOf(text)?.shows ?? '';
  const started = performance.now();
  let stage = '';
  const ticker = setInterval(() => say(`Running${stage}… ${((performance.now() - started) / 1000).toFixed(1)} s. Stop ends it.`), 100);
  say('Asking Relate to explain the statement…');
  let record;
  try {
    record = await runStatement(engine, text, { limitMs, explainOnly, repeat, label, onStage: (name, partial) => {
      stage = name === 'repeating' ? `, run ${partial.repeats.length + 1} of ${repeat}` : name === 'lighting' ? ', asking for the paths to light' : '';
      state.current = partial; draw();
    } });
    // A statement that changed the store: read the graph again, and say that the store is no longer the data set.
    if (wrote(record)) { $('changed').hidden = false; readGraph(); }
    if (record.lens?.paths) record.hops = hopModel(record.lens.paths, (await state.graph).ends);
    else if (record.lens) await state.graph;
  } finally {
    clearInterval(ticker);
    if (!held) state.busy = false;
  }
  state.current = record;
  state.runs.push(record);
  setAddress(record.statement);
  draw();
  light(record);
  const rows = `${number(record.rowsTotal)} ${record.rowsTotal === 1 ? 'row' : 'rows'}`;
  say(record.status === 'ok' && record.halted ? `Run ${record.id}: ${rows} from the run that finished. You stopped it ${haltedAt(record)}, and the store was filled again.`
    : record.status === 'ok' ? `Run ${record.id} finished: ${rows}${record.repeats?.length > 1 ? `, run ${record.repeats.length} times` : ''}.${record.notRepeated ? ' It was run once: a statement that writes to the store is not repeated.' : ''}`
    : record.status === 'explained' ? `Run ${record.id}: explained, not run.`
    : record.status === 'error' ? `Run ${record.id}: Relate refused the statement.`
    : engineStopped(record) ? `Run ${record.id}: Relate's engine stopped on this statement. The engine was started again and the store was filled again.`
    : record.status === 'stopped' ? `Run ${record.id} was stopped, and the store was filled again.`
    : `Run ${record.id} did not finish.`);
  return record;
}

/** True when a run's statement changed the store, by the stats Relate reported for it. */
const wrote = (record) => Object.values(record?.profile?.stats ?? {}).some((v) => v);

/** True when the person pressed Stop during a run: a sequence of runs ends there. */
const stoppedByPerson = (record) => Boolean(record?.halted) || (record?.status === 'stopped' && record.stopped?.reason === 'stop');

/**
 * Applies a notice's remedy with a before and an after: the statement on screen is run five times, the remedy
 * is run, the statement is run five times again, and the two runs are put side by side. What is said about the
 * outcome is built from those numbers. A statement that writes is not run again for this: each run would write
 * once more. Stop ends the whole sequence, wherever it is.
 */
async function applyRemedy(remedy) {
  if (!state.ready || state.busy || !state.current) return;
  setStatement(state.current.statement);
  state.busy = true; setControls();
  try {
    // The run on screen says whether the statement writes. If it was only explained, the run before the remedy says.
    const writes = wrote(state.current);
    let before = null;
    if (!writes) {
      before = await run({ repeat: REPEATS, label: 'before the remedy', held: true });
      if (stoppedByPerson(before)) { say('The remedy was not applied: you stopped the runs before it.'); return; }
      if (before?.status !== 'ok') { say('The remedy was not applied: the statement did not run to its end before it.'); return; }
    }
    say(`Applying: ${remedy}`);
    const known = new Set(await indexesOf(engine) ?? []);
    const applied = await engine.apply(remedy);
    if (applied.status === 'stopped') { say(`The remedy was not applied: ${applied.reason === 'stop' ? 'you stopped it' : applied.reason === 'trap' ? `Relate's engine stopped on it (${applied.message})` : 'it passed its time limit'}, and the store was filled again.`); return; }
    if (applied.status !== 'ok' || applied.envelope.error) { say(`Relate did not apply the remedy: ${applied.envelope?.error ?? applied.message ?? applied.status}`); return; }
    for (const name of (await indexesOf(engine)) ?? []) if (!known.has(name)) state.added.set(name, remedy);
    if (writes || before.notRepeated) {
      await refreshIndexes();
      say(`The remedy was applied. The statement writes to the store, so it was ${writes ? 'not run again' : 'run once before the remedy and not after it'}: there is no before and after to compare.`);
      return;
    }
    const after = await run({ repeat: REPEATS, label: 'after the remedy', held: true });
    if (!after) return;
    if (stoppedByPerson(after)) { await refreshIndexes(); say('The remedy was applied. You stopped the runs after it, so there is no before and after to compare.'); return; }
    state.pinA = before.id; state.pinB = after.id;
    state.outcome = { a: before.id, b: after.id, remedy, ...remedyOutcome(before, after) };
    await refreshIndexes();
    drawRuns();
    say(`The remedy was applied. Runs ${before.id} and ${after.id} are side by side under Runs.`);
    $('compare').scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  } finally {
    state.busy = false; setControls();
  }
}

/** Removes an index that a remedy added here, and forgets the remedy so that a refill does not bring it back. */
async function removeIndex(name) {
  if (!state.ready || state.busy) return;
  state.busy = true; setControls();
  try {
    // DROP INDEX takes no parameter for the name, so the name is quoted: in backticks, with each backtick doubled.
    const dropped = await engine.run(`DROP INDEX \`${name.replaceAll('`', '``')}\``, { keepRows: 0 });
    // Removed only if Relate says it removed one index: a statement can end without an error and remove nothing.
    if (dropped.status === 'ok' && !dropped.envelope.error && dropped.envelope.stats?.indexes_removed === 1) { engine.unapply(state.added.get(name)); state.added.delete(name); say(`The index ${name} was removed.`); }
    else {
      const message = dropped.envelope?.error ?? dropped.message ?? (dropped.status === 'ok' ? null : dropped.status);
      say(`The index ${name} was not removed${message ? `: ${String(message).split('\n')[0]}` : '.'}`);
    }
    await refreshIndexes();
  } finally {
    state.busy = false; setControls();
  }
}

$('run').addEventListener('click', () => run());
$('explain').addEventListener('click', () => run({ explainOnly: true }));
$('repeat').addEventListener('click', () => run({ repeat: REPEATS }));
$('stop').addEventListener('click', () => engine.stop());
// Not while the store is being filled: a second press would only start the same fill again.
$('refill').addEventListener('click', () => { if (!state.busy && state.ready) { map.clearLit(); engine.refill(); } });
$('statement').addEventListener('keydown', (event) => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); run(); } });
$('share').addEventListener('click', async () => {
  // The address already carries the last run's question. Copy it, or show it to be copied by hand.
  try { await navigator.clipboard.writeText(location.href); $('share-note').textContent = 'The link to this question was copied.'; }
  catch { $('share-note').textContent = `Copy this link: ${location.href}`; }
});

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
$('dataset').addEventListener('change', (event) => {
  open(event.target.value).catch((error) => { $('status').textContent = `The data could not be loaded: ${error.message}`; });
});

// Two switches, remembered in this browser: the view follows the hops; the rabbit hops along.
for (const [id, fallback, apply] of [['follow', false, (on) => map.setFollow(on)], ['rabbit', true, () => {}]]) {
  const box = $(id), key = `hopbyhop.${id}`;
  let stored = null;
  try { stored = localStorage.getItem(key); } catch { /* no storage: the switch still works for this visit */ }
  box.checked = stored === null ? fallback : stored === 'on';
  apply(box.checked);
  box.addEventListener('change', () => { apply(box.checked); try { localStorage.setItem(key, box.checked ? 'on' : 'off'); } catch { /* as above */ } });
}

// ---- Data set and examples ----------------------------------------------------------------------------------

function drawExamples() {
  $('examples').replaceChildren(...state.examples.map((x) => el('li', {},
    el('button', { type: 'button', 'data-example': x.n, disabled: true, onclick: () => { setStatement(x.statement); run(); } },
      el('span', { class: 'n', text: x.n }), el('span', { text: x.title })))));
}

let opened = 0;         // how many times open() was called: a call that is no longer the last gives way

/**
 * Opens a data set and fills the store. If the address carries a question, it is put in the box and run.
 * The page is busy from the first line to the last, so that nothing is run on a store that is about to be
 * replaced, and nothing of the page changes until the new data set's files have arrived.
 */
async function open(name, asked = {}) {
  const call = ++opened, latest = () => call === opened;
  const json = (path) => fetch(path).then((r) => { if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`); return r.json(); });
  state.busy = true; state.opening = true; setControls();
  try {
    const list = await json('data/datasets.json');
    const entry = list.datasets.find((d) => d.name === name) ?? list.datasets[0];
    const [data, load, examples] = await Promise.all([json(entry.data), json(entry.load), json(entry.examples)]);
    if (!latest()) return;
    // Another data set is another store: the runs, the comparison and the indexes of the last one do not carry over.
    Object.assign(state, { runs: [], current: null, pinA: null, pinB: null, outcome: null, baseIndexes: null, indexes: null, selected: null });
    state.added.clear();
    map.clearLit();
    $('mapmsg').hidden = true;
    $('indexes').textContent = '';
    state.dataset = entry;
    state.examples = examples.examples;
    state.tables = data;
    draw();
    $('dataset').replaceChildren(...list.datasets.map((d) => el('option', { value: d.name, text: d.title })));
    $('dataset').value = entry.name;
    $('credit').replaceChildren(entry.credit, ' ', el('a', { href: entry.creditUrl, rel: 'noopener', text: 'Source' }));
    drawExamples();
    const fromAddress = asked.example !== null && asked.example !== undefined ? state.examples.find((x) => x.n === asked.example)?.statement ?? null : asked.statement ?? null;
    setStatement(fromAddress ?? state.examples[0].statement);
    await engine.start({ steps: load.steps, tables: data });
    if (!latest()) return;
    state.opening = false;
    // Nobody should have to guess where to start: the question in the address is run, or else the first example.
    const record = await run({ held: true });
    if (record?.status === 'ok' && !record.halted && !fromAddress) say(`The first question was run for you: ${number(record.rowsTotal)} ${record.rowsTotal === 1 ? 'row' : 'rows'}. Pick another under Ask, or change the Cypher and press Run.`);
  } catch (error) {
    // A call that gave way has nothing to report: its fill was replaced on purpose by the call after it.
    if (!latest()) return;
    // The files did not arrive, so nothing was changed: the list shows the data set that is still in the store.
    if (state.dataset && state.opening) $('dataset').value = state.dataset.name;
    throw error;
  } finally {
    if (latest()) { state.busy = false; state.opening = false; setControls(); }
  }
}

draw();
drawLighting();
const asked = decode(location.hash);
try { await open(asked.dataset ?? 'flights', asked); } catch (error) { $('status').textContent = `The data could not be loaded: ${error.message}`; }
