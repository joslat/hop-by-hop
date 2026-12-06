// The panels beside the map: timings, plan, notices and result. Each function fills one container from a run
// record and draws only what Relate reported; field names are Relate's, unchanged.
import { cell, ms, number } from './format.js';
import { paramsBrief } from './params.js';
import { planModel, readings } from './planmodel.js';
import { suggestionWords } from './suggest.js';
import { differences, engineStopped, firstLine, haltedAt, heaviest, median, show, stoppedWords } from './runs.js';

/** Makes an element. `props`: class, text, and any attribute; on<event> adds a listener. */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = String(value);
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
    else if (key === 'hidden' || key === 'disabled' || key === 'open') node[key] = Boolean(value);
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children.flat()) if (child !== null && child !== undefined && child !== false) node.append(child);
  return node;
}

/** Makes an element that is chosen with the mouse also choosable with the keyboard: Tab reaches it, Enter or Space chooses it. */
function choosable(node, choose) {
  node.tabIndex = 0;
  node.addEventListener('click', choose);
  node.addEventListener('keydown', (event) => { if (event.target === node && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); choose(); } });
  return node;
}

const facts = (pairs) => el('ul', { class: 'facts' }, pairs.map(([k, v]) => el('li', {}, el('span', { class: 'k', text: k }), ' ', el('span', { class: 'v', text: typeof v === 'number' ? (k.endsWith('_ms') ? ms(v) : number(v)) : typeof v === 'object' ? JSON.stringify(v) : String(v) }))));

// ---- Timings ------------------------------------------------------------------------------------------------

/** parse, plan and execute as Relate reports them for the profiled run, as numbers and as one bar. */
export function renderTimings(box, record) {
  box.replaceChildren();
  const e = record?.profile;
  if (!e) {
    box.append(el('p', { class: 'muted', text: record?.status === 'explained' ? 'Explained only: the statement was not run, so there are no timings.' : engineStopped(record) ? "Relate's engine stopped on the statement, so it reported no timings." : record?.status === 'stopped' ? 'The statement was stopped, so Relate reported no timings.' : 'No run yet.' }));
    return;
  }
  const parts = [['parse', e.parse_ms], ['plan', e.plan_ms], ['execute', e.execute_ms]];
  const sum = parts.reduce((s, [, v]) => s + (v ?? 0), 0);
  box.append(
    el('div', { class: 'timebar', role: 'img', 'aria-label': `parse ${ms(e.parse_ms)}, plan ${ms(e.plan_ms)}, execute ${ms(e.execute_ms)}` },
      parts.map(([name, v]) => el('span', { class: `seg ${name}`, style: `flex: ${sum > 0 ? Math.max(v ?? 0, sum * 0.004) : 1} 1 0` }))),
    el('dl', { class: 'times' },
      parts.flatMap(([name, v]) => [el('dt', {}, el('i', { class: `dot ${name}` }), `${name}_ms`), el('dd', { text: ms(v) })]),
      el('dt', { text: 'elapsed_ms' }), el('dd', { text: ms(e.elapsed_ms) }),
      el('dt', { text: 'plan_cache' }), el('dd', { text: String(e.plan_cache) })),
    el('p', { class: 'muted small', text: 'This run, in this browser. Another run will differ; a first run after the store is filled is often slower.' }),
  );
  if (record.repeats?.length > 1) {
    // Every repeated run as a dot on one scale that starts at zero, so that distances are honest.
    const top = Math.max(...record.repeats) * 1.08, mid = median(record.repeats);
    box.append(
      el('div', { class: 'dots', id: 'repeats', role: 'img', 'aria-label': `execute_ms of ${record.repeats.length} runs` },
        record.repeats.map((v) => el('i', { style: `left: ${(100 * v / top).toFixed(2)}%`, title: ms(v) })),
        el('b', { style: `left: ${(100 * mid / top).toFixed(2)}%`, title: `median ${ms(mid)}` })),
      el('p', { class: 'small', id: 'repeats-text', text: `execute_ms of ${record.repeats.length} runs of this statement: ${record.repeats.map((v) => ms(v).replace(' ms', '')).join(', ')} ms. Median ${ms(mid)} (the bar). The scale starts at zero.` }));
  }
  if (record.notRepeated) box.append(el('p', { class: 'small', id: 'not-repeated', text: 'Run once: a statement that writes to the store is not repeated.' }));
  if (record.halted === 'repeat') box.append(el('p', { class: 'small', text: `You stopped the run while the statement was being run again: ${number(record.repeats.length)} ${record.repeats.length === 1 ? 'run' : 'runs'} had finished.` }));
}

// ---- Plan ---------------------------------------------------------------------------------------------------

function operatorCard(op, selected, onSelect, idPrefix) {
  const head = el('header', {},
    el('span', { class: 'op-id', text: `#${op.id}` }),
    el('h3', { text: op.operator }),
    op.mostTime && el('span', { class: 'tag most', text: 'most time' }),
    op.fusedInto !== null && el('span', { class: 'tag fused', text: `fused into #${op.fusedInto}` }),
    !op.ran && op.fusedInto === null && el('span', { class: 'tag idle', text: 'not run' }));
  const numbers = el('dl', { class: 'rows' },
    el('dt', { text: 'estimated rows' }), el('dd', {}, op.estimatedRows === null ? 'no estimate' : number(op.estimatedRows), op.estimateProvenance && el('small', { text: ` ${op.estimateProvenance}` })),
    op.ran && [el('dt', { text: 'actual rows' }), el('dd', { text: number(op.rows) }),
      el('dt', { text: 'own time' }), el('dd', { text: ms(op.timeMs) }),
      el('dt', { text: 'total time' }), el('dd', { text: ms(op.totalTimeMs) })]);
  const how = [];
  if (op.kernel) how.push(['kernel.rung', op.kernel]);
  if (op.kernelHops !== null) how.push(['kernel.hops', op.kernelHops]);
  if (op.frontierDecline) how.push(['frontier_decline', op.frontierDecline]);
  for (const [k, v] of op.frontier) how.push([`frontier.${k}`, v]);
  if (op.start) how.push(['start', op.start]);
  if (op.fusedMetrics) how.push(['fused_metrics', op.fusedMetrics]);
  if (op.bodyOf !== null) how.push(['body_of', op.bodyOf]);
  if (op.identifiers.length) how.push(['identifiers', op.identifiers.join(', ')]);
  const said = readings(op);
  return choosable(el('article', { class: `op${op.mostTime ? ' is-most' : ''}${op.fusedInto !== null ? ' is-fused' : ''}${selected ? ' is-selected' : ''}`, id: `${idPrefix}-${op.id}`, style: `--depth: ${op.depth}`, 'aria-label': `Operator ${op.id}, ${op.operator}` },
    head,
    el('code', { class: 'details', text: op.details }),
    numbers,
    op.timeShare !== null && el('div', { class: 'share', role: 'img', 'aria-label': `${Math.round(op.timeShare * 100)}% of the plan's time` }, el('span', { style: `width: ${Math.max(1, op.timeShare * 100).toFixed(1)}%` })),
    how.length > 0 && facts(how),
    op.counters.length > 0 && facts(op.counters),
    said.length > 0 && el('ul', { class: 'readings' }, said.map((r) => el('li', {}, r.text, ' ',
      el('a', { href: r.url, rel: 'noopener', target: '_blank', title: 'The decision record of Relate this sentence is read from', onclick: (event) => event.stopPropagation(), text: `(the page's reading of ${r.adr})` })))),
    op.warnings.length > 0 && el('ul', { class: 'on-op' }, op.warnings.map((w) => el('li', { text: `notice: ${w.title}` }))),
    op.more.length > 0 && el('details', { class: 'more' }, el('summary', { text: `${op.more.length} more ${op.more.length === 1 ? 'field' : 'fields'}` }), facts(op.more))),
  () => onSelect?.(op.id));
}

/** One card per operator, in Relate's order, indented by depth. `record.profile` if it ran, else `record.explain`. */
export function renderPlan(box, record, { selected = null, onSelect, idPrefix = 'op' } = {}) {
  box.replaceChildren();
  const envelope = record?.profile ?? record?.explain;
  if (!envelope?.plan) { box.append(el('p', { class: 'muted', text: record?.status === 'error' ? 'Relate refused the statement, so there is no plan.' : record?.status === 'stopped' ? 'The run was stopped before Relate explained the statement, so there is no plan.' : 'No plan yet.' })); return null; }
  const model = planModel(envelope.plan);
  box.append(
    el('p', { class: 'muted small', text: model.profiled ? 'The plan with what happened in this run, as Relate reports it.' : engineStopped(record) ? "The plan as Relate explained it before the run. Relate's engine stopped on the run, so there are no actual numbers." : record?.status === 'stopped' ? 'The plan as Relate explained it before the run. The run was stopped, so there are no actual numbers.' : 'The plan as Relate explains it. The statement was not run.' }),
    el('div', { class: 'ops' }, model.operators.map((op) => operatorCard(op, op.id === selected, onSelect, idPrefix))),
    el('details', { class: 'raw' }, el('summary', { text: 'The plan as JSON' }), el('pre', { text: JSON.stringify(envelope.plan, null, 1) })));
  return model;
}

// ---- The page's suggestion ----------------------------------------------------------------------------------

/**
 * The page's own suggestions for a run (suggest.js), each on a card marked as the page's and not Relate's: what
 * it reads from the run, what it offers, whether that is the same question, the statement in full, and a button
 * that runs it as B. When one suggestion keeps the question and another changes it, each card says which it is.
 */
export function renderSuggestion(box, record, { onRun } = {}) {
  box.replaceChildren();
  const all = record?.suggestions ?? [];
  box.hidden = all.length === 0;
  if (!all.length) return;
  // The card that changes the question keeps the ids it had when it was the only one.
  const ids = { unnamed: ['suggested-unnamed', 'run-suggestion-unnamed'], distinct: ['suggested-statement', 'run-suggestion'], bounded: ['suggested-bounded', 'run-suggestion-bounded'] };
  box.append(
    ...all.map((s) => el('article', { class: 'suggestion-card', id: `suggestion-${s.kind}`, 'data-kind': s.kind },
      el('h3', { text: 'The page\'s suggestion, not Relate\'s' }),
      el('p', { text: suggestionWords(s, all) }),
      el('pre', { id: ids[s.kind][0], text: s.statement }),
      onRun && el('button', { type: 'button', id: ids[s.kind][1], 'data-run-suggestion': s.kind, text: 'Run it as B', onclick: () => onRun(s.kind) }))),
    el('p', { class: 'small muted', text: 'Run it as B keeps this run as A, runs the suggested statement with the same parameters, and puts the two side by side under Runs.' }));
}

// ---- Notices ------------------------------------------------------------------------------------------------

/** Relate's notices for the run. A remedy is offered as a statement only when Relate itself could explain it. */
export function renderNotices(box, record, { onSelect, onApply } = {}) {
  box.replaceChildren();
  const envelope = record?.profile ?? record?.explain;
  if (!envelope) { box.append(el('p', { class: 'muted', text: 'No notices yet.' })); return; }
  const notices = envelope.notifications ?? [];
  if (!notices.length) { box.append(el('p', { class: 'muted', text: 'Relate gave no notice for this statement.' })); return; }
  box.append(el('ul', { class: 'notices' }, notices.map((n) => {
    const kind = record.remedies.get(n.remedy);
    return el('li', { class: 'notice' },
      el('h3', {}, el('button', { class: 'linkish', type: 'button', text: n.title, title: `Show operator #${n.operator_id}`, onclick: () => onSelect?.(n.operator_id) })),
      el('p', { text: n.description }),
      el('p', { class: 'muted small', text: [n.severity, n.category, n.gql_status, n.code, `operator #${n.operator_id}`].filter((x) => x !== null && x !== undefined).join(' · ') }),
      n.remedy && (kind?.isStatement
        ? el('div', { class: 'remedy statement' },
          el('p', { class: 'small', text: 'Relate\'s remedy is a statement. Apply runs it, and the statement on screen before and after it.' }),
          el('code', { text: n.remedy }),
          onApply && el('button', { type: 'button', class: 'apply', text: 'Apply', onclick: () => onApply(n.remedy) }))
        : kind?.checked ? el('div', { class: 'remedy advice' }, el('p', { class: 'small', text: 'Relate\'s remedy is advice in words: there is nothing to apply.' }), el('p', { text: n.remedy }))
          // The question to Relate did not end (Stop, a limit): the page does not know which of the two it is.
          : el('div', { class: 'remedy advice' }, el('p', { class: 'small', text: 'Relate\'s remedy, not checked: the page could not ask Relate whether it is a statement or advice.' }), el('p', { text: n.remedy }))));
  })));
}

// ---- Runs, and two runs side by side ------------------------------------------------------------------------

/** Every run of this visit as a card. A card shows its run again; A and B put two runs side by side. */
export function renderRuns(box, runs, { current = null, a = null, b = null, onShow, onPin } = {}) {
  box.replaceChildren();
  if (!runs.length) { box.append(el('p', { class: 'muted', text: 'Every run is kept here, so that two of them can be put side by side.' })); return; }
  const pin = (slot, run, on) => el('button', { type: 'button', class: `pin${on ? ' is-on' : ''}`, 'aria-pressed': String(on), 'aria-label': `Use run ${run.id} as ${slot.toUpperCase()} in the comparison`, 'data-pin': slot, text: slot.toUpperCase(), onclick: () => onPin?.(slot, run.id) });
  box.append(el('ol', { class: 'runs' }, runs.map((r) => {
    const heavy = heaviest(r);
    const time = r.repeats?.length > 1 ? `${ms(median(r.repeats))}, median of ${r.repeats.length}` : r.profile ? ms(r.profile.execute_ms)
      : r.status === 'stopped' ? stoppedWords(r) : r.status === 'explained' ? 'explained only' : r.status === 'error' ? 'refused' : r.status;
    return el('li', { class: `run${r.id === current ? ' is-current' : ''}`, 'data-run': r.id },
      el('button', { type: 'button', class: 'run-show', title: r.statement, onclick: () => onShow?.(r.id) },
        el('span', { class: 'run-id', text: `Run ${r.id}` }),
        el('span', { class: 'run-line', text: firstLine(r.statement) }),
        el('span', { class: 'run-facts', text: [time, r.status === 'ok' ? `${number(r.rowsTotal)} ${r.rowsTotal === 1 ? 'row' : 'rows'}` : null, heavy?.kernel ? `kernel ${heavy.kernel}` : null, r.params ? `parameters ${paramsBrief(r.params)}` : null, r.label].filter(Boolean).join(' · ') })),
      el('span', { class: 'pins' }, pin('a', r, r.id === a), pin('b', r, r.id === b)));
  })));
}

/** Two runs side by side: their facts label by label with what differs marked, their times on one scale, their plans. */
export function renderCompare(box, a, b, outcome = null) {
  box.replaceChildren();
  if (!a || !b) { box.hidden = true; return; }
  box.hidden = false;
  const scale = Math.max(a.profile?.elapsed_ms ?? 0, b.profile?.elapsed_ms ?? 0);
  const bar = (r) => el('div', { class: 'cmpbar' }, el('span', { style: `width: ${scale > 0 && r.profile ? Math.max(0.5, 100 * r.profile.elapsed_ms / scale).toFixed(1) : 0}%` }), el('small', { text: r.profile ? ms(r.profile.elapsed_ms) : '—' }));
  const planA = el('div', { class: 'cmp-plan' }), planB = el('div', { class: 'cmp-plan' });
  box.append(...[
    el('h3', { text: `Run ${a.id} (A) and run ${b.id} (B), side by side` }),
    outcome && el('p', { class: 'outcome', id: 'outcome', text: outcome.text }),
    el('div', { class: 'tablewrap' }, el('table', { id: 'compare-table' },
      el('thead', {}, el('tr', {}, el('th', { scope: 'col', text: '' }), el('th', { scope: 'col', text: `A · run ${a.id}${a.label ? ` · ${a.label}` : ''}` }), el('th', { scope: 'col', text: `B · run ${b.id}${b.label ? ` · ${b.label}` : ''}` }))),
      el('tbody', {},
        el('tr', {}, el('th', { scope: 'row', text: 'statement' }), el('td', {}, el('code', { text: a.statement })), el('td', {}, el('code', { text: b.statement }))),
        el('tr', {}, el('th', { scope: 'row', text: 'elapsed_ms, on one scale' }), el('td', {}, bar(a)), el('td', {}, bar(b))),
        differences(a, b).map((row) => el('tr', { class: row.differs ? 'differs' : '', 'data-label': row.label },
          el('th', { scope: 'row' }, row.label, row.differs && el('span', { class: 'tag', text: 'differs' })),
          el('td', { text: show(row.label, row.a) }), el('td', { text: show(row.label, row.b) })))))),
    el('div', { class: 'cmp-plans' },
      el('div', {}, el('h4', { text: `Plan of A · run ${a.id}` }), planA),
      el('div', {}, el('h4', { text: `Plan of B · run ${b.id}` }), planB)),
  ].filter(Boolean));
  renderPlan(planA, a, { idPrefix: 'a-op' });
  renderPlan(planB, b, { idPrefix: 'b-op' });
}

// ---- Hops ---------------------------------------------------------------------------------------------------

/**
 * What is lit, hop by hop: a table that says in numbers what the map shows, and the statement the lighting ran.
 * `record.lens` says where the paths came from; `record.hops` is the hop model of those paths.
 */
export function renderHops(box, record, { nodeWord = 'nodes', current = null, onHop, colorOf } = {}) {
  box.replaceChildren();
  const lens = record?.lens;
  if (!lens) {
    const text = !record ? 'Run a statement to see its paths, hop by hop.'
      : record.status === 'explained' ? 'Explained only: nothing was run, so nothing is lit.'
      : record.status === 'error' ? 'Relate refused the statement, so nothing is lit.'
      : record.status === 'too-large' || record.status === 'failed' ? 'The statement gave no result the page could read, so nothing is lit.'
      : record.status === 'stopped' && record.stopped?.stage ? 'The run was stopped before the statement was run, so nothing is lit.'
      : 'Asking Relate for the paths to light…';
    box.append(el('p', { class: 'muted', text }));
    return;
  }
  const parts = [];
  if (lens.source === 'none') parts.push(el('p', { id: 'lit-summary', text: `Nothing is lit. ${lens.why}` }));
  else if (lens.source === 'elements') {
    parts.push(el('p', { id: 'lit-summary', text: `Lit together, with no hop order: the ${number(lens.nodes.length)} ${lens.nodes.length === 1 ? 'node' : 'nodes'} and ${number(lens.rels.length)} ${lens.rels.length === 1 ? 'relationship' : 'relationships'} in the rows shown.` }),
      el('p', { class: 'muted small', text: `There are no paths to order them by. ${lens.why}` }));
  } else {
    const model = record.hops;
    const n = number(lens.paths.length), plural = lens.paths.length === 1 ? 'path' : 'paths';
    if (lens.paths.length === 0) parts.push(el('p', { id: 'lit-summary', text: lens.source === 'result' ? 'Nothing is lit: the result holds no path.' : `Nothing is lit: no path matches the pattern of ${lens.pathVariable}.` }));
    else parts.push(el('p', { id: 'lit-summary', text: lens.source === 'result'
      // Paths of one row that join are lit as one journey: say how many journeys, and of how many paths.
      ? lens.joined ? `Lit: ${n} ${lens.paths.length === 1 ? 'journey' : 'journeys'} made of ${number(lens.values)} paths in the result${lens.columns?.length ? ` (${lens.columns.join(', ')})` : ''}. Paths of one row that join end to start are lit as one journey.`
      : `Lit: the ${n} ${plural} in the result${lens.columns?.length ? ` (${lens.columns.join(', ')})` : ''}.`
      : `Lit: the ${n} ${plural} that ${lens.pathVariable} matched before the final RETURN.${record.status === 'ok' ? ` The RETURN kept ${number(record.rowsTotal)} ${record.rowsTotal === 1 ? 'row' : 'rows'}.` : ''}` }));
    if (lens.capped) parts.push(el('p', { class: 'capped', id: 'lit-capped', text: `More than ${n} paths match. The first ${n} that Relate produced are lit. They are the engine's order, not a sample.` }));
    if (record.status === 'stopped') parts.push(el('p', { class: 'small', text: `${engineStopped(record) ? "Relate's engine stopped on the statement itself." : 'The statement itself was stopped.'} These are paths its pattern matches, asked for with a limit.` }));
    if (model?.broken) parts.push(el('p', { class: 'small', text: `${number(model.broken)} ${model.broken === 1 ? 'path was' : 'paths were'} left out: the store's relationships do not join them up.` }));
    if (model?.hops.length) {
      parts.push(el('div', { class: 'tablewrap' }, el('table', { id: 'hop-table' },
        el('caption', { class: 'small muted', id: 'hop-caption', text: lens.capped
          ? `One row per hop. This table counts only the ${n} paths that are lit, not every path that matches: it says in numbers what the map shows.`
          : 'One row per hop. This table says in numbers what the map shows.' }),
        el('thead', {}, el('tr', {}, ['hop', 'relationships lit', `${nodeWord} reached`, 'reached for the first time', lens.joined ? 'journeys ending here' : 'paths ending here'].map((h) => el('th', { scope: 'col', class: 'num', text: h })))),
        el('tbody', {}, model.hops.map((h) => choosable(el('tr', { class: current === h.hop ? 'is-current' : '', 'data-hop': h.hop, 'aria-label': `Hop ${h.hop}: show the map up to this hop` },
          [h.hop, h.relationships, h.reached, h.newlyReached, h.pathsEnding].map((v, i) => (i === 0
            ? el('th', { class: 'num', scope: 'row' }, colorOf && el('i', { class: 'swatch', style: `background: ${colorOf(h.hop)}`, 'aria-hidden': 'true' }), number(v))
            : el('td', { class: 'num', text: number(v) })))), () => onHop?.(h.hop)))))));
    } else if (model && model.zeroLength > 0) parts.push(el('p', { class: 'small', text: `${number(model.zeroLength)} ${model.zeroLength === 1 ? 'path has' : 'paths have'} no relationship: only the start ${model.zeroLength === 1 ? 'node is' : 'nodes are'} lit.` }));
  }
  if (lens.statement) {
    parts.push(el('details', { class: 'raw', id: 'lens-statement' },
      el('summary', { text: lens.source === 'statement' ? 'The statement the lighting ran' : 'The statement the page derived for the lighting' }),
      el('p', { class: 'small', text: lens.inserted
        ? `The statement names no path, so the page named ${lens.first !== false ? 'its first pattern' : lens.patternWalks ? 'a pattern of it that holds a relationship' : 'its first pattern outside an OPTIONAL MATCH'} ${lens.pathVariable}. It kept everything before the final RETURN and replaced the RETURN.`
        : `The page kept everything before the final RETURN and replaced the RETURN, using the path ${lens.pathVariable}.` }),
      el('pre', { text: lens.statement }),
      lens.source === 'statement' && el('p', { class: 'small muted', text: `Relate's times for it, in this browser: execute ${ms(lens.executeMs)}, in all ${ms(lens.elapsedMs)}; ${number(lens.jsonLength)} characters of JSON; plan_cache ${lens.planCache}.` })));
  }
  box.append(...parts.filter(Boolean));
}

// ---- Result -------------------------------------------------------------------------------------------------

/** The rows as a table, Relate's own rendering of them, and the envelope's rows as JSON. */
export function renderResult(box, record) {
  box.replaceChildren();
  if (!record) { box.append(el('p', { class: 'muted', text: 'No result yet.' })); return; }
  if (record.status === 'error') { box.append(el('p', { class: 'small', text: 'Relate refused the statement:' }), el('pre', { class: 'error', text: record.message })); return; }
  if (record.status === 'explained') { box.append(el('p', { class: 'muted', text: 'Explained only: the statement was not run.' })); return; }
  if (record.status === 'running') { box.append(el('p', { class: 'muted', text: 'Running…' })); return; }
  if (record.status === 'stopped') {
    const s = record.stopped;
    box.append(el('p', { text: s.reason !== 'trap' && s.stage === 'explain' ? (s.reason === 'limit'
        ? `Stopped after ${(s.afterMs / 1000).toFixed(1)} s: Relate did not explain the statement within the limit of ${s.limitMs / 1000} s, so it was not run. The store was filled again.`
        : `Stopped by you after ${(s.afterMs / 1000).toFixed(1)} s, while Relate was explaining the statement, so it was not run. The store was filled again.`)
      : s.stage === 'remedies' ? `Stopped by you after ${(s.afterMs / 1000).toFixed(1)} s, while the page was asking Relate about a remedy. The statement itself was not run. The store was filled again.`
      : s.reason === 'limit' ? `Stopped after ${(s.afterMs / 1000).toFixed(1)} s: the statement passed the limit of ${s.limitMs / 1000} s. The store was filled again.`
      : s.reason === 'trap' ? `Relate's engine stopped on this statement: ${s.message}. The engine was started again and the store was filled again.`
      : `Stopped by you after ${(s.afterMs / 1000).toFixed(1)} s. The store was filled again.` }));
    return;
  }
  if (record.status === 'too-large') { box.append(el('p', { text: `The result is ${number(record.jsonLength)} characters of JSON, too large to show. Aggregate, or add a LIMIT.` })); return; }
  if (record.status !== 'ok') { box.append(el('p', { text: `The statement could not be run${record.message ? `: ${record.message}` : '.'}` })); return; }

  const e = record.profile;
  const shown = e.rows.length;
  const summary = el('p', { class: 'small', id: 'result-count', text: `${number(record.rowsTotal)} ${record.rowsTotal === 1 ? 'row' : 'rows'}${record.rowsTotal > shown ? `; the first ${number(shown)} are shown` : ''}. ${number(record.jsonLength)} characters of JSON from Relate.` });
  const table = el('div', { class: 'tablewrap' }, el('table', {},
    el('thead', {}, el('tr', {}, e.columns.map((c, i) => el('th', { scope: 'col', class: /^(INTEGER|FLOAT)$/.test(e.columnTypes?.[i] ?? '') ? 'num' : '' }, c, el('small', { text: ` ${e.columnTypes?.[i] ?? ''}` }))))),
    el('tbody', {}, e.rows.map((row) => el('tr', {}, e.columns.map((c) => {
      const text = cell(row[c]);
      return el('td', { class: typeof row[c] === 'number' ? 'num' : '', title: text.length > 120 ? text : null, text: text.length > 120 ? text.slice(0, 117) + '…' : text });
    }))))));
  const stats = Object.entries(e.stats ?? {}).filter(([, v]) => v);
  // Node.append writes anything that is not a node as text, so a part that is absent is filtered out first.
  box.append(...[summary,
    record.halted && el('p', { class: 'small', id: 'halted', text: `You stopped the run ${haltedAt(record)}. These are the rows of the run that had finished. The store was filled again.` }),
    stats.length > 0 && el('p', { class: 'small', text: `The statement changed the store: ${stats.map(([k, v]) => `${k} ${number(v)}`).join(', ')}.` }),
    e.columns.length ? table : el('p', { class: 'muted', text: 'The statement returns no columns.' }),
    record.rendered?.text && el('details', { class: 'raw' }, el('summary', { text: `As Relate renders it (${record.rendered.kind})` }), el('pre', { text: record.rendered.text })),
    el('details', { class: 'raw' }, el('summary', { text: 'The rows as JSON' }), el('pre', { text: JSON.stringify(e.rows.slice(0, 50), null, 1) + (shown > 50 ? `\n… ${number(shown - 50)} more rows not printed here` : '') })),
  ].filter(Boolean));
}
