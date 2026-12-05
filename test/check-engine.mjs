// Opens the page in a real headless Chrome and checks the engine host: Relate starts on a worker, the store
// fills, the opening example returns what the command line returns on demo/flights.rl, a statement that passes
// its time limit is stopped and the store is filled again, and the graph can be read back.
//
//   node test/check-engine.mjs [--chrome <path>] [--url <address>] [--relate <path>]
//
// Without --url it serves docs/ itself on a free loopback port. Needs puppeteer-core (npm install) and an
// installed Chrome or Edge. Exits 1 on any failure. The times it prints are of this run on this machine.
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { serve } from '../tools/serve.mjs';
import { findRelate, jsonLines, relate, root } from '../tools/relate.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const browsers = [args.chrome, process.env.CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium-browser', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);
const executablePath = browsers.find((p) => existsSync(p));
if (!executablePath) { console.error('No Chrome or Edge found. Give --chrome <path>.'); process.exit(2); }

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) passed++; else failed++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? `: ${detail}` : ''}`); };

const server = args.url ? null : await serve();
const url = args.url || server.url;
const profile = mkdtempSync(path.join(os.tmpdir(), 'hop-by-hop-chrome-'));
const browser = await puppeteer.launch({ executablePath, headless: true, userDataDir: profile, args: ['--no-first-run', '--no-default-browser-check'] });
const problems = [];
try {
  const page = await browser.newPage();
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('requestfailed', (r) => problems.push(`request failed: ${r.url()} ${r.failure()?.errorText}`));
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url()}`); });

  const opened = Date.now();
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => window.hopByHop?.state.ready === true, { timeout: 120000 });
  const info = await page.evaluate(() => window.hopByHop.engine.info);
  console.log(`      ${await browser.version()}; ready ${Date.now() - opened} ms after opening; boot ${info.bootMs.toFixed(0)} ms, fill ${info.fillMs.toFixed(0)} ms`);
  check('Relate starts on a worker and reports its version', info.components.some((c) => c.name === 'Relate'), JSON.stringify(info.components.find((c) => c.name === 'Relate')));
  check('the store holds the data file\'s counts', info.counts.nodes === 7698 && info.counts.relationships === 36906, `${info.counts.nodes} airports, ${info.counts.relationships} routes`);
  check('the status line says so', /7,698 airports and 36,906 routes/.test(await page.$eval('#status', (e) => e.textContent)));

  // The opening example, through the page's own Run button.
  await page.click('#run');
  await page.waitForFunction(() => window.hopByHop.state.last?.status === 'ok', { timeout: 60000 });
  const first = await page.evaluate(() => window.hopByHop.state.last);
  const rows = first.envelope.rows.map((r) => [r.flights, r.airports]);
  console.log(`      opening example: execute ${first.envelope.execute_ms.toFixed(1)} ms, ${first.jsonLength} characters of JSON`);
  check('the opening example returns seven rows', JSON.stringify(rows) === JSON.stringify([[1, 137], [2, 1418], [3, 1237], [4, 300], [5, 56], [6, 16], [7, 2]]), JSON.stringify(rows));
  check('the run carries a plan and notices', first.envelope.plan?.root?.operator === 'EagerAggregation' && first.envelope.notifications.length === 2, `${first.envelope.plan?.root?.operator}, ${first.envelope.notifications.map((n) => n.title).join(' + ')}`);
  check('the page prints the plan', /#1 Expand/.test(await page.$eval('#out', (e) => e.textContent)));

  // The same statement on the committed store, by the command line.
  let binary = null;
  try { binary = findRelate(args.relate); } catch { /* reported below */ }
  if (binary) {
    const statement = await page.$eval('#statement', (e) => e.value);
    const r = relate(binary, ['query', '-d', path.join(root, 'demo/flights.rl'), '--read-only', '--json', '--max-rows', '0', statement]);
    const answer = jsonLines(r.stdout)[0];
    check('the command line returns the same rows on demo/flights.rl', JSON.stringify(answer?.data?.map((x) => [x.flights, x.airports])) === JSON.stringify(rows));
  } else console.log('      skipped: no Relate binary found, so the browser\'s answer was not compared with demo/flights.rl');

  // A walk that does not end in time: three flights from Zurich, every path bound, limit one second.
  const stopped = await page.evaluate(() => window.hopByHop.engine.run("MATCH p = (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,3}(x:Airport) RETURN count(p) AS paths", { limitMs: 1000 }));
  check('a statement that passes its limit is stopped', stopped.status === 'stopped' && stopped.reason === 'limit', `${stopped.status}, after ${Math.round(stopped.afterMs)} ms`);
  const refill = Date.now();
  const after = await page.evaluate(() => window.hopByHop.engine.run('MATCH (a:Airport) RETURN count(a) AS airports'));
  check('the next statement runs on a store filled again', after.status === 'ok' && after.envelope.rows[0].airports === 7698, `${after.envelope?.rows?.[0]?.airports} airports, ${Date.now() - refill} ms after the stop`);

  // A remedy applied, then a restart: the index is there again.
  const applied = await page.evaluate(() => window.hopByHop.engine.apply('CREATE INDEX relate_Airport__iata FOR (n:Airport) ON (n.iata)'));
  await page.evaluate(() => window.hopByHop.engine.run("MATCH p = (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,3}(x:Airport) RETURN count(p) AS paths", { limitMs: 500 }));
  const indexes = await page.evaluate(() => window.hopByHop.engine.run('SHOW INDEXES'));
  check('an applied remedy is applied again after a restart', applied.envelope?.stats.indexes_added === 1 && indexes.envelope.rows.some((r) => r.name === 'relate_Airport__iata'), indexes.envelope.rows.map((r) => r.name).join(', '));

  // Relate's own error text reaches the page.
  const wrong = await page.evaluate(() => window.hopByHop.engine.run('MATCH (a:Airport RETURN a'));
  check('a statement\'s error is Relate\'s own text', wrong.status === 'ok' && /expected RightParen/.test(wrong.envelope.error), String(wrong.envelope?.error).split('\n')[0]);

  // The whole graph read back for the drawing.
  const snap = await page.evaluate(async () => { const s = await window.hopByHop.engine.snapshot(); return { nodes: s.nodes.length, rels: s.rels.length, ms: s.ms, node: s.nodes[0], rel: s.rels[0] }; });
  check('the graph can be read back from the store', snap.nodes === 7698 && snap.rels === 36906 && typeof snap.node.properties.lat === 'number', `${snap.nodes} nodes, ${snap.rels} relationships in ${snap.ms.toFixed(0)} ms`);

  check('no console error, page error or failed request', problems.length === 0, problems.slice(0, 5).join(' | '));
} finally {
  await browser.close();
  if (server) await server.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
