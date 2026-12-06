// Runs a statement on a store with the Relate command line, read-only. One line that works in every shell.
//
//   node tools/query.mjs <file.cypher | "statement"> [--store demo/konigsberg.rl] [--param name=value ...] [--profile] [--json]
//
//   node tools/query.mjs demo/queries/01-flights-from-zurich.cypher
//   node tools/query.mjs demo/queries/01-flights-from-zurich.cypher --profile
//   node tools/query.mjs "MATCH (a:Airport) RETURN count(a) AS airports"
//
// It uses the binary that tools/get-relate.mjs downloaded, or the one named by HOPBYHOP_RELATE, or `relate` on
// the PATH, and prints the command it runs first, so that it can be repeated without this script.
// The store is opened with --read-only and every row is printed (--max-rows 0).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { findRelate, relate, root } from './relate.mjs';

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(`--${name}`);
const value = (name) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined; };
const what = argv.find((a, i) => !a.startsWith('--') && !['--store', '--relate', '--param'].includes(argv[i - 1]));
// Parameters for the $names in the statement, as Relate's command line takes them: --param name=value, repeated.
const params = argv.flatMap((a, i) => (a === '--param' && argv[i + 1] ? ['--param', argv[i + 1]] : []));
if (!what) { console.error('Usage: node tools/query.mjs <file.cypher | "statement"> [--store <file.rl>] [--profile] [--json]'); process.exit(2); }

const binary = findRelate(value('relate'));
const store = value('store') ?? 'demo/flights.rl';
const fromFile = existsSync(path.resolve(root, what)) || existsSync(what);
// A word that names a file and does not exist is an error, never a statement for Relate.
if (!fromFile && (/\.cypher$/i.test(what) || (!/\s/.test(what) && /[\\/]/.test(what)))) { console.error(`No such file: ${what}`); process.exit(2); }
const text = fromFile ? readFileSync(existsSync(what) ? what : path.resolve(root, what), 'utf8') : what;
// A query file starts with comment lines that say what it returns; Relate gets the statement only.
const statement = text.split('\n').filter((line) => !line.startsWith('//')).join('\n').trim();
const profile = flag('profile'), json = flag('json') || profile;
const args = ['query', '-d', store, '--read-only', json ? '--json' : '--markdown', '--max-rows', '0', ...params, `${profile ? 'PROFILE ' : ''}${statement}`];

// The command, as it can be pasted into a shell: the statement on one line, in double quotes.
const oneLine = args.at(-1).replace(/\s+/g, ' ');
console.error(`${(path.relative(process.cwd(), binary) || binary).replace(/\\/g, '/')} ${args.slice(0, -1).join(' ')} "${oneLine.replace(/"/g, '\\"')}"\n`);
const done = relate(binary, args);
if (done.stderr) process.stderr.write(done.stderr);
process.exitCode = done.status ?? 1;
const line = done.stdout.split(/\r?\n/).find((l) => l.startsWith('{'));
if (!profile || flag('json') || !line) process.stdout.write(done.stdout);
else {
  // With --profile: Relate's own plan table (it is a string inside the JSON answer), its times and its notices.
  const answer = JSON.parse(line);
  console.log(`rows: ${JSON.stringify(answer.data)}\n`);
  console.log(answer.plan?.args?.['string-representation'] ?? '(Relate gave no plan table)');
  const t = answer.timings ?? {};
  console.log(`\nparse ${t.parse_ms?.toFixed(2)} ms, plan ${t.plan_ms?.toFixed(2)} ms, execute ${t.execute_ms?.toFixed(2)} ms`);
  for (const n of answer.notifications ?? []) console.log(`\nnotice ${n.gql_status} ${n.title}: ${n.description}${n.remedy ? `\n  remedy: ${n.remedy}` : ''}`);
}
