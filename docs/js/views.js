// The panels beside the map: timings, plan, notices and result. Each function fills one container from a run
// record and draws only what Relate reported; field names are Relate's, unchanged.
import { cell, ms, number } from './format.js';
import { planModel } from './planmodel.js';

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

const facts = (pairs) => el('ul', { class: 'facts' }, pairs.map(([k, v]) => el('li', {}, el('span', { class: 'k', text: k }), ' ', el('span', { class: 'v', text: typeof v === 'number' ? (k.endsWith('_ms') ? ms(v) : number(v)) : typeof v === 'object' ? JSON.stringify(v) : String(v) }))));

// ---- Timings ------------------------------------------------------------------------------------------------

/** parse, plan and execute as Relate reports them for the profiled run, as numbers and as one bar. */
export function renderTimings(box, record) {
  box.replaceChildren();
  const e = record?.profile;
  if (!e) {
    box.append(el('p', { class: 'muted', text: record?.status === 'explained' ? 'Explained only: the statement was not run, so there are no timings.' : record?.status === 'stopped' ? 'The statement was stopped, so Relate reported no timings.' : 'No run yet.' }));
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
}

// ---- Plan ---------------------------------------------------------------------------------------------------

function operatorCard(op, selected, onSelect) {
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
  return el('article', { class: `op${op.mostTime ? ' is-most' : ''}${op.fusedInto !== null ? ' is-fused' : ''}${selected ? ' is-selected' : ''}`, id: `op-${op.id}`, style: `--depth: ${op.depth}`, tabindex: '0', 'aria-label': `Operator ${op.id}, ${op.operator}`, onclick: () => onSelect?.(op.id) },
    head,
    el('code', { class: 'details', text: op.details }),
    numbers,
    op.timeShare !== null && el('div', { class: 'share', role: 'img', 'aria-label': `${Math.round(op.timeShare * 100)}% of the plan's time` }, el('span', { style: `width: ${Math.max(1, op.timeShare * 100).toFixed(1)}%` })),
    how.length > 0 && facts(how),
    op.counters.length > 0 && facts(op.counters),
    op.warnings.length > 0 && el('ul', { class: 'on-op' }, op.warnings.map((w) => el('li', { text: `notice: ${w.title}` }))),
    op.more.length > 0 && el('details', { class: 'more' }, el('summary', { text: `${op.more.length} more ${op.more.length === 1 ? 'field' : 'fields'}` }), facts(op.more)));
}

/** One card per operator, in Relate's order, indented by depth. `record.profile` if it ran, else `record.explain`. */
export function renderPlan(box, record, { selected = null, onSelect } = {}) {
  box.replaceChildren();
  const envelope = record?.profile ?? record?.explain;
  if (!envelope?.plan) { box.append(el('p', { class: 'muted', text: record?.status === 'error' ? 'Relate refused the statement, so there is no plan.' : 'No plan yet.' })); return null; }
  const model = planModel(envelope.plan);
  box.append(
    el('p', { class: 'muted small', text: model.profiled ? 'The plan with what happened in this run, as Relate reports it.' : record?.status === 'stopped' ? 'The plan as Relate explained it before the run. The run was stopped, so there are no actual numbers.' : 'The plan as Relate explains it. The statement was not run.' }),
    el('div', { class: 'ops' }, model.operators.map((op) => operatorCard(op, op.id === selected, onSelect))),
    el('details', { class: 'raw' }, el('summary', { text: 'The plan as JSON' }), el('pre', { text: JSON.stringify(envelope.plan, null, 1) })));
  return model;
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
          el('p', { class: 'small', text: 'Remedy: a statement Relate can run.' }),
          el('code', { text: n.remedy }),
          onApply && el('button', { type: 'button', class: 'apply', text: 'Apply', onclick: () => onApply(n.remedy) }))
        : el('div', { class: 'remedy advice' }, el('p', { class: 'small', text: 'Remedy: advice in words.' }), el('p', { text: n.remedy }))));
  })));
}

// ---- Result -------------------------------------------------------------------------------------------------

/** The rows as a table, Relate's own rendering of them, and the envelope's rows as JSON. */
export function renderResult(box, record) {
  box.replaceChildren();
  if (!record) { box.append(el('p', { class: 'muted', text: 'No result yet.' })); return; }
  if (record.status === 'error') { box.append(el('p', { class: 'small', text: 'Relate refused the statement:' }), el('pre', { class: 'error', text: record.message })); return; }
  if (record.status === 'explained') { box.append(el('p', { class: 'muted', text: 'Explained only: the statement was not run.' })); return; }
  if (record.status === 'stopped') {
    const s = record.stopped;
    box.append(el('p', { text: s.reason === 'limit' ? `Stopped after ${(s.afterMs / 1000).toFixed(1)} s: the statement passed the limit of ${s.limitMs / 1000} s. The store was filled again.`
      : s.reason === 'trap' ? `Relate stopped with an error it cannot recover from (${s.message}). The store was filled again.`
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
    stats.length > 0 && el('p', { class: 'small', text: `The statement changed the store: ${stats.map(([k, v]) => `${k} ${number(v)}`).join(', ')}.` }),
    e.columns.length ? table : el('p', { class: 'muted', text: 'The statement returns no columns.' }),
    record.rendered?.text && el('details', { class: 'raw' }, el('summary', { text: `As Relate renders it (${record.rendered.kind})` }), el('pre', { text: record.rendered.text })),
    el('details', { class: 'raw' }, el('summary', { text: 'The rows as JSON' }), el('pre', { text: JSON.stringify(e.rows.slice(0, 50), null, 1) + (shown > 50 ? `\n… ${number(shown - 50)} more rows not printed here` : '') })),
  ].filter(Boolean));
}
