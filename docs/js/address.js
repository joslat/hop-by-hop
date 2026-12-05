// The address carries the question: the data set, the statement, and the number of an example.
//   #d=flights&q=<the statement, UTF-8, base64url>      or      #d=flights&e=3
// No access to the document.

const toBase64Url = (text) => btoa(String.fromCharCode(...new TextEncoder().encode(text))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64Url = (text) => new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

/** The longest statement an address carries. A longer one is not shared, and the page says so. */
export const MAX_STATEMENT = 4000;

/** The fragment for a question: '#d=…&e=…' for an example as it was written, '#d=…&q=…' for any other statement. */
export function encode({ dataset, statement = null, example = null }) {
  const parts = [`d=${encodeURIComponent(dataset)}`];
  if (example !== null) parts.push(`e=${example}`);
  else if (statement !== null) {
    if (statement.length > MAX_STATEMENT) return null;
    parts.push(`q=${toBase64Url(statement)}`);
  }
  return '#' + parts.join('&');
}

/** What a fragment asks for: { dataset, statement, example }, each null when absent or unreadable. */
export function decode(fragment) {
  const out = { dataset: null, statement: null, example: null };
  for (const part of String(fragment ?? '').replace(/^#/, '').split('&')) {
    const at = part.indexOf('=');
    if (at < 1) continue;
    const key = part.slice(0, at), value = part.slice(at + 1);
    try {
      if (key === 'd') out.dataset = decodeURIComponent(value);
      else if (key === 'e' && /^\d{1,3}$/.test(value)) out.example = Number(value);
      else if (key === 'q') { const text = fromBase64Url(value); if (text.length <= MAX_STATEMENT) out.statement = text; }
    } catch { /* an unreadable part is left out */ }
  }
  return out;
}
