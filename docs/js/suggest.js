// The page's own suggestion for a statement that counts paths. It is not Relate's: Relate's plan says that the
// frontier rung declined because paths are counted (frontier_decline: path-count), and the page reads the
// statement's text to offer the count of distinct end nodes instead. That is another question with another
// answer, and the page says so. When anything about the statement is in doubt, nothing is offered.
// No access to the document.
import { CLAUSES, patternParts, quotedEnd, topLevelWords } from './lens.js';
import { planModel } from './planmodel.js';

const NAME = '[A-Za-z_][A-Za-z0-9_]*';

/** The text with every string, backtick name and comment blanked, place for place; and whether it held a comment. */
function blanked(text) {
  let out = '', comment = false;
  for (let i = 0; i < text.length; i++) {
    const quoted = quotedEnd(text, i);
    if (quoted < 0) { out += text[i]; continue; }
    if (text[i] === '/') comment = true;
    out += ' '.repeat(Math.min(quoted, text.length - 1) - i + 1); i = quoted;
  }
  return { text: out, comment };
}

/**
 * @param statement  the statement as it was run
 * @param plan       its profiled plan
 * @returns null, or { statement, endVariable, counted }: the statement with its RETURN replaced by the count of
 *          distinct end nodes; the variable of the pattern's last node; what the statement counted, as written.
 *
 * Offered only when all of this holds:
 *   - the plan has one Expand operator, and its frontier_decline is path-count;
 *   - the statement is MATCH <one pattern> [WHERE …] RETURN <one count>, with no other clause and no comment;
 *   - the RETURN is count(*) or count(<the path's name>), with or without AS, and nothing after it;
 *   - the pattern ends in a node that has a variable, which stands nowhere else in the pattern.
 */
export function suggestDistinctEnds(statement, plan) {
  if (!plan?.root) return null;
  const expands = planModel(plan).operators.filter((o) => /Expand/.test(o.operator));
  if (expands.length !== 1 || expands[0].operator !== 'Expand' || expands[0].frontierDecline !== 'path-count') return null;

  const text = String(statement ?? '').trim().replace(/^(?:PROFILE|EXPLAIN)\s+/i, '').replace(/[;\s]+$/, '');
  const { text: plain, comment } = blanked(text);
  if (comment) return null;
  const words = topLevelWords(text, CLAUSES);
  const shape = words.map((w) => w.word).join(' ');
  if ((shape !== 'MATCH RETURN' && shape !== 'MATCH WHERE RETURN') || words[0].at !== 0) return null;
  const match = words[0], ret = words[words.length - 1], patternEnd = words[1].at;

  if (patternParts(text, match.end, patternEnd).length !== 1) return null;
  const pattern = plain.slice(match.end, patternEnd);
  const named = new RegExp(`^\\s*(${NAME})\\s*=(?!=)`).exec(pattern);
  const pathName = named?.[1] ?? null;

  const counted = new RegExp(`^\\s*count\\s*\\(\\s*(\\*|${NAME})\\s*\\)(?:\\s+AS\\s+${NAME})?\\s*$`, 'i').exec(plain.slice(ret.end));
  if (!counted || (counted[1] !== '*' && counted[1] !== pathName)) return null;

  // The pattern's last node: the parenthesis that closes the pattern, with nothing in it but a node, and a
  // relationship (or its quantifier) just before it.
  const close = pattern.trimEnd().length - 1;
  if (pattern[close] !== ')') return null;
  const open = pattern.lastIndexOf('(', close);
  if (open < 0 || pattern.slice(open + 1, close).includes(')')) return null;
  if (!/[->+*}]\s*$/.test(pattern.slice(0, open))) return null;
  const node = new RegExp(`^\\s*(${NAME})\\s*(?:$|[:{]|WHERE\\b)`, 'i').exec(pattern.slice(open + 1, close));
  if (!node || /^where$/i.test(node[1]) || node[1] === pathName) return null;
  const end = node[1];
  if ((pattern.match(new RegExp(`\\b${end}\\b`, 'g')) ?? []).length !== 1) return null;

  // A path that was named only to be counted is no longer needed, and naming one has a cost of its own.
  let head = text.slice(0, ret.at);
  const uses = pathName === null ? 0 : (plain.slice(0, ret.at).match(new RegExp(`\\b${pathName}\\b`, 'g')) ?? []).length;
  if (pathName !== null && uses === 1) head = text.slice(0, match.end) + ' ' + text.slice(match.end + named[0].length, ret.at).trimStart();
  return { statement: `${head}RETURN count(DISTINCT ${end}) AS distinct_${end}`, endVariable: end, counted: counted[1] === '*' ? 'count(*)' : `count(${pathName})` };
}
