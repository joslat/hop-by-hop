// A script of Cypher statements, as a person pastes it for "Your own graph": split at the semicolons that end a
// statement. A semicolon inside a string, a backtick name or a comment ends nothing. No access to the document.
import { quotedEnd } from './lens.js';

/**
 * The statements of a script, in order, each trimmed. A piece that holds nothing but space and comments is left
 * out: Relate refuses an empty statement, and a comment after the last semicolon is not one.
 */
export function splitScript(text) {
  const statements = [];
  let from = 0, content = false;                        // content: the piece holds something that is not a comment
  const end = (to) => { if (content) statements.push(text.slice(from, to).trim()); from = to + 1; content = false; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i], quoted = quotedEnd(text, i);
    if (quoted >= 0) { if (c !== '/') content = true; i = quoted; }
    else if (c === ';') end(i);
    else if (!/\s/.test(c)) content = true;
  }
  end(text.length);
  return statements;
}
