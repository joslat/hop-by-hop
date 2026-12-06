// Wires the page: starts Relate on a worker, fills the store, draws the graph as read back from the store, runs
// a statement (EXPLAIN, PROFILE, then the lens) and hands the run record to the map and the panels. Every run is
// kept, so that two can be put side by side; a notice's remedy is applied with a before and an after. The reader
// can also bring a graph of their own, as a script of statements that builds it in a fresh store in this tab.
import { decode, encode, MAX_PARAMS, MAX_SCRIPT } from './address.js';
import { Engine } from './engine.js';
import { number } from './format.js';
import { hopModel } from './hops.js';
import { nodeName, PER_RING } from './layout.js';
import { GraphMap, HOP_STEPS, hopColor, MOST_PLACED } from './map.js';
import { paramsText, parseParams } from './params.js';
import { indexesOf, runStatement } from './pipeline.js';
import { whatRan } from './planmodel.js';
import { engineStopped, haltedAt, remedyOutcome, suggestionOutcome } from './runs.js';
import { splitScript } from './script.js';
import { suggestionsFor } from './suggest.js';
import { el, renderCompare, renderHops, renderNotices, renderPlan, renderResult, renderRuns, renderSuggestion, renderTimings } from './views.js';

const $ = (id) => document.getElementById(id);
const REPEATS = 5;

const engine = new Engine();
const state = {
  ready: false,       // the store is filled
  busy: false,        // a statement, or a sequence of them, is running, or a data set is being opened
  opening: false,     // a data set is being opened: its files are loading or its store is filling
  dataset: null,      // the entry of data/datasets.json in use
  tables: null,       // the data file's tables, as sent to the store
  script: '',         // for "Your own graph": the script the store was built from; kept while another data set is open
  examples: [],
  current: null,      // the run record on screen
  graph: null,        // a promise of the graph as read back from the store: { nodes, ends, rels }
  runs: [],           // every run record of this visit, oldest first
  selected: null,     // the operator number marked in the plan
  lighting: { hop: 0, hops: 0, playing: false, done: true, fading: false },
  pinA: null, pinB: null,   // the ids of the two runs put side by side
  outcome: null,      // what is said over two runs side by side: { a, b, text, ... }, after a remedy or a suggestion
  trying: false,      // a remedy or one of the page's suggestions is being run beside the run on screen
  baseIndexes: null,  // the indexes the data set ships with
  indexes: null,      // the indexes in the store now
  added: new Map(),   // index name → the applied statement that created it
  rabbitHops: 0,      // how many hops the rabbit in the header has taken
};

/** What the tooltip says about a node: its name, what it is, and when a lit path first reached it. */
function describe(node, firstReached) {
  if (!node) return [];
  const p = node.properties;
  const lines = [nodeName(node) ?? `${node.labels.join(':')} ${node.id}`];
  const place = [p.iata ?? p.icao, [p.city, p.country].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
  lines.push(place || node.labels.map((l) => ':' + l).join(''));
  if (firstReached === 0) lines.push('A start of the lit paths');
  else if (firstReached !== undefined) lines.push(`First reached at hop ${firstReached}`);
  if (state.dataset?.askFrom) lines.push(state.dataset.askFrom.hint);
  return lines;
}

/**
 * Pressing a node on the map asks the data set's question from it. The statement is the data set's own text;
 * the node it starts from is given as a parameter, never written into the statement: its code (checked against
 * a pattern), or else its whole-number id property. Both go into their boxes, and the statement is run.
 *
 * For a graph the reader brought (`byId`), the page cannot know a property to find a node by, so the statement
 * says WHERE id(a) = $from and the parameter is the id the store gave the node. That is a number the store
 * returned in its snapshot, it is used only to read, and it is shown in the parameters box.
 *
 * A data set's entry gives `statement` with the parameter in it and `param`, its name; `fallbackStatement` is
 * the statement for the fallback property. An older entry whose statement has the word KEY in a property map is
 * still read: KEY becomes "<property>: $from".
 */
function askFrom(node) {
  const ask = state.dataset?.askFrom;
  if (!ask || !node || !state.ready || state.busy) return;
  const name = ask.param ?? 'from';
  const keyed = (property) => (ask.statement.includes('KEY') ? ask.statement.replace('KEY', () => `${property}: $${name}`) : null);
  const code = node.properties[ask.property], id = node.properties[ask.fallbackProperty];
  let statement = null, value = null;
  if (ask.byId) { if (Number.isInteger(node.id)) { statement = ask.statement; value = node.id; } }
  else if (typeof code === 'string' && new RegExp(ask.pattern).test(code)) { statement = keyed(ask.property) ?? ask.statement; value = code; }
  else if (Number.isInteger(id)) { statement = ask.fallbackStatement ?? keyed(ask.fallbackProperty); value = id; }
  if (statement === null) return;
  setStatement(statement);
  setParams({ [name]: value });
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
 * Marks the step the page is at, in the header, as the three hops. 1, see it: until a run has played (while the
 * store fills, a statement runs or its hops light). 2, know why: when there is a run to read. 3, try a fix and
 * measure it: while a remedy or one of the page's suggestions runs, and when the run on screen is one of two side
 * by side (a suggestion run as B, a remedy's before and after, or two runs pinned as A and B). The example whose
 * run is on screen is marked in the list.
 */
function setStep() {
  const running = state.busy && !state.opening;
  const pinned = [state.pinA, state.pinB].filter((id) => state.runs.some((r) => r.id === id));
  const compared = pinned.length === 2 && pinned.includes(state.current?.id);
  const step = state.trying ? 3 : running ? 1 : compared ? 3 : state.runs.length === 0 || state.lighting.playing ? 1 : 2;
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
  for (const button of document.querySelectorAll('#examples button, #notices .apply, #indexes button, #suggestion button, #own button')) button.disabled = !idle;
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
    const drawn = map.stats();
    // No node says where it is: the page placed them itself, and says that the places mean nothing.
    if (drawn.kind === 'circle') {
      $('mapnote').textContent = `No node of this graph says where it is (no lat and lon, no x and y), so the page put the nodes on ${drawn.nodes > PER_RING ? 'circles' : 'a circle'}, in the order Relate returned them. The positions mean nothing: only the nodes and the lines between them are data.`
        + (graph.notDrawn ? ` The store holds ${number(graph.nodes.size)} nodes: the first ${number(MOST_PLACED)} are drawn, with the relationships between them.` : '')
        + (drawn.named ? '' : ' Point at a node to read its name.');
      return graph;
    }
    // A relationship that touches a node without a position has nowhere to be drawn either.
    const one = graph.notDrawn === 1, undrawn = graph.rels.length - drawn.relationships;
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
  renderSuggestion($('suggestion'), record, { onRun: runSuggestion });
  renderNotices($('notices'), record, { onSelect: selectOperator, onApply: applyRemedy });
  $('engine-line').textContent = engineLine(record);
  $('lit-order').textContent = litOrder(record);
  drawHops();
  renderResult($('result'), record);
  drawRuns();
  setControls();
}

/**
 * What Relate did with the pattern, in one line by the map, from its profiled plan (planmodel.js); and, when
 * there were more paths than the page lights, that the map shows the first of them and not all.
 */
function engineLine(record) {
  const did = whatRan(record?.profile?.plan), lens = record?.lens;
  const capped = lens?.capped ? `The map shows the first ${number(lens.paths.length)} paths, not all of them.` : '';
  return [did, capped].filter(Boolean).join(' ');
}

/**
 * Where the lit paths come from and in which order they light, in one sentence that holds whenever paths are
 * lit: the lighting is not a recording of Relate's walk.
 */
function litOrder(record) {
  const lens = record?.lens;
  if (!lens?.paths?.length) return '';
  return `${lens.source === 'result' ? 'The lit paths are taken from the result' : 'The lit paths were fetched by a second, read-only statement'}, and they light in order of hop number, not in the order Relate walked them.`;
}

/** The colour of each hop, under the map: the same five steps the map and the hop table use. */
function drawLegend() {
  $('hop-legend').replaceChildren('A lit line\'s colour is its hop:',
    ...Array.from({ length: HOP_STEPS }, (_, i) => el('span', { 'data-hop': i + 1 }, el('i', { class: 'swatch', style: `background: ${hopColor(i + 1)}`, 'aria-hidden': 'true' }), i + 1 < HOP_STEPS ? `hop ${i + 1}` : `hop ${i + 1} and later`)));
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
 * What to say under the map when a run gives no hop to play: [headline, explanation], or null when hops play.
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

/** Puts a finished run's paths on the map, or says under the map why there are none. */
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
  setParams(record.params);
  setAddress(record);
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

/** Puts parameters in their box: an object, or nothing. */
function setParams(params) { $('params').value = paramsText(params); $('params').removeAttribute('aria-invalid'); }

/**
 * Makes the address carry the question of a run, so that copying it shares the question: the data set, the
 * statement or its example, its parameters, and for a graph of the reader's own the script that built it.
 * What is too long to carry is not carried in part: the page says which it was, and there is no link.
 */
function setAddress(record) {
  const example = exampleOf(record.statement), own = state.dataset.name === OWN, params = paramsText(record.params);
  const fragment = encode({ dataset: state.dataset.name, script: own ? state.script : null, params, ...(example ? { example: example.n } : { statement: record.statement }) });
  history.replaceState(null, '', fragment ?? location.pathname + location.search);
  $('share').disabled = fragment === null;
  $('share-note').textContent = fragment !== null ? ''
    : own && state.script.length > MAX_SCRIPT ? `The script is too long to share in a link: it has ${number(state.script.length)} characters, and a link carries ${number(MAX_SCRIPT)}.`
      : params.length > MAX_PARAMS ? 'The parameters are too long for a link.' : 'This statement is too long for a link.';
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
  // The parameters are read before anything runs: what is not a JSON object is said, and nothing is run.
  const given = parseParams($('params').value);
  $('params').toggleAttribute('aria-invalid', !given.ok);
  if (!given.ok) { say(`Nothing was run. ${given.why}`); return null; }
  const limitMs = limit();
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
    record = await runStatement(engine, text, { limitMs, explainOnly, repeat, label, params: given.params, onStage: (name, partial) => {
      stage = name === 'repeating' ? `, run ${partial.repeats.length + 1} of ${repeat}` : name === 'lighting' ? ', asking for the paths to light' : '';
      state.current = partial; draw();
    } });
    // A statement that changed the store: read the graph again, and say that the store is no longer the data set.
    if (wrote(record)) { $('changed').hidden = false; readGraph(); }
    if (record.lens?.paths) record.hops = hopModel(record.lens.paths, (await state.graph).ends);
    else if (record.lens) await state.graph;
    // The page's own suggestions for this statement, if its plan, its notices and its text give any (suggest.js).
    // The longest lit path bounds a pattern only when every path was lit and each could be walked.
    const lit = record.hops && !record.hops.broken ? { source: record.lens.source, capped: record.lens.capped, joined: record.lens.joined ?? 0, longest: record.hops.hops.length } : null;
    record.suggestions = record.status === 'ok' ? suggestionsFor({ statement: record.statement, plan: record.profile.plan, notifications: record.profile.notifications, lit }) : [];
  } finally {
    clearInterval(ticker);
    if (!held) state.busy = false;
  }
  state.current = record;
  state.runs.push(record);
  setAddress(record);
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

/** The time limit of a run, from its box: 1 to 120 seconds. */
const limit = () => Math.min(120, Math.max(1, Number($('limit').value) || 20)) * 1000;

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
  setParams(state.current.params);
  state.busy = true; state.trying = true; setControls();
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
    state.busy = false; state.trying = false; setControls();
  }
}

/**
 * Runs one of the page's suggestions for the run on screen: that run stays as A, the suggested statement is run
 * with the same parameters as B, and the two are put side by side with a sentence built from both: whether they
 * ask the same question, what each returned, and how Relate ran each.
 */
async function runSuggestion(kind) {
  const a = state.current, suggestion = a?.suggestions?.find((s) => s.kind === kind);
  if (!suggestion || !state.ready || state.busy) return;
  state.busy = true; state.trying = true; setControls();
  try {
    setStatement(suggestion.statement);
    setParams(a.params);
    const b = await run({ label: { distinct: 'the page\'s suggestion', unnamed: 'the page\'s suggestion: no path name', bounded: 'the page\'s suggestion: bounded' }[kind], held: true });
    if (!b) return;
    state.pinA = a.id; state.pinB = b.id;
    state.outcome = { a: a.id, b: b.id, ...suggestionOutcome(a, b, kind) };
    drawRuns();
    say(`Run ${a.id} is A and the page's suggestion, run ${b.id}, is B. They are side by side under Runs.`);
    $('compare').scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  } finally {
    state.busy = false; state.trying = false; setControls();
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

// The hop colours differ between the light and the dark scheme: the table's swatches and the legend follow the map.
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { drawHops(); drawLegend(); });
$('params').addEventListener('input', () => $('params').removeAttribute('aria-invalid'));
$('load-script').addEventListener('click', () => loadScript());
$('sample-script').addEventListener('click', () => useSample());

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
    // An example is whole as it is written: it is run without the parameters of the run before it.
    el('button', { type: 'button', 'data-example': x.n, disabled: true, onclick: () => { setStatement(x.statement); setParams(null); run(); } },
      el('span', { class: 'n', text: x.n }), el('span', { text: x.title })))));
}

// ---- A graph of the reader's own --------------------------------------------------------------------------------

const OWN = 'own';                           // the name of that choice in the list of data sets
const EMPTY = { steps: [], tables: {} };     // a store with nothing in it

/** Says something about the script, under its box; `error` is Relate's message, shown as Relate wrote it. */
function scriptNote(text, error = null) {
  $('script-note').replaceChildren(...[text && el('p', { text }), error && el('pre', { class: 'error', text: error })].filter(Boolean));
}

/** What to say when a script was not accepted: [sentence, Relate's message or null]. `checked`: what engine.check gave. */
function refusal(checked, kept) {
  const after = kept ? 'so nothing was loaded and the graph is as it was' : 'so nothing was loaded';
  if (checked.status === 'ok') return [`Relate refused statement ${checked.at} of ${checked.of}, ${after}. Relate says:`, checked.error];
  if (checked.status === 'stopped') return [checked.reason === 'stop' ? `You stopped the script, ${after}. The store was filled again.`
    : checked.reason === 'trap' ? `Relate's engine stopped on the script, ${after}. The engine was started again and the store was filled again. Relate says:`
      : `The script did not end within ${checked.limitMs / 1000} s and was stopped, ${after}. The store was filled again.`, checked.reason === 'trap' ? checked.message : null];
  return [`The script could not be run, ${after}${checked.message ? ':' : '.'}`, checked.message ?? null];
}

/** "Load it": builds a graph from the script in the box. A script Relate refuses changes nothing. */
function loadScript() {
  if (!state.ready || state.busy) return;
  const script = $('script').value;
  if (!splitScript(script).length) { scriptNote('There is no statement in the box. Paste a script, or press "Use a sample".'); return; }
  open(OWN, { script }).catch((error) => { $('status').textContent = `The graph could not be loaded: ${error.message}`; });
}

/** "Use a sample": puts the sample script in the box. It is loaded when "Load it" is pressed. */
async function useSample() {
  const path = state.dataset?.sample;
  if (!path || state.busy) return;
  try {
    const response = await fetch(path);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    $('script').value = await response.text();
    scriptNote('The sample is in the box: a small decision trace. Press "Load it" to build it.');
  } catch (error) {
    scriptNote(`The sample (${path}) could not be read: ${error.message}.`);
  }
}

let opened = 0;         // how many times open() was called: a call that is no longer the last gives way

/**
 * Opens a data set and fills the store. If the address carries a question, it is put in the box and run.
 * The page is busy from the first line to the last, so that nothing is run on a store that is about to be
 * replaced, and nothing of the page changes until the new data set's files have arrived.
 *
 * "Your own graph" has no files: its store is filled by the statements of a script (`asked.script`, or the one
 * loaded before in this visit, or none). The script is first tried on a scratch store, so that a script Relate
 * refuses replaces nothing.
 */
async function open(name, asked = {}) {
  const call = ++opened, latest = () => call === opened;
  const json = (path) => fetch(path).then((r) => { if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`); return r.json(); });
  state.busy = true; state.opening = true; setControls();
  try {
    const list = await json('data/datasets.json');
    const own = list.own && name === list.own.name ? list.own : null;
    const entry = own ?? list.datasets.find((d) => d.name === name) ?? list.datasets[0];
    let tables = {}, steps = [], examples = [], script = '';
    if (own) {
      scriptNote('');
      script = asked.script ?? state.script;
      let statements = splitScript(script);
      if (statements.length) {
        // Opened with a script in the address: there is no store yet to try it in, so an empty one is started.
        if (!engine.dataset) await engine.start(EMPTY);
        const checked = await engine.check(statements, { limitMs: limit() });
        if (!latest()) return;
        if (checked.status !== 'ok' || !checked.ok) {
          const kept = state.dataset?.name === OWN;
          scriptNote(...refusal(checked, kept));
          if (kept) return;
          // Arriving from another data set there is no graph of the reader's to keep: an empty one is opened.
          statements = []; script = '';
        }
      }
      steps = statements.map((statement, i) => ({ name: `statement ${i + 1}`, statement }));
      examples = statements.length ? own.examples ?? [] : [];
    } else {
      const [data, load, file] = await Promise.all([json(entry.data), json(entry.load), json(entry.examples)]);
      tables = data; steps = load.steps; examples = file.examples;
    }
    if (!latest()) return;
    // Another data set is another store: the runs, the comparison and the indexes of the last one do not carry over.
    Object.assign(state, { runs: [], current: null, pinA: null, pinB: null, outcome: null, baseIndexes: null, indexes: null, selected: null });
    state.added.clear();
    map.clearLit();
    $('mapmsg').hidden = true;
    $('indexes').textContent = '';
    state.dataset = entry;
    state.examples = examples;
    state.tables = tables;
    if (own) { state.script = script; $('script').value = asked.script ?? script; }
    $('own').hidden = !own;
    draw();
    $('dataset').replaceChildren(...[...list.datasets, list.own].filter(Boolean).map((d) => el('option', { value: d.name, text: d.title })));
    $('dataset').value = entry.name;
    $('credit').replaceChildren(entry.credit, ...(entry.creditUrl ? [' ', el('a', { href: entry.creditUrl, rel: 'noopener', text: 'Source' })] : []));
    drawExamples();
    const fromAddress = asked.example !== null && asked.example !== undefined ? state.examples.find((x) => x.n === asked.example)?.statement ?? null : asked.statement ?? null;
    setStatement(fromAddress ?? state.examples[0]?.statement ?? '');
    $('params').value = fromAddress ? asked.params ?? '' : '';
    await engine.start({ steps, tables });
    if (!latest()) return;
    state.opening = false;
    if (own && !steps.length) {
      // An empty store: there is nothing to ask yet, and the page says what to do.
      if (!$('script-note').textContent) scriptNote('Paste a script of Cypher statements that build a graph, or press "Use a sample", then "Load it".');
      say('');
      return;
    }
    if (own) scriptNote(`Loaded: ${number(steps.length)} ${steps.length === 1 ? 'statement' : 'statements'} built ${number(engine.info.counts.nodes)} nodes and ${number(engine.info.counts.relationships)} relationships.`);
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
drawLegend();
const asked = decode(location.hash);
try { await open(asked.dataset ?? 'flights', asked); } catch (error) { $('status').textContent = `The data could not be loaded: ${error.message}`; }
