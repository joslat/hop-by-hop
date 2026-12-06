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
const extraArgs = (process.env.HOPBYHOP_CHROME_ARGS ?? '').split(/\s+/).filter(Boolean);
const browser = await puppeteer.launch({ executablePath, headless: true, userDataDir: profile, args: ['--no-first-run', '--no-default-browser-check', ...extraArgs] });
const problems = [];
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000 });
  // The check sets the colour scheme itself, so that it does not depend on the machine it runs on.
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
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
    return summary();
  };
  /** The run on screen, without its bulk: the paths and the steps are counted, not carried over. */
  const summary = () => {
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
  // Before the store is ready, the batches Relate has confirmed are already on the map.
  await page.waitForFunction(() => window.hopByHop?.map.fill?.routesTo > 0 && !window.hopByHop.state.ready, { timeout: 120000 });
  const filling = await page.evaluate(() => ({ airports: window.hopByHop.map.fill.nodesTo, routes: window.hopByHop.map.fill.routesTo, ready: window.hopByHop.state.ready }));
  check('while the store fills, the batches Relate has confirmed are drawn', filling.airports === 7698 && filling.routes > 0 && filling.routes < 36906 && !filling.ready, `${filling.airports} airports and ${filling.routes} of 36,906 routes drawn before the store was ready`);
  await ready();
  const info = await page.evaluate(() => window.hopByHop.engine.info);
  console.log(`      ${await browser.version()}; ready ${Date.now() - opened} ms after opening; boot ${info.bootMs.toFixed(0)} ms, fill ${info.fillMs.toFixed(0)} ms`);
  check('Relate starts on a worker and reports its version', info.components.some((c) => c.name === 'Relate'), JSON.stringify(info.components.find((c) => c.name === 'Relate')));
  check('the store holds the data file\'s counts', info.counts.nodes === 7698 && info.counts.relationships === 36906, `${info.counts.nodes} airports, ${info.counts.relationships} routes`);
  check('the status line says so', /7,698 airports and 36,906 routes/.test(await text('#status')));
  check('nine examples are offered', await count('#examples button') === 9);
  check('the header has the mark and the three steps', await count('.top .logo .rabbit') === 1 && await count('#steps li[data-step]') === 3);

  // ---- The opening example, through its button ---------------------------------------------------------
  // Nobody presses anything: once the store is ready the page runs its first example by itself.
  await page.waitForFunction(() => window.hopByHop.state.runs.length === 1 && !window.hopByHop.state.busy, { timeout: 60000 });
  const first = await summary();
  check('the page runs its first example by itself, says so, and marks it in the list', first.status === 'ok' && /first question was run for you/.test(await text('#runstate')) && await count('#examples button.is-shown[data-example="1"]') === 1, await text('#runstate'));
  const rows = first.profile.rows.map((r) => [r.flights, r.airports]);
  console.log(`      opening example: execute ${first.profile.execute_ms.toFixed(1)} ms, ${first.jsonLength} characters of JSON`);
  check('the opening example returns seven rows', JSON.stringify(rows) === JSON.stringify([[1, 137], [2, 1418], [3, 1237], [4, 300], [5, 56], [6, 16], [7, 2]]), JSON.stringify(rows));
  check('the result table shows them', await count('#result tbody tr') === 7 && /^7 rows/.test(await text('#result-count')), await text('#result-count'));
  check('Relate\'s own rendering of the rows is offered', first.rendered?.kind === 'table' && /flights/.test(first.rendered.text), first.rendered?.kind);
  check('the timings are Relate\'s numbers', await count('#timings .times dd') === 5 && (await text('#timings')).includes(String(first.profile.plan_cache)));
  check('the plan has a card for each operator', await count('#plan .op') === 2 && /Expand/.test(await text('#op-1 h3')) && /EagerAggregation/.test(await text('#op-0 h3')));
  check('the operator that took the most time is marked', await count('#op-1 .tag.most') === 1 && await count('#op-0 .tag.most') === 0);
  check('how the pattern ran is on its card', /kernel\.rung\s*walker/.test(await text('#op-1')) && /frontier_decline\s*path-count/.test(await text('#op-1')));
  check('and said in plain words, marked as the page\'s reading with its source', /per-row walker ran this pattern/.test(await text('#op-1 .readings')) && await count('#op-1 .readings a[href*="relatedb/relate/blob/main/docs/adr/0538"]') === 1 && await count('#op-0 .readings') === 0);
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

  // ---- The map ------------------------------------------------------------------------------------------
  /** Waits until the lighting has played to its end and returns the map's own account of it. */
  const played = async () => { await page.waitForFunction(() => { const s = window.hopByHop.map.stats(); return !s.playing && s.shown === s.hops; }, { timeout: 60000 }); return page.evaluate(() => window.hopByHop.map.stats()); };
  const drawn = await played();
  check('the map draws every airport and route the store holds', drawn.nodes === 7698 && drawn.relationships === 36906, `${drawn.nodes} dots, ${drawn.relationships} arcs, base layer drawn in ${drawn.baseMs.toFixed(0)} ms`);
  check('the seven hops of the opening example play to the end', drawn.hops === 7 && drawn.shown === 7 && /Lit: all 7 hops/.test(await text('#hopstate')), await text('#hopstate'));
  check('while they play, the map keeps 30 frames a second', drawn.frames.count > 30 && drawn.frames.median <= 34, `${drawn.frames.count} frames, median ${drawn.frames.median?.toFixed(1)} ms, 95th percentile ${drawn.frames.p95?.toFixed(1)} ms, longest ${drawn.frames.max?.toFixed(1)} ms`);
  check('each hop has its colour in the table', await count('#hop-table .swatch') === 7);
  check('after the hops have played the header marks step 3', (await page.$eval('#steps', (e) => e.dataset.active)) === '3');
  await page.click('#hop-table tbody tr[data-hop="3"]');
  check('choosing a hop in the table shows the map up to that hop', (await page.evaluate(() => window.hopByHop.map.stats().shown)) === 3 && /hops 1 to 3 of 7/.test(await text('#hopstate')) && await count('#hop-table tr.is-current[data-hop="3"]') === 1, await text('#hopstate'));
  await page.click('#next');
  check('Hop ▶ lights the next hop', (await page.evaluate(() => window.hopByHop.map.stats().shown)) === 4);
  // Without a mouse: Tab reaches a hop row and an operator card, Enter chooses them, Ctrl+Enter runs.
  await page.focus('#hop-table tbody tr[data-hop="2"]');
  await page.keyboard.press('Enter');
  await page.focus('#op-0');
  await page.keyboard.press('Enter');
  check('a hop and an operator can be chosen with the keyboard', (await page.evaluate(() => window.hopByHop.map.stats().shown)) === 2 && await count('#op-0.is-selected') === 1);
  await page.focus('#statement');
  const byKeys = await runBy(async () => { await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control'); });
  check('Ctrl+Enter in the statement box runs it', byKeys.status === 'ok' && byKeys.statement === first.statement);
  await played();
  // Pointing at Zurich: its name, and that the lit paths start there.
  const zurich = await page.evaluate(async () => { const r = await window.hopByHop.engine.run("MATCH (a:Airport {iata: 'ZRH'}) RETURN id(a) AS id"); const box = document.getElementById('map').getBoundingClientRect(); const [x, y] = window.hopByHop.map.screenOf(r.envelope.rows[0].id); return [box.left + x, box.top + y]; });
  await page.mouse.move(zurich[0] + 1, zurich[1] + 1);
  check('pointing at an airport names it and says when a path reached it', /Zürich Airport/.test(await text('#map .tip')) && /A start of the lit paths/.test(await text('#map .tip')), (await text('#map .tip')).slice(0, 80));
  await page.mouse.move(5, 5);
  check('the tooltip goes when the pointer leaves the map', await page.$eval('#map .tip', (e) => e.hidden && getComputedStyle(e).display === 'none'));
  check('the hop table fits its panel', await page.$eval('#hops .tablewrap', (e) => e.scrollWidth <= e.clientWidth + 1));
  await page.click('#replay');
  await played();
  await page.screenshot({ path: path.join(shots, 'wide-opening-example.png'), fullPage: true });
  const swatch = () => page.$eval('#hop-table .swatch', (e) => getComputedStyle(e).backgroundColor);
  const darkSwatch = await swatch();
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
  await page.waitForFunction((was) => getComputedStyle(document.querySelector('#hop-table .swatch')).backgroundColor !== was, { timeout: 5000 }, darkSwatch).catch(() => {});
  const lightSwatch = await swatch();
  check('in the light scheme the hop colours change with the map', lightSwatch === 'rgb(14, 61, 126)' && darkSwatch === 'rgb(204, 227, 253)', `hop 1: ${darkSwatch} dark, ${lightSwatch} light`);
  await page.screenshot({ path: path.join(shots, 'wide-opening-example-light.png'), fullPage: true });
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
  await page.click('#fit');
  await page.screenshot({ path: path.join(shots, 'map-fit-to-lit.png'), clip: await page.$eval('#map', (e) => { const b = e.getBoundingClientRect(); return { x: b.left, y: b.top + window.scrollY, width: b.width, height: b.height }; }) });
  await page.click('#world');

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
  const big = await played();
  check('a hop of 11,743 relationships fades in and the map keeps its frame rate', big.shown === 2 && big.frames.median <= 34, `${big.frames.count} frames, median ${big.frames.median?.toFixed(1)} ms, 95th percentile ${big.frames.p95?.toFixed(1)} ms, longest ${big.frames.max?.toFixed(1)} ms`);
  await page.screenshot({ path: path.join(shots, 'map-two-flights.png'), clip: await page.$eval('#map', (e) => { const b = e.getBoundingClientRect(); return { x: b.left, y: b.top + window.scrollY, width: b.width, height: b.height }; }) });
  const six = await runBy(() => page.click('#examples button[data-example="6"]'));
  check('paths in a result are shown as paths', six.rowsTotal === 12 && six.profile.columnTypes[0] === 'PATH' && /^path: 2 relationships/.test(await text('#result tbody td')), `${six.rowsTotal} rows, ${six.rendered?.kind} rendering`);
  check('paths in a result are lit as they are, with no second statement', six.lens.source === 'result' && six.lens.paths === 12 && !six.lens.statement && JSON.stringify(six.hops.rows) === '[[1,12,12,12,0],[2,12,1,1,12]]', JSON.stringify(six.hops.rows));

  // ---- Runs, two of them side by side, and a remedy ----------------------------------------------------
  const runCount = () => page.evaluate(() => window.hopByHop.state.runs.length);
  check('every run of the visit has a card', await count('#runs .run') === await runCount(), `${await runCount()} runs`);
  const three = await runBy(() => page.click('#examples button[data-example="3"]'));
  const four = await runBy(() => page.click('#examples button[data-example="4"]'));
  await page.click(`#runs .run[data-run="${three.id}"] .pin[data-pin="a"]`);
  await page.click(`#runs .run[data-run="${four.id}"] .pin[data-pin="b"]`);
  const row = (label) => page.$eval(`#compare-table tr[data-label="${label}"]`, (tr) => ({ differs: tr.classList.contains('differs'), a: tr.children[1].textContent, b: tr.children[2].textContent })).catch(() => null);
  const rowsReturned = await row('rows returned'), executeRow = await row('execute_ms');
  check('two runs side by side: the same answer, a different time, and both plans', !(await page.$eval('#compare', (e) => e.hidden)) && rowsReturned && !rowsReturned.differs && executeRow?.differs && await count('#a-op-1') === 1 && await count('#b-op-1') === 1,
    `count(*) ${three.profile.execute_ms.toFixed(1)} ms, count(p) ${four.profile.execute_ms.toFixed(1)} ms, both ${three.profile.rows[0].paths} paths`);
  await page.click(`#runs .run[data-run="${five.id}"] .pin[data-pin="b"]`);
  const rung = await row('kernel.rung'), visits = await row('frontier.edge_visits'), hopsRow = await row('hops');
  check('the plan says how each ran: what differs between counting paths and counting airports is marked', rung?.differs && rung.a === 'walker' && rung.b === 'frontier-nfa' && visits?.b === '32,940' && visits.a === '—' && hopsRow?.a === '11,880', JSON.stringify({ rung, visits, hopsRow }));
  const before3 = await runCount();
  await page.click(`#runs .run[data-run="${first.id}"] .run-show`);
  check('choosing a run shows it again without running anything', (await page.evaluate(() => window.hopByHop.state.current.id)) === first.id && await runCount() === before3 && (await hopTable()).length === 7 && /Nothing was run/.test(await text('#runstate')));
  await played();
  const repeated = await runBy(() => page.click('#repeat'), 120000);
  check('Run 5 times shows each execute time and their median', repeated.repeats?.length === 5 && await count('#repeats i') === 5 && /Median/.test(await text('#repeats-text')), repeated.repeats?.map((v) => v.toFixed(1)).join(', '));
  await played();

  const beforeApply = await runCount();
  await page.click('#notices .apply');
  await page.waitForFunction((n) => { const s = window.hopByHop.state; return s.outcome !== null && s.runs.length >= n + 2 && !s.busy; }, { timeout: 180000 }, beforeApply);
  const remedy = await page.evaluate(() => {
    const s = window.hopByHop.state, brief = (r) => ({ id: r.id, label: r.label, repeats: r.repeats, notices: r.profile.notifications.map((n) => n.title), operators: [r.profile.plan.root.operator, ...r.profile.plan.root.children.map((c) => c.operator)] });
    return { before: brief(s.runs.at(-2)), after: brief(s.runs.at(-1)), outcome: s.outcome, pinA: s.pinA, pinB: s.pinB, indexes: s.indexes };
  });
  check('Apply runs the statement five times before the remedy and five times after', remedy.before.repeats?.length === 5 && remedy.after.repeats?.length === 5 && remedy.before.label === 'before the remedy' && remedy.after.label === 'after the remedy',
    `before ${remedy.before.repeats?.map((v) => v.toFixed(0)).join(', ')} ms; after ${remedy.after.repeats?.map((v) => v.toFixed(0)).join(', ')} ms`);
  check('after the remedy the notice is gone and the plan seeks the index', remedy.before.notices.includes('Missing index') && !remedy.after.notices.includes('Missing index') && remedy.after.operators.includes('NodeIndexSeek') && !remedy.before.operators.includes('NodeIndexSeek'), `${remedy.before.operators.join(' > ')} became ${remedy.after.operators.join(' > ')}`);
  check('the two runs are side by side with a sentence built from their numbers', remedy.pinA === remedy.before.id && remedy.pinB === remedy.after.id && remedy.outcome.planChanged === true && /median of 5 runs before and 5 after/.test(await text('#outcome')) && (await text('#outcome')) === remedy.outcome.text, remedy.outcome.text);
  check('the index is listed as added here, with a way to remove it', remedy.indexes.includes('relate_Airport__iata') && /Added here: relate_Airport__iata/.test(await text('#indexes')) && await count('#indexes button[data-index="relate_Airport__iata"]') === 1, await text('#indexes'));
  await page.screenshot({ path: path.join(shots, 'wide-after-remedy.png'), fullPage: true });
  await page.click('#indexes button[data-index="relate_Airport__iata"]');
  await page.waitForFunction(() => !window.hopByHop.state.busy && !/relate_Airport__iata/.test(document.getElementById('indexes').textContent), { timeout: 30000 });
  const restored = await runBy(() => page.click('#examples button[data-example="1"]'));
  check('Remove takes the index out again, and Relate\'s notice returns', restored.profile.notifications.some((n) => n.title === 'Missing index') && !restored.indexes.includes('relate_Airport__iata'), restored.indexes.join(', '));
  await played();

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

  // ---- Asking from the map, following the hops, and the rabbit -------------------------------------------
  await page.click('#world');
  const goroka = await page.evaluate(async () => { const r = await window.hopByHop.engine.run("MATCH (a:Airport {iata: 'GKA'}) RETURN id(a) AS id"); const box = document.getElementById('map').getBoundingClientRect(); const [x, y] = window.hopByHop.map.screenOf(r.envelope.rows[0].id); return [box.left + x, box.top + y]; });
  const worldScale = await page.evaluate(() => window.hopByHop.map.view.scale);
  const hopsBefore = await page.evaluate(() => window.hopByHop.state.rabbitHops);
  await page.click('#follow');
  await page.mouse.move(goroka[0], goroka[1]);
  check('the tooltip says an airport can be pressed', /Press to ask/.test(await text('#map .tip')));
  const picked = await runBy(() => page.mouse.click(goroka[0], goroka[1]));
  check('pressing an airport asks from it', /\{iata: 'GKA'\}/.test(picked.statement) && picked.rowsTotal === 9 && (await page.$eval('#statement', (e) => e.value)) === picked.statement, picked.statement.split('\n')[0]);
  const followed = await page.waitForFunction((w) => window.hopByHop.map.view.scale > w * 1.5, { timeout: 8000 }, worldScale).then(() => true, () => false);
  check('with Follow the hops on, the view moves in on the first hops', followed, `whole map ${worldScale.toFixed(0)}, now ${(await page.evaluate(() => window.hopByHop.map.view.scale)).toFixed(0)} pixels per unit`);
  await played();
  const hopsAfter = await page.evaluate(() => window.hopByHop.state.rabbitHops);
  check('the rabbit takes a hop for each hop on the map', hopsAfter - hopsBefore === 9, `${hopsAfter - hopsBefore} hops for 9`);
  await page.click('#follow');
  await page.click('#rabbit');
  await page.click('#world');
  await page.click('#replay');
  await played();
  check('both can be switched off, and the choice is remembered', (await page.evaluate(() => window.hopByHop.state.rabbitHops)) === hopsAfter && Math.abs((await page.evaluate(() => window.hopByHop.map.view.scale)) - worldScale) < 0.5 && (await page.evaluate(() => localStorage.getItem('hopbyhop.rabbit') + ' ' + localStorage.getItem('hopbyhop.follow'))) === 'off off');
  await page.click('#rabbit');

  // ---- A phrase that stands for a statement: a trip of four legs that light as one journey ----------------
  await type('Office Hops');
  const trip = await runBy(() => page.click('#run'));
  check('typing "office hops" runs a trip of four shortest-path legs, and the box shows the real statement', trip.status === 'ok' && trip.rowsTotal === 1 && /^MATCH p1 = SHORTEST 1/.test(await page.$eval('#statement', (e) => e.value)) && /Office hops: from San Francisco/.test(await text('#example-note')), (await text('#example-note')).slice(0, 70));
  check('the legs join, so they light as one journey, one relationship a hop', trip.lens.source === 'result' && trip.lens.paths === 1 && trip.hops.rows.length >= 4 && trip.hops.rows.every((r) => r[1] === 1) && trip.hops.rows.at(-1)[4] === 1, JSON.stringify(trip.hops.rows.map((r) => r[1])));
  await played();
  await page.click('#fit');
  await page.screenshot({ path: path.join(shots, 'office-hops.png'), clip: await page.$eval('#map', (e) => { const b = e.getBoundingClientRect(); return { x: b.left, y: b.top + window.scrollY, width: b.width, height: b.height }; }) });
  await page.click('#world');

  // ---- The address carries the question -----------------------------------------------------------------
  await runBy(() => page.click('#examples button[data-example="3"]'));
  check('after an example, the address names it', (await page.evaluate(() => location.hash)) === '#d=flights&e=3', await page.evaluate(() => location.hash));
  await type("MATCH (a:Airport {country: 'Iceland'})-[:ROUTE]->(b:Airport)\nRETURN a.name AS airport, count(b) AS routes ORDER BY routes DESC, airport LIMIT 3");
  const iceland = await runBy(() => page.click('#run'));
  const address = await page.evaluate(() => location.href);
  check('after any other statement, the address carries its text', /#d=flights&q=[A-Za-z0-9_-]+$/.test(address) && (await text('#example-note')) === '', address.slice(address.indexOf('#'), address.indexOf('#') + 40) + '…');
  const tab = await browser.newPage();
  tab.on('pageerror', (e) => problems.push(`page error (second tab): ${e.message}`));
  await tab.goto(address, { waitUntil: 'load' });
  await tab.waitForFunction(() => window.hopByHop?.state.runs.length === 1 && !window.hopByHop.state.busy, { timeout: 120000 });
  const shared = await tab.evaluate(() => ({ statement: window.hopByHop.state.current.statement, rows: window.hopByHop.state.current.profile?.rows, box: document.getElementById('statement').value }));
  check('opening that address in a new tab runs the same statement and gets the same rows', shared.statement === iceland.statement && shared.box === iceland.statement && JSON.stringify(shared.rows) === JSON.stringify(iceland.profile.rows), JSON.stringify(shared.rows));
  await tab.close();
  await page.bringToFront();
  await page.click('#share');
  await page.waitForFunction(() => document.getElementById('share-note').textContent !== '', { timeout: 5000 }).catch(() => {});
  check('Copy link says what it did', /copied|Copy this link: http/.test(await text('#share-note')), (await text('#share-note')).slice(0, 60));

  // ---- Explain only ------------------------------------------------------------------------------------
  await type("MATCH p = (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,3}(x:Airport) RETURN count(p) AS paths");
  const explained = await runBy(() => page.click('#explain'));
  check('Explain only shows the plan and does not run', explained.status === 'explained' && explained.profile === null && await count('#plan .tag.idle') === 2 && /not run/.test(await text('#timings')), explained.status);

  // ---- Relate's own error text --------------------------------------------------------------------------
  await type('MATCH (a:Airport RETURN a');
  const wrong = await runBy(() => page.click('#run'));
  check('a refused statement shows Relate\'s own text, with its caret', wrong.status === 'error' && /expected RightParen/.test(await text('#result pre.error')) && /\^/.test(await text('#result pre.error')), wrong.message.split('\n')[0]);

  // ---- Writes are run once; a node without a position; Relate's engine stopping -------------------------
  const one = async (statement, timeout) => { await type(statement); return runBy(() => page.click('#run'), timeout); };
  const sub = await one("MATCH (a:Airport {iata: 'GKA'})-[:ROUTE]->(b) CALL { WITH b CREATE (b)-[:SEEN]->(:Mark) RETURN 1 AS one } RETURN b.name AS name");
  const whyNotLit = await text('#hops');
  const marks = await one('MATCH (m:Mark) RETURN count(m) AS marks');
  check('a write inside CALL { } is run once: such a statement is not lit by a second run, and the page says why', sub.status === 'ok' && sub.rowsTotal === 4 && marks.profile.rows[0].marks === 4 && /CallSubquery/.test(whyNotLit), `${marks.profile.rows[0].marks} marks for ${sub.rowsTotal} rows`);
  await type('CREATE (:Scratch {n: 1})');
  await runBy(() => page.click('#repeat'));
  const notRepeated = await text('#not-repeated').catch(() => '');
  const scratch = await one('MATCH (s:Scratch) RETURN count(s) AS n');
  check('"Run 5 times" does not repeat a statement that writes, and says so', scratch.profile.rows[0].n === 1 && /not repeated/.test(notRepeated), `${scratch.profile.rows[0].n} node; ${notRepeated}`);
  check('nodes without a position are counted and the others are still drawn', /5 of the store's [\d,]+ nodes have no position/.test(await text('#mapnote')) && (await page.evaluate(() => window.hopByHop.map.pos.size)) > 7000, (await text('#mapnote')).slice(0, 150));
  // A shortest path with a filter on each leg and no upper bound: Relate 1.5.0's engine overflows its stack.
  const trap = await one("MATCH p = SHORTEST 1 (:Airport {iata: 'ZRH'})-[r:ROUTE WHERE r.km < 6000]->+(:Airport {iata: 'LHR'}) RETURN [n IN nodes(p) | n.iata] AS via", 150000);
  check('when Relate\'s engine stops on a statement, the page says so and starts it again', trap.status === 'stopped' && trap.stopped?.reason === 'trap' && /Relate's engine stopped on this statement/.test(await text('#result')), `${trap.status}, ${trap.stopped?.reason ?? 'no reason'}: ${trap.stopped?.message ?? trap.message ?? ''}`.slice(0, 150));
  await ready();
  if (await page.$eval('#changed', (e) => !e.hidden).catch(() => false)) { await page.click('#refill'); await ready(); }
  const after = await one('MATCH (m:Mark) RETURN count(m) AS marks');
  const again = await runBy(() => page.click('#examples button[data-example="1"]'));
  check('and the next run works, on a store filled again without what was written', after.profile.rows[0].marks === 0 && again.status === 'ok' && again.rowsTotal === 7 && again.lens.paths === 3166, `${after.profile.rows[0].marks} marks; ${again.rowsTotal} rows, ${again.lens.paths} paths`);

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

  // ---- A second data set: the seven bridges of Königsberg ------------------------------------------------
  await ready();
  await page.select('#dataset', 'konigsberg');
  await page.waitForFunction(() => window.hopByHop.state.dataset?.name === 'konigsberg' && window.hopByHop.state.runs.length === 1 && !window.hopByHop.state.busy, { timeout: 60000 });
  const sixBridges = await summary();
  const bridges = await page.evaluate(() => ({ counts: window.hopByHop.engine.info.counts, drawn: window.hopByHop.map.stats(), kind: window.hopByHop.map.kind, examples: document.querySelectorAll('#examples button').length, status: document.getElementById('status').textContent }));
  check('choosing Königsberg fills a store of four land masses and seven bridges and draws them as a diagram', bridges.counts.nodes === 4 && bridges.counts.relationships === 7 && bridges.drawn.nodes === 4 && bridges.drawn.relationships === 7 && bridges.kind === 'plane' && bridges.examples === 4 && /4 land masses and 7 bridges/.test(bridges.status), bridges.status);
  check('its first example runs by itself: 256 walks over six bridges, six hops', sixBridges.profile.rows[0].walks === 256 && sixBridges.lens.paths === 256 && sixBridges.hops.rows.length === 6 && sixBridges.hops.rows.every((r) => r[1] === 7), JSON.stringify(sixBridges.hops.rows.map((r) => [r[1], r[4]])));
  await played();
  await page.screenshot({ path: path.join(shots, 'konigsberg.png'), clip: await page.$eval('#map', (e) => { const b = e.getBoundingClientRect(); return { x: b.left, y: b.top + window.scrollY, width: b.width, height: b.height }; }) });
  const seven = await runBy(() => page.click('#examples button[data-example="2"]'));
  check('all seven bridges: Relate finds no walk, and nothing is lit', seven.profile.rows[0].walks === 0 && seven.lens.paths === 0 && /Nothing is lit: no path matches/.test(await text('#lit-summary')), await text('#lit-summary'));
  const overMap = async () => ((await page.$eval('#mapmsg', (e) => e.hidden)) ? null : await text('#mapmsg'));
  check('and the map says so in words, with the example\'s explanation', /Nothing lights up: no path matches\..*Euler's answer/.test(await overMap() ?? ''), (await overMap() ?? '').slice(0, 110));
  const degrees = await runBy(() => page.click('#examples button[data-example="3"]'));
  check('a statement whose named pattern walks no relationship says that over the map, and no more', degrees.rowsTotal === 4 && /No relationship is lit\..*only where they start is ringed \(4 of the land masses\)/.test(await overMap() ?? ''), (await overMap() ?? '').slice(0, 150));
  await runBy(() => page.click('#examples button[data-example="1"]'));
  check('when hops play there is no message over the map', (await overMap()) === null);
  await played();
  const kneiphof = await page.evaluate(async () => { const r = await window.hopByHop.engine.run("MATCH (a:Land {name: 'Kneiphof'}) RETURN id(a) AS id"); const box = document.getElementById('map').getBoundingClientRect(); const [x, y] = window.hopByHop.map.screenOf(r.envelope.rows[0].id); return [box.left + x, box.top + y]; });
  const fromIsland = await runBy(() => page.mouse.click(kneiphof[0], kneiphof[1]));
  check('pressing a land mass asks from it', /\{name: 'Kneiphof'\}/.test(fromIsland.statement) && JSON.stringify(fromIsland.profile.rows.map((r) => r.walks)) === '[5,10,24,56,88,48]', JSON.stringify(fromIsland.profile.rows.map((r) => r.walks)));
  if (binary) {
    const r = relate(binary, ['query', '-d', path.join(root, 'demo/konigsberg.rl'), '--read-only', '--json', '--max-rows', '0', fromIsland.statement]);
    check('the command line returns the same rows on demo/konigsberg.rl', JSON.stringify(jsonLines(r.stdout)[0]?.data) === JSON.stringify(fromIsland.profile.rows));
  }
  check('the address names the data set', /^#d=konigsberg&/.test(await page.evaluate(() => location.hash)), await page.evaluate(() => location.hash));
  await played();
  await page.select('#dataset', 'flights');
  await page.waitForFunction(() => window.hopByHop.state.dataset?.name === 'flights' && window.hopByHop.state.runs.length === 1 && !window.hopByHop.state.busy, { timeout: 120000 });
  const back = await page.evaluate(() => ({ kind: window.hopByHop.map.kind, drawn: window.hopByHop.map.stats(), rows: window.hopByHop.state.current.profile.rows.length }));
  check('choosing the flights again brings the map and its first example back', back.kind === 'geographic' && back.drawn.nodes === 7698 && back.drawn.relationships === 36906 && back.rows === 7);
  await played();

  // ---- Reduced motion ----------------------------------------------------------------------------------
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await runBy(() => page.click('#examples button[data-example="1"]'));
  const still = await page.evaluate(() => window.hopByHop.map.stats());
  check('with reduced motion nothing travels: the lit paths are shown whole, and the stepper still works', still.shown === 7 && !still.playing && still.frames.count === 0, `${still.shown} of ${still.hops} hops shown, ${still.frames.count} animation frames`);
  await page.click('#prev');
  check('◀ Hop steps back', (await page.evaluate(() => window.hopByHop.map.stats().shown)) === 6);
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);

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
