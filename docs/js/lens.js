// The lens: the statement the page runs to learn which relationships to light, and at which hop.
//
// It is derived from the person's own statement by a scanner, not a parser. The scanner needs two facts: a path
// variable, and the place of the last top-level RETURN. What it cannot handle it refuses, with a reason; Relate
// itself then checks the derived statement through EXPLAIN before it is run (pipeline.js).
// No access to the document.

/** The most paths the page lights. The lens asks for one more, to know whether there were more. */
export const CAP = 15000;

const WORD = /[A-Za-z0-9_]/;
const KEYWORDS = ['MATCH', 'RETURN', 'UNION', 'OPTIONAL'];
// The words that end a MATCH's pattern: the next clause begins there.
export const CLAUSES = [...KEYWORDS, 'WHERE', 'WITH', 'CALL', 'UNWIND', 'SET', 'CREATE', 'MERGE', 'DELETE', 'DETACH', 'REMOVE', 'FOREACH', 'ORDER', 'SKIP', 'LIMIT', 'OFFSET', 'USING', 'YIELD', 'FINISH'];

/** If a string, a backtick name or a comment starts at `i`, the place of its last character; otherwise -1. */
export function quotedEnd(text, i) {
  const c = text[i];
  if (c === "'" || c === '"') {                         // a string: ends at the same quote, a backslash escapes
    for (i++; i < text.length && text[i] !== c; i++) if (text[i] === '\\') i++;
    return i;
  }
  if (c === '`') {                                      // a quoted name: a doubled backtick is a backtick
    for (i++; i < text.length; i++) { if (text[i] === '`') { if (text[i + 1] === '`') i++; else break; } }
    return i;
  }
  if (c === '/' && text[i + 1] === '/') {               // a comment to the end of the line
    while (i < text.length && text[i] !== '\n') i++;
    return i;
  }
  if (c === '/' && text[i + 1] === '*') {               // a block comment
    const end = text.indexOf('*/', i + 2);
    return end < 0 ? text.length : end + 1;
  }
  return -1;
}

/** The given words where they stand at the top level of a statement: [{ word, at, end }] in order. */
export function topLevelWords(text, words) {
  const found = [];
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i], quoted = quotedEnd(text, i);
    if (quoted >= 0) i = quoted;
    else if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth = Math.max(0, depth - 1);
    else if (depth === 0 && /[A-Za-z]/.test(c) && (i === 0 || !WORD.test(text[i - 1]))) {
      let end = i; while (end < text.length && WORD.test(text[end])) end++;
      const word = text.slice(i, end).toUpperCase();
      // A word after a dot or a colon is a property or a label, not a keyword: n.match, :Return.
      const before = text.slice(0, i).trimEnd().slice(-1);
      if (words.includes(word) && before !== '.' && before !== ':') found.push({ word, at: i, end });
      i = end - 1;
    }
  }
  return found;
}

/**
 * The keywords MATCH, RETURN, UNION and OPTIONAL that stand at the top level of a statement: outside strings,
 * backtick names, comments, and every bracket. Returns [{ word, at, end }] in order.
 */
export function topLevelKeywords(text) { return topLevelWords(text, KEYWORDS); }

/**
 * True when the text from `from` to `to` holds a relationship pattern: a dash (or a tilde) that follows a node's
 * closing parenthesis, as in (a)-[:R]->(b), (a)<--(b) and ((a)-->(b)){1,3}. With `inBrackets` false, what stands
 * inside [ ] and { } is not looked at: a property map or a relationship's own predicate is not a pattern.
 */
function holdsRelationship(text, from, to, inBrackets = false) {
  let inner = 0, last = '', beforeLast = '';              // the last two characters seen that are not spaces
  for (let i = from; i < to; i++) {
    const c = text[i], quoted = quotedEnd(text, i);
    if (quoted >= 0) { i = quoted; continue; }             // a comment may stand between (a) and its dash
    if (!inBrackets && (c === '[' || c === '{')) inner++;
    else if (!inBrackets && (c === ']' || c === '}')) inner = Math.max(0, inner - 1);
    if (inner > 0 || /\s/.test(c)) continue;
    if ((c === '-' || c === '~') && (last === ')' || (last === '<' && beforeLast === ')'))) return true;
    beforeLast = last; last = c;
  }
  return false;
}

/**
 * The parts of one MATCH's pattern, which commas at its top level separate: [{ at, end, name, walks }].
 * `name`: the path variable the person gave the part, or null. `walks`: the part holds a relationship.
 */
export function patternParts(text, from, to) {
  const parts = [];
  const add = (at, end) => parts.push({ at, end, name: NAME.exec(text.slice(at, end))?.[1] ?? null, walks: holdsRelationship(text, at, end) });
  let depth = 0, at = from;
  for (let i = from; i < to; i++) {
    const c = text[i], quoted = quotedEnd(text, i);
    if (quoted >= 0) i = quoted;
    else if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth = Math.max(0, depth - 1);
    else if (c === ',' && depth === 0) { add(at, i); at = i + 1; }
  }
  add(at, to);
  return parts;
}

const NAME = /^\s*([A-Za-z_][A-Za-z0-9_]*|`(?:[^`]|``)+`)\s*=(?!=)/;

/** A name the statement's text does not hold as a word: `base`, or else base_2, base_3, … */
function fresh(base, text) {
  let name = base;
  for (let n = 2; new RegExp(`\\b${name}\\b`).test(text); n++) name = `${base}_${n}`;
  return name;
}

/**
 * @returns { ok: true, statement, pathVariable, inserted, first, patternWalks, statementWalks }
 *         inserted: the page named the path itself; first: the pattern that carries the path is the statement's
 *         first; patternWalks: that pattern holds a relationship; statementWalks: the statement's text holds a
 *         relationship pattern somewhere, a subquery included
 *       or { ok: false, reason, why }                         reason: 'empty' | 'union' | 'no-match' | 'no-return'
 */
export function deriveLens(input, { cap = CAP } = {}) {
  let text = input.trim().replace(/^(?:PROFILE|EXPLAIN)\s+/i, '').replace(/[;\s]+$/, '');
  if (!text) return { ok: false, reason: 'empty', why: 'There is no statement.' };
  let keywords = topLevelKeywords(text);
  if (keywords.some((k) => k.word === 'UNION')) return { ok: false, reason: 'union', why: 'The statement joins several queries with UNION; the page lights the paths of one query.' };
  const matches = keywords.filter((k) => k.word === 'MATCH');
  if (!matches.length) return { ok: false, reason: 'no-match', why: 'The statement has no MATCH, so it binds no pattern to light.' };
  const lastReturn = keywords.filter((k) => k.word === 'RETURN').pop();
  if (!lastReturn) return { ok: false, reason: 'no-return', why: 'The statement has no RETURN to replace.' };
  const before = matches.filter((k) => k.at < lastReturn.at);
  if (!before.length) return { ok: false, reason: 'no-match', why: 'The statement has no MATCH before its RETURN.' };

  // The pattern parts of every MATCH before the final RETURN. A MATCH's pattern ends where the next clause begins.
  const clauses = topLevelWords(text, CLAUSES);
  const isOptional = (k) => { const i = keywords.indexOf(k); return i > 0 && keywords[i - 1].word === 'OPTIONAL' && text.slice(keywords[i - 1].end, k.at).trim() === ''; };
  const parts = before.flatMap((k) => patternParts(text, k.end, clauses.find((c) => c.at >= k.end)?.at ?? text.length).map((part) => ({ ...part, optional: isOptional(k) })));

  // A path the person named: the first pattern part written <name> = … before the final RETURN.
  let inserted = false, cut = lastReturn.at;
  let part = parts.find((p) => p.name);
  let pathVariable = part?.name ?? null;
  if (!part) {
    // None: name the first part that holds a relationship, outside an OPTIONAL MATCH if there is one (its path
    // may be null). If no part holds a relationship, the first part that is not OPTIONAL, or the first of all.
    part = parts.find((p) => p.walks && !p.optional) ?? parts.find((p) => p.walks) ?? parts.find((p) => !p.optional) ?? parts[0];
    pathVariable = fresh('hop_path', text);
    const piece = ` ${pathVariable} =`;
    text = text.slice(0, part.at) + piece + text.slice(part.at);
    cut += piece.length;
    inserted = true;
  }
  const head = text.slice(0, cut).trimEnd();
  // The name that walks over the path's relationships is the page's too: it must not be one of the reader's.
  const each = fresh('hop_r', text);
  return {
    ok: true, pathVariable, inserted, first: part === parts[0], patternWalks: part.walks,
    statementWalks: holdsRelationship(input, 0, input.length, true),
    statement: `${head}\nRETURN id(nodes(${pathVariable})[0]) AS start, [${each} IN relationships(${pathVariable}) | id(${each})] AS rels LIMIT ${cap + 1}`,
  };
}

/** Rows of the lens (start, rels) as paths; a row whose path was null (an OPTIONAL MATCH that found nothing) is left out. */
export function pathsOfRows(rows, cap = CAP) {
  const paths = [];
  for (const row of rows) if (row.start !== null && Array.isArray(row.rels)) paths.push({ start: row.start, rels: row.rels });
  const capped = paths.length > cap;
  return { paths: capped ? paths.slice(0, cap) : paths, capped };
}

/**
 * The paths in a result's rows, column by column. Paths of one row that join end to start are one journey: the
 * second starts where the first ends, so its first relationship is the next hop, not hop 1 again. Paths that do
 * not join stay separate.
 * @returns { paths, capped, values, joined }   values: the path values the lit paths are made of;
 *                                              joined: how many of those were joined on to the one before
 */
export function journeysOfRows(rows, columns, cap = CAP) {
  const paths = [], made = [];                         // made[i]: how many path values paths[i] is made of
  const keep = (journey) => { paths.push({ start: journey.start, rels: journey.rels }); made.push(journey.values); };
  for (const row of rows) {
    let journey = null;
    for (const column of columns) {
      const value = row[column];
      if (!Array.isArray(value) || value.length % 2 !== 1 || value[0]?.kind !== 'node') continue;
      const rels = value.filter((_, i) => i % 2 === 1).map((r) => r.id), end = value[value.length - 1].id;
      if (journey && journey.end === value[0].id) { journey.rels.push(...rels); journey.end = end; journey.values++; }
      else { if (journey) keep(journey); journey = { start: value[0].id, rels, end, values: 1 }; }
    }
    if (journey) keep(journey);
    if (paths.length > cap) break;
  }
  const capped = paths.length > cap, lit = capped ? paths.slice(0, cap) : paths;
  const values = made.slice(0, lit.length).reduce((n, v) => n + v, 0);
  return { paths: lit, capped, values, joined: values - lit.length };
}

/** Path values of a result (each an array: node, relationship, node, …) as paths. */
export function pathsOfValues(values, cap = CAP) {
  const paths = [];
  for (const value of values) {
    if (!Array.isArray(value) || value.length % 2 !== 1 || value[0]?.kind !== 'node') continue;
    paths.push({ start: value[0].id, rels: value.filter((_, i) => i % 2 === 1).map((r) => r.id) });
  }
  const capped = paths.length > cap;
  return { paths: capped ? paths.slice(0, cap) : paths, capped };
}
