// The page's own suggestions for a statement. They are not Relate's: Relate gives a plan and notices, and the
// page reads the statement's text beside them to offer another statement, which the reader can run as B.
//
//   unnamed   the path was named and only counted: the same statement without the name. The same question.
//   distinct  paths were counted and the frontier rung declined for it (frontier_decline: path-count): the count
//             of distinct end nodes. Another question, with another answer.
//   bounded   Relate noticed a pattern with no upper bound: the same pattern bounded by the longest path this run
//             lit. Another statement, which returns the same rows on this store as it is now.
//
// Each is offered only for a statement the page can read whole. When anything is in doubt, nothing is offered.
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
 * Reads a statement of the shape MATCH <one pattern> [WHERE …] RETURN … [ORDER BY …] [SKIP …] [LIMIT …], with no
 * comment. Null for anything else.
 * @returns { text, plain, match, ret, after, pattern, patternAt, named, pathName }
 *   text: the statement without PROFILE, EXPLAIN or a last semicolon; plain: the same with strings blanked;
 *   match, ret: the two keywords { at, end }; after: the clause words that follow the RETURN;
 *   pattern: the pattern's text in `plain`, which starts at patternAt; named: the match of "<name> =" at its
 *   start, or null; pathName: that name.
 */
function read(statement) {
  const text = String(statement ?? '').trim().replace(/^(?:PROFILE|EXPLAIN)\s+/i, '').replace(/[;\s]+$/, '');
  const { text: plain, comment } = blanked(text);
  if (comment || !text) return null;
  const words = topLevelWords(text, CLAUSES);
  if (words[0]?.word !== 'MATCH' || words[0].at !== 0) return null;
  const at = words.findIndex((w) => w.word === 'RETURN');
  const before = words.slice(1, at).map((w) => w.word).join(' ');
  if (at < 1 || (before !== '' && before !== 'WHERE')) return null;
  const after = words.slice(at + 1).map((w) => w.word);
  if (after.some((w) => !['ORDER', 'SKIP', 'LIMIT', 'OFFSET'].includes(w))) return null;
  const match = words[0], ret = words[at], patternEnd = words[1].at;
  if (patternParts(text, match.end, patternEnd).length !== 1) return null;
  const pattern = plain.slice(match.end, patternEnd);
  const named = new RegExp(`^\\s*(${NAME})\\s*=(?!=)`).exec(pattern);
  return { text, plain, match, ret, after, pattern, patternAt: match.end, named, pathName: named?.[1] ?? null };
}

/** The RETURN of a read statement when it is one count and nothing else: count(*) or count(<name>), with or without AS. */
function countOnly(s) {
  if (s.after.length) return null;
  const m = new RegExp(`^\\s*count\\s*\\(\\s*(\\*|${NAME})\\s*\\)(\\s+AS\\s+${NAME})?\\s*$`, 'i').exec(s.plain.slice(s.ret.end));
  return m ? { of: m[1], alias: m[2] ? s.text.slice(s.ret.end).trimEnd().slice(-m[2].trim().length) : null } : null;
}

/** How often a name stands as a word in a piece of the statement's blanked text. */
const uses = (plain, name) => (plain.match(new RegExp(`\\b${name}\\b`, 'g')) ?? []).length;

/** The statement's text up to its RETURN, without "<name> =" at the start of the pattern. */
const unnamedHead = (s) => s.text.slice(0, s.match.end) + ' ' + s.text.slice(s.match.end + s.named[0].length, s.ret.at).trimStart();

/**
 * The path was named and only counted: the same statement without the name, counting with count(*).
 * It asks the same question, so its answer should be the same; whether naming the path cost time is measured by
 * running it.
 * @returns null, or { kind: 'unnamed', statement, pathName, counted }
 *
 * Offered only when: the statement is MATCH <name> = <one pattern that starts with a node> [WHERE …] RETURN
 * count(*) or count(<name>), with or without AS; and the name stands nowhere else in the statement.
 */
export function suggestUnnamedPath(statement) {
  const s = read(statement);
  if (!s || s.pathName === null) return null;
  const counted = countOnly(s);
  if (!counted || (counted.of !== '*' && counted.of !== s.pathName)) return null;
  if (uses(s.plain.slice(0, s.ret.at), s.pathName) !== 1) return null;
  // A path selector or a function between the name and the pattern (ANY SHORTEST, shortestPath) is left alone.
  if (!/^\s*\(/.test(s.pattern.slice(s.named[0].length))) return null;
  return { kind: 'unnamed', statement: `${unnamedHead(s)}RETURN count(*)${counted.alias ? ` ${counted.alias}` : ''}`, pathName: s.pathName, counted: counted.of === '*' ? 'count(*)' : `count(${s.pathName})` };
}

/**
 * Paths were counted, and the frontier rung declined because of it: the count of distinct end nodes instead.
 * That is another question with another answer, and the page says so.
 * @param statement  the statement as it was run
 * @param plan       its profiled plan
 * @returns null, or { kind: 'distinct', statement, endVariable, counted }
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
  const s = read(statement);
  if (!s) return null;
  const counted = countOnly(s);
  if (!counted || (counted.of !== '*' && counted.of !== s.pathName)) return null;

  // The pattern's last node: the parenthesis that closes the pattern, with nothing in it but a node, and a
  // relationship (or its quantifier) just before it.
  const { pattern, pathName } = s;
  const close = pattern.trimEnd().length - 1;
  if (pattern[close] !== ')') return null;
  const open = pattern.lastIndexOf('(', close);
  if (open < 0 || pattern.slice(open + 1, close).includes(')')) return null;
  if (!/[->+*}]\s*$/.test(pattern.slice(0, open))) return null;
  const node = new RegExp(`^\\s*(${NAME})\\s*(?:$|[:{]|WHERE\\b)`, 'i').exec(pattern.slice(open + 1, close));
  if (!node || /^where$/i.test(node[1]) || node[1] === pathName) return null;
  const end = node[1];
  if (uses(pattern, end) !== 1) return null;

  // A path that was named only to be counted is no longer needed, and naming one has a cost of its own.
  const head = pathName !== null && uses(s.plain.slice(0, s.ret.at), pathName) === 1 ? unnamedHead(s) : s.text.slice(0, s.ret.at);
  return { kind: 'distinct', statement: `${head}RETURN count(DISTINCT ${end}) AS distinct_${end}`, endVariable: end, counted: counted.of === '*' ? 'count(*)' : `count(${pathName})` };
}

/**
 * Relate noticed a variable-length pattern with no upper bound: the same statement with the quantifier bounded
 * by the number of hops of the longest path this run lit, less the pattern's fixed relationships (those outside
 * the quantifier, which every path takes once). It is another statement. On the store as it is, no
 * path the pattern matches is longer, so it returns the same rows; on other data a bound can cut paths.
 * @param statement      the statement as it was run
 * @param notifications  Relate's notices for the run
 * @param lit            what was lit: { source, capped, joined, longest }, longest in hops
 * @returns null, or { kind: 'bounded', statement, bound, was, now, longest, fixed }    was: '+' or '*';
 *          now: '{1,N}' or '{0,N}'; longest: hops of the longest lit path; fixed: relationships outside the quantifier
 *
 * Offered only when all of this holds:
 *   - one of the notices is Relate's about an unbounded variable-length pattern;
 *   - the lit paths were not capped, came from the page's second statement (or from a result with no SKIP or
 *     LIMIT, not joined into journeys), and the longest has at least one hop;
 *   - the statement is MATCH <one pattern> [WHERE …] RETURN … [ORDER BY, SKIP, LIMIT], with no comment;
 *   - the pattern has exactly one unbounded quantifier, written + or * after a relationship and before a node,
 *     and no other variable-length form.
 */
export function suggestBounded(statement, notifications, lit) {
  if (!(notifications ?? []).some((n) => /UnboundedVariableLengthPattern/.test(n?.code ?? ''))) return null;
  if (!lit || lit.capped || !Number.isInteger(lit.longest) || lit.longest < 1) return null;
  const s = read(statement);
  if (!s) return null;
  if (lit.source !== 'statement' && !(lit.source === 'result' && !lit.joined && !s.after.some((w) => w !== 'ORDER'))) return null;
  // What stands inside [ ] and { } is blanked too: a relationship's own text is not where the quantifier is.
  let outer = '', inner = '', depth = 0;
  for (const c of s.pattern) {
    if (c === '[' || c === '{') depth++;
    outer += depth > 0 && c !== '[' && c !== '{' && c !== ']' && c !== '}' ? ' ' : c;
    if (depth > 0) inner += c;
    if (c === ']' || c === '}') depth = Math.max(0, depth - 1);
  }
  // An older form ([:R*], [:R*2..]) or a quantifier open at the top ({2,}) is another unbounded form: left alone.
  if (inner.includes('*') || /\{\s*\d*\s*,\s*\}/.test(s.pattern)) return null;
  const found = [...outer.matchAll(/-\s*>?\s*([+*])\s*\(/g)];
  if (found.length !== 1 || (outer.match(/[+*]/g) ?? []).length !== 1) return null;
  // Each relationship of the pattern begins after a node: ')-' or ')<-'. All but the quantified one are fixed.
  const fixed = (outer.match(/\)\s*<?-/g) ?? []).length - 1;
  const bound = lit.longest - Math.max(0, fixed);
  if (fixed < 0 || bound < 1) return null;
  const was = found[0][1], now = `{${was === '+' ? 1 : 0},${bound}}`;
  const at = s.patternAt + found[0].index + found[0][0].indexOf(was);
  return { kind: 'bounded', statement: s.text.slice(0, at) + now + s.text.slice(at + 1), bound, was, now, longest: lit.longest, fixed };
}

/**
 * What a suggestion says, in the page's words: what it reads from the run, what it offers, and whether that is
 * the same question. `all`: every suggestion of the run; when one keeps the question and another changes it,
 * each says which it is.
 */
export function suggestionWords(s, all = [s]) {
  const kinds = all.map((x) => x.kind), both = kinds.includes('unnamed') && kinds.includes('distinct');
  if (s.kind === 'unnamed') {
    return `You named the path (${s.pathName}) and only counted it. This is the same statement without the name${s.counted === 'count(*)' ? '' : `, with count(*) in place of ${s.counted}`}. It is the same question; the answer should be the same. Run it as B to see whether naming the path cost time here.`
      + (both ? ' The page has two suggestions for this statement: this one keeps the question, the next one changes it.' : '');
  }
  if (s.kind === 'distinct') {
    return `Counting paths made Relate walk every path: its plan says the frontier rung declined for that reason (frontier_decline: path-count, on ${s.counted}). If you want the nodes those paths reach, and not the paths, count the distinct end nodes (${s.endVariable}). It is a different question, and its answer will differ.`
      + (both ? ' The suggestion above keeps the question; this one changes it.' : '');
  }
  const longest = s.longest ?? s.bound, hops = (n) => `${n} ${n === 1 ? 'hop' : 'hops'}`;
  return `Relate's notice says this pattern has no upper bound. The longest path this run lit has ${hops(longest)}${s.fixed ? `, ${s.bound} of them in the repeated part` : ''}, so this is the statement with the quantifier bounded: ${s.now} in place of ${s.was}. It is a different statement. On this store today it returns the same rows, because no path the pattern matches is longer; on other data, or when this store changes, a bound can cut paths.`;
}

/**
 * Every suggestion the page has for a run, in the order they are shown: the one that keeps the question first.
 * @param run  { statement, plan, notifications, lit }    plan: the profiled plan; lit: as for suggestBounded
 */
export function suggestionsFor({ statement, plan, notifications, lit }) {
  return [suggestUnnamedPath(statement), suggestDistinctEnds(statement, plan), suggestBounded(statement, notifications, lit)].filter(Boolean);
}
