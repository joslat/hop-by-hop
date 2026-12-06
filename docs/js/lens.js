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

/**
 * The keywords MATCH, RETURN, UNION and OPTIONAL that stand at the top level of a statement: outside strings,
 * backtick names, comments, and every bracket. Returns [{ word, at, end }] in order.
 */
export function topLevelKeywords(text) {
  const found = [];
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "'" || c === '"') {                       // a string: ends at the same quote, a backslash escapes
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === '\\') i++;
    } else if (c === '`') {                             // a quoted name: a doubled backtick is a backtick
      for (i++; i < text.length; i++) { if (text[i] === '`') { if (text[i + 1] === '`') i++; else break; } }
    } else if (c === '/' && text[i + 1] === '/') {      // a comment to the end of the line
      while (i < text.length && text[i] !== '\n') i++;
    } else if (c === '/' && text[i + 1] === '*') {      // a block comment
      i = text.indexOf('*/', i + 2); if (i < 0) i = text.length; else i++;
    } else if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth = Math.max(0, depth - 1);
    else if (depth === 0 && /[A-Za-z]/.test(c) && (i === 0 || !WORD.test(text[i - 1]))) {
      let end = i; while (end < text.length && WORD.test(text[end])) end++;
      const word = text.slice(i, end).toUpperCase();
      // A word after a dot or a colon is a property or a label, not a keyword: n.match, :Return.
      const before = text.slice(0, i).trimEnd().slice(-1);
      if (KEYWORDS.includes(word) && before !== '.' && before !== ':') found.push({ word, at: i, end });
      i = end - 1;
    }
  }
  return found;
}

const NAME = /^\s*([A-Za-z_][A-Za-z0-9_]*|`(?:[^`]|``)+`)\s*=(?!=)/;

/**
 * @returns { ok: true, statement, pathVariable, inserted }   inserted: the page named the path itself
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

  // A path the person named: the first MATCH <name> = … before the final RETURN.
  let pathVariable = null, inserted = false, cut = lastReturn.at;
  for (const k of before) { const m = NAME.exec(text.slice(k.end)); if (m) { pathVariable = m[1]; break; } }
  if (!pathVariable) {
    // None: name the pattern of the first MATCH that is not OPTIONAL (or of the first MATCH, if all are).
    const isOptional = (k) => { const i = keywords.indexOf(k); return i > 0 && keywords[i - 1].word === 'OPTIONAL' && text.slice(keywords[i - 1].end, k.at).trim() === ''; };
    const target = before.find((k) => !isOptional(k)) ?? before[0];
    pathVariable = 'hop_path';
    for (let n = 2; new RegExp(`\\b${pathVariable}\\b`).test(text); n++) pathVariable = `hop_path_${n}`;
    const piece = ` ${pathVariable} =`;
    text = text.slice(0, target.end) + piece + text.slice(target.end);
    cut += piece.length;
    inserted = true;
  }
  const head = text.slice(0, cut).trimEnd();
  return {
    ok: true, pathVariable, inserted,
    statement: `${head}\nRETURN id(nodes(${pathVariable})[0]) AS start, [hop_r IN relationships(${pathVariable}) | id(hop_r)] AS rels LIMIT ${cap + 1}`,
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
 */
export function journeysOfRows(rows, columns, cap = CAP) {
  const paths = [];
  for (const row of rows) {
    let journey = null;
    for (const column of columns) {
      const value = row[column];
      if (!Array.isArray(value) || value.length % 2 !== 1 || value[0]?.kind !== 'node') continue;
      const rels = value.filter((_, i) => i % 2 === 1).map((r) => r.id), end = value[value.length - 1].id;
      if (journey && journey.end === value[0].id) { journey.rels.push(...rels); journey.end = end; }
      else { if (journey) paths.push({ start: journey.start, rels: journey.rels }); journey = { start: value[0].id, rels, end }; }
    }
    if (journey) paths.push({ start: journey.start, rels: journey.rels });
    if (paths.length > cap) break;
  }
  const capped = paths.length > cap;
  return { paths: capped ? paths.slice(0, cap) : paths, capped };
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
