// Opens the page in a real headless Chrome and checks what a visitor sees: Relate starts on a worker and the
// store fills; an example runs and shows Relate's timings, plan, notices and rows; the rows equal what the
// command line returns on demo/flights.rl; Explain only does not run; Relate's error text is shown; a statement
// that passes its limit is stopped and the store is filled again; the page holds on a narrow screen.
//
//   node test/check-browser.mjs [--chrome <path>] [--url <address>] [--relate <path>] [--out <folder>]
//
// Without --url it serves docs/ itself on a free loopback port. Needs puppeteer-core (npm install) and an
// installed Chrome or Edge. Screenshots go to out/ (not committed). Exits 1 on any failure. The times it prints
// are of this run on this machine.
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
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
const shots = path.resolve(root, args.out || 'out');
mkdirSync(shots, { recursive: true });

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) passed++; else failed++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? `: ${detail}` : ''}`); };

const server = args.url ? null : await serve();
const url = args.url || server.url;
const profile = mkdtempSync(path.join(os.tmpdir(), 'hop-by-hop-chrome-'));
const browser = await puppeteer.launch({ executablePath, headless: true, userDataDir: profile, args: ['--no-first-run', '--no-default-browser-check'] });
const problems = [];
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000 });
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('requestfailed', (r) => problems.push(`request failed: ${r.url()} ${r.failure()?.errorText}`));
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url()}`); });

  const ready = () => page.waitForFunction(() => window.hopByHop?.state.ready === true && !window.hopByHop.state.busy, { timeout: 120000 });
  /** Presses a button (or does `act`) and waits for the run it starts to end; returns that run's record. */
  const runBy = async (act, timeout = 60000) => {
    const before = await page.evaluate(() => window.hopByHop.state.runs.length);
    await act();
    await page.waitForFunction((n) => { const s = window.hopByHop.state; return s.runs.length > n && !s.busy; }, { timeout }, before);
    // The record without its bulk: the paths and the steps are counted, not carried over.
    return page.evaluate(() => {
      const r = window.hopByHop.state.current;
      return { ...r, remedies: [...r.remedies],
        lens: r.lens && { ...r.lens, paths: r.lens.paths?.length ?? null, nodes: r.lens.nodes?.length ?? null, rels: r.lens.rels?.length ?? null },
        hops: r.hops && { paths: r.hops.paths, zeroLength: r.hops.zeroLength, broken: r.hops.broken, rows: r.hops.hops.map((h) => [h.hop, h.relationships, h.reached, h.newlyReached, h.pathsEnding]) } };
    });
  };
  /** The hop table as the page shows it: one list of numbers per row. */
  const hopTable = () => page.$$eval('#hop-table tbody tr', (rows) => rows.map((tr) => [...tr.children].map((c) => Number(c.textContent.replace(/,/g, '')))));
  const type = (text) => page.$eval('#statement', (e, v) => { e.value = v; }, text);
  const text = (selector) => page.$eval(selector, (e) => e.textContent);
  const count = (selector) => page.$$eval(selector, (list) => list.length);

  // ---- The engine starts and the store fills -----------------------------------------------------------
  const opened = Date.now();
  await page.goto(url, { waitUntil: 'load' });
  await ready();
  const info = await page.evaluate(() => window.hopByHop.engine.info);
  console.log(`      ${await browser.version()}; ready ${Date.now() - opened} ms after opening; boot ${info.bootMs.toFixed(0)} ms, fill ${info.fillMs.toFixed(0)} ms`);
  check('Relate starts on a worker and reports its version', info.components.some((c) => c.name === 'Relate'), JSON.stringify(info.components.find((c) => c.name === 'Relate')));
  check('the store holds the data file\'s counts', info.counts.nodes === 7698 && info.counts.relationships === 36906, `${info.counts.nodes} airports, ${info.counts.relationships} routes`);
  check('the status line says so', /7,698 airports and 36,906 routes/.test(await text('#status')));
  check('nine examples are offered', await count('#examples button') === 9);

  // ---- The opening example, through its button ---------------------------------------------------------
  const first = await runBy(() => page.click('#examples button[data-example="1"]'));
  const rows = first.profile.rows.map((r) => [r.flights, r.airports]);
  console.log(`      opening example: execute ${first.profile.execute_ms.toFixed(1)} ms, ${first.jsonLength} characters of JSON`);
  check('the opening example returns seven rows', JSON.stringify(rows) === JSON.stringify([[1, 137], [2, 1418], [3, 1237], [4, 300], [5, 56], [6, 16], [7, 2]]), JSON.stringify(rows));
  check('the result table shows them', await count('#result tbody tr') === 7 && /^7 rows/.test(await text('#result-count')), await text('#result-count'));
  check('Relate\'s own rendering of the rows is offered', first.rendered?.kind === 'table' && /flights/.test(first.rendered.text), first.rendered?.kind);
  check('the timings are Relate\'s numbers', await count('#timings .times dd') === 5 && (await text('#timings')).includes(String(first.profile.plan_cache)));
  check('the plan has a card for each operator', await count('#plan .op') === 2 && /Expand/.test(await text('#op-1 h3')) && /EagerAggregation/.test(await text('#op-0 h3')));
  check('the operator that took the most time is marked', await count('#op-1 .tag.most') === 1 && await count('#op-0 .tag.most') === 0);
  check('how the pattern ran is on its card', /kernel\.rung\s*walker/.test(await text('#op-1')) && /frontier_decline\s*path-count/.test(await text('#op-1')));
  check('two notices, one a statement and one advice', await count('#notices .notice') === 2 && await count('#notices .remedy.statement') === 1 && await count('#notices .remedy.advice') === 1,
    first.remedies.map(([remedy, kind]) => `${kind.isStatement ? 'statement' : 'advice'}: ${remedy.slice(0, 40)}`).join(' | '));
  check('the statement remedy is the index Relate asks for', /^CREATE INDEX relate_Airport__iata/.test(await text('#notices .remedy.statement code')));
  await page.click('#notices .notice .linkish');
  check('choosing a notice marks its operator', await count('#op-1.is-selected') === 1);
  const stray = await page.evaluate(() => [...document.querySelectorAll('.panel, .panel *')].flatMap((e) => [...e.childNodes]).filter((n) => n.nodeType === 3 && /^(false|true|null|undefined|NaN|\[object Object\])$/.test(n.textContent.trim())).map((n) => `${n.parentElement.tagName.toLowerCase()}: ${n.textContent.trim()}`));
  check('no panel prints a bare false, null or undefined', stray.length === 0, stray.join(', '));
  // The hops of the opening example: the table beside the map must say what the statement itself answered.
  const answer = [137, 1418, 1237, 300, 56, 16, 2];
  check('the lighting used the path the statement names, and kept everything before its RETURN', first.lens.source === 'statement' && first.lens.pathVariable === 'p' && first.lens.inserted === false && first.lens.paths === 3166 && !first.lens.capped,
    `${first.lens.paths} paths in ${first.lens.executeMs?.toFixed(1)} ms, ${first.lens.jsonLength} characters`);
  // One of the 1,418 two-flight paths ends at Zurich itself (out and back), so at hop 2 one airport fewer is new.
  check('the hop table equals the statement\'s own answer, hop for hop', JSON.stringify(await hopTable()) === JSON.stringify(answer.map((n, i) => [i + 1, n, n, i === 1 ? n - 1 : n, n])), JSON.stringify(await hopTable()));
  check('the statement the lighting ran is shown', /^MATCH p = ANY SHORTEST/.test(await text('#lens-statement pre')) && /LIMIT 15001$/.test(await text('#lens-statement pre')) && /3,166 paths that p matched/.test(await text('#lit-summary')));
  await page.screenshot({ path: path.join(shots, 'wide-opening-example.png'), fullPage: true });

  // ---- The same statement on the committed store, by the command line -----------------------------------
  let binary = null;
  try { binary = findRelate(args.relate); } catch { /* reported below */ }
  if (binary) {
    const r = relate(binary, ['query', '-d', path.join(root, 'demo/flights.rl'), '--read-only', '--json', '--max-rows', '0', first.statement]);
    check('the command line returns the same rows on demo/flights.rl', JSON.stringify(jsonLines(r.stdout)[0]?.data?.map((x) => [x.flights, x.airports])) === JSON.stringify(rows));
  } else console.log('      skipped: no Relate binary found, so the browser\'s answer was not compared with demo/flights.rl');

  // ---- Two ways of asking: the plan says how each ran ----------------------------------------------------
  const five = await runBy(() => page.click('#examples button[data-example="5"]'));
  check('three flights, asked for the airports: 2,792, on the frontier kernel', five.profile.rows[0].airports === 2792 && /kernel\.rung\s*frontier-nfa/.test(await text('#op-1')) && /frontier\.edge_visits\s*32,940/.test(await text('#op-1')), `${five.profile.rows[0].airports} airports in ${five.profile.execute_ms.toFixed(1)} ms`);
  check('more paths than the cap: the first 15,000 are lit, and the page says they are not a sample', five.lens.capped === true && five.lens.paths === 15000 && /first 15,000 that Relate produced/.test(await text('#lit-capped')), `${five.lens.paths} paths in ${five.lens.executeMs?.toFixed(0)} ms`);
  const two0 = await runBy(() => page.click('#examples button[data-example="2"]'));
  check('a pattern without a name is named by the page, and all 11,880 paths are lit', two0.lens.inserted === true && two0.lens.pathVariable === 'hop_path' && two0.lens.paths === 11880 && JSON.stringify(two0.hops.rows.map((r) => r[1])) === '[137,11743]' && /RETURN kept 1 row/.test(await text('#lit-summary')),
    `hops ${JSON.stringify(two0.hops.rows)}; lens ${two0.lens.executeMs?.toFixed(0)} ms against ${two0.profile.execute_ms.toFixed(0)} ms for the statement`);
  const six = await runBy(() => page.click('#examples button[data-example="6"]'));
  check('paths in a result are shown as paths', six.rowsTotal === 12 && six.profile.columnTypes[0] === 'PATH' && /^path: 2 relationships/.test(await text('#result tbody td')), `${six.rowsTotal} rows, ${six.rendered?.kind} rendering`);
  check('paths in a result are lit as they are, with no second statement', six.lens.source === 'result' && six.lens.paths === 12 && !six.lens.statement && JSON.stringify(six.hops.rows) === '[[1,12,12,12,0],[2,12,1,1,12]]', JSON.stringify(six.hops.rows));

  // ---- What is not lit, and why --------------------------------------------------------------------------
  await type('MATCH (a:Airport) RETURN a.country AS country, count(*) AS airports ORDER BY airports DESC LIMIT 3');
  const flat = await runBy(() => page.click('#run'));
  check('a statement with no relationship lights its nodes\' zero-length paths, capped', flat.lens.source === 'statement' && flat.lens.paths === 7698 && flat.hops.zeroLength === 7698 && flat.hops.rows.length === 0, `${flat.lens.source}, ${flat.lens.paths} paths, ${flat.hops.zeroLength} with no relationship`);
  await type('RETURN 1 + 1 AS two');
  const none = await runBy(() => page.click('#run'));
  check('a statement with no MATCH lights nothing, and says why', none.lens.source === 'none' && /no MATCH/.test(await text('#lit-summary')), none.lens.why);
  await type("MATCH (a:Airport {iata: 'ZRH'}) SET a.checked = true RETURN a");
  const wrote = await runBy(() => page.click('#run'));
  check('a statement that writes is not run a second time', wrote.status === 'ok' && wrote.profile.stats.properties_set === 1 && wrote.lens.source === 'elements' && wrote.lens.nodes === 1 && /not know to be read-only/.test(wrote.lens.why), wrote.lens.why);
  check('the page says the store changed and offers to fill it again', !(await page.$eval('#changed', (e) => e.hidden)) && /changed the store: properties_set 1/.test(await text('#result')));
  await page.click('#refill');
  await ready();
  check('filling again puts the data set back', (await page.evaluate(() => window.hopByHop.engine.run("MATCH (a:Airport {iata: 'ZRH'}) RETURN a.checked AS checked"))).envelope.rows[0].checked === null && await page.$eval('#changed', (e) => e.hidden));

  // ---- Explain only ------------------------------------------------------------------------------------
  await type("MATCH p = (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,3}(x:Airport) RETURN count(p) AS paths");
  const explained = await runBy(() => page.click('#explain'));
  check('Explain only shows the plan and does not run', explained.status === 'explained' && explained.profile === null && await count('#plan .tag.idle') === 2 && /not run/.test(await text('#timings')), explained.status);

  // ---- Relate's own error text --------------------------------------------------------------------------
  await type('MATCH (a:Airport RETURN a');
  const wrong = await runBy(() => page.click('#run'));
  check('a refused statement shows Relate\'s own text, with its caret', wrong.status === 'error' && /expected RightParen/.test(await text('#result pre.error')) && /\^/.test(await text('#result pre.error')), wrong.message.split('\n')[0]);

  // ---- A walk that does not end in time ------------------------------------------------------------------
  await type("MATCH p = (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,3}(x:Airport) RETURN count(p) AS paths");
  await page.$eval('#limit', (e) => { e.value = '1'; });
  const stopped = await runBy(() => page.click('#run'));
  check('a statement that passes its limit is stopped, and the page says so', stopped.status === 'stopped' && stopped.stopped.reason === 'limit' && /Stopped after 1\.\d s/.test(await text('#result')), `${stopped.status} after ${Math.round(stopped.stopped.afterMs)} ms`);
  check('its plan is still shown, from the explanation', await count('#plan .op') === 2 && /The run was stopped/.test(await text('#plan')));
  check('and the paths it was walking are lit, asked for with a limit', stopped.lens?.source === 'statement' && stopped.lens.capped === true && stopped.lens.paths === 15000 && /statement itself was stopped/.test(await text('#hops')), `${stopped.lens?.paths} paths, hops ${JSON.stringify(stopped.hops?.rows.map((r) => r[1]))}`);
  const refill = Date.now();
  await ready();
  await page.$eval('#limit', (e) => { e.value = '20'; });
  const two = await runBy(() => page.click('#examples button[data-example="2"]'));
  check('the next statement runs on a store filled again', two.status === 'ok' && two.profile.rows[0].airports === 1555, `${two.profile.rows[0].airports} airports; ready ${Date.now() - refill} ms after the stop`);

  // ---- The engine under the page -------------------------------------------------------------------------
  const applied = await page.evaluate(() => window.hopByHop.engine.apply('CREATE INDEX relate_Airport__iata FOR (n:Airport) ON (n.iata)'));
  await page.evaluate(() => window.hopByHop.engine.run("MATCH p = (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,3}(x:Airport) RETURN count(p) AS paths", { limitMs: 500 }));
  const indexes = await page.evaluate(() => window.hopByHop.engine.run('SHOW INDEXES'));
  check('an applied remedy is applied again after a restart', applied.envelope?.stats.indexes_added === 1 && indexes.envelope.rows.some((r) => r.name === 'relate_Airport__iata'), indexes.envelope.rows.map((r) => r.name).join(', '));
  const snap = await page.evaluate(async () => { const s = await window.hopByHop.engine.snapshot(); return { nodes: s.nodes.length, rels: s.rels.length, ms: s.ms, node: s.nodes[0] }; });
  check('the graph can be read back from the store', snap.nodes === 7698 && snap.rels === 36906 && typeof snap.node.properties.lat === 'number', `${snap.nodes} nodes, ${snap.rels} relationships in ${snap.ms.toFixed(0)} ms`);

  // ---- A narrow screen ----------------------------------------------------------------------------------
  await page.setViewport({ width: 390, height: 844 });
  await runBy(() => page.click('#examples button[data-example="1"]'));
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('at 390 px nothing runs off the side', overflow <= 1, `${overflow} px wider than the screen`);
  await page.screenshot({ path: path.join(shots, 'narrow-opening-example.png'), fullPage: true });
  const widths = [];
  for (const width of [360, 768, 1150, 1920]) {
    await page.setViewport({ width, height: 900 });
    widths.push([width, await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)]);
  }
  check('the layout holds from 360 px to 1920 px', widths.every(([, over]) => over <= 1), widths.map(([w, over]) => `${w}: ${over}`).join(', '));

  check('no console error, page error or failed request', problems.length === 0, problems.slice(0, 5).join(' | '));
} finally {
  await browser.close().catch(() => {});
  if (server) await server.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
console.log(`\n${passed} passed, ${failed} failed. Screenshots: ${path.relative(root, shots)}`);
process.exit(failed ? 1 : 0);
