// Converts the two OpenFlights files into the one data file the page and the store are both built from.
//
//   node data/build-data.mjs [--raw data/raw] [--out docs/data/flights.json]
//
// Input:  data/raw/airports.dat and data/raw/routes.dat (fetched by data/fetch-openflights.mjs at a pinned commit).
// Output: docs/data/flights.json. Running it twice gives the same bytes.
//
// What it keeps, and what it leaves out, is counted in the output's "meta" block:
//   - every airport row, with nine of its fourteen columns;
//   - one ROUTE for each ordered pair of airports that has at least one direct listing (stops = 0) in routes.dat
//     and whose two airport ids are both in airports.dat. A listing from an airport to itself is left out.
// Two values on a route are not in the source and are worked out here:
//   - listings: the number of rows of routes.dat for that ordered pair (one row per airline code);
//   - km: the great-circle distance between the two airports' coordinates, mean Earth radius 6371.0088 km, rounded.
// No airline code or airline id is written: a route says only that the pair is listed.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const rawDir = path.resolve(root, args.raw || 'data/raw');
const outFile = path.resolve(root, args.out || 'docs/data/flights.json');
const source = JSON.parse(readFileSync(path.join(root, 'data/source.json'), 'utf8'));

/** Parses OpenFlights' comma-separated text: fields may be quoted, and a quote inside a field is written \" or "". */
export function parseDat(text) {
  const rows = []; let row = []; let cell = ''; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if ((c === '\\' || c === '"') && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const nul = (v) => (v === '\\N' || v === '' ? null : v);
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const round6 = (x) => Math.round(x * 1e6) / 1e6;

/** Great-circle distance in kilometres between two points given in degrees. */
export function greatCircleKm(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(h)));
}

const airportsBytes = readFileSync(path.join(rawDir, 'airports.dat'));
const routesBytes = readFileSync(path.join(rawDir, 'routes.dat'));
for (const [name, bytes] of [['airports.dat', airportsBytes], ['routes.dat', routesBytes]]) {
  const want = source.files.find((f) => f.name === name).sha256;
  if (sha256(bytes) !== want) throw new Error(`${name} is not the pinned file: sha256 ${sha256(bytes)}, expected ${want}`);
}
const A = parseDat(airportsBytes.toString('utf8'));
const R = parseDat(routesBytes.toString('utf8'));
if (A.some((r) => r.length !== 14)) throw new Error('airports.dat: a row does not have 14 columns');
if (R.some((r) => r.length !== 9)) throw new Error('routes.dat: a row does not have 9 columns');

// ---- Airports: id, name, city, country, IATA, ICAO, latitude, longitude, altitude (columns 0 to 8) ----
const airports = A.map((r) => ({
  id: Number(r[0]), iata: nul(r[4]), icao: nul(r[5]), name: r[1], city: nul(r[2]), country: r[3],
  lat: round6(Number(r[6])), lon: round6(Number(r[7])), altitude: Number(r[8]),
})).sort((a, b) => a.id - b.id);
const byId = new Map(airports.map((a) => [a.id, a]));
if (byId.size !== airports.length) throw new Error('airports.dat: an airport id appears twice');
for (const a of airports) {
  if (!Number.isInteger(a.id) || !Number.isFinite(a.lat) || !Number.isFinite(a.lon) || !Number.isFinite(a.altitude) || !a.name || !a.country) {
    throw new Error(`airports.dat: airport ${a.id} has a value this script does not expect`);
  }
}

// ---- Routes: one per ordered pair of known airports with a direct listing ----
const left = { noAirportId: 0, airportNotInFile: 0, notDirect: 0, sameAirport: 0 };
const pairs = new Map();          // "src>dst" -> Set of airline codes listed for the pair
let directRows = 0;
for (const r of R) {
  const airline = r[0], srcId = nul(r[3]), dstId = nul(r[5]), stops = r[7];
  if (srcId == null || dstId == null) { left.noAirportId++; continue; }
  const s = Number(srcId), d = Number(dstId);
  if (!byId.has(s) || !byId.has(d)) { left.airportNotInFile++; continue; }
  if (stops !== '0') { left.notDirect++; continue; }
  if (s === d) { left.sameAirport++; continue; }
  directRows++;
  const key = `${s}>${d}`;
  if (!pairs.has(key)) pairs.set(key, { s, d, rows: 0, airlines: new Set() });
  const p = pairs.get(key); p.rows++; p.airlines.add(airline);
}
let pairsWithRepeatedAirline = 0;
const routes = [...pairs.values()].map((p) => {
  if (p.airlines.size !== p.rows) pairsWithRepeatedAirline++;
  const a = byId.get(p.s), b = byId.get(p.d);
  return { src: p.s, dst: p.d, listings: p.rows, km: Math.round(greatCircleKm(a.lat, a.lon, b.lat, b.lon)) };
}).sort((x, y) => x.src - y.src || x.dst - y.dst);

const table = (columns, list) => ({ columns, rows: list.map((o) => columns.map((c) => o[c])) });
const out = {
  meta: {
    dataset: 'flights',
    format: 1,
    title: 'OpenFlights airports and routes',
    source: {
      name: source.name, page: source.page, repository: source.repository, commit: source.commit,
      licence: source.licence, licenceUrl: source.licenceUrl, attribution: source.attribution, note: source.note,
      files: [
        { name: 'airports.dat', sha256: sha256(airportsBytes), rows: A.length },
        { name: 'routes.dat', sha256: sha256(routesBytes), rows: R.length },
      ],
    },
    kept: { airports: airports.length, routes: routes.length, routeRowsBehindThem: directRows },
    leftOut: {
      routeRowsWithoutAnAirportId: left.noAirportId,
      routeRowsWhoseAirportIsNotInAirportsDat: left.airportNotInFile,
      routeRowsWithAStop: left.notDirect,
      routeRowsFromAnAirportToItself: left.sameAirport,
      airportColumns: ['timezone', 'dst', 'tz', 'type', 'source'],
      routeColumns: ['airline', 'airlineId', 'codeshare', 'equipment'],
    },
    workedOutHere: {
      'ROUTE.listings': 'rows of routes.dat for the ordered pair (direct listings only)',
      'ROUTE.km': 'great-circle distance between the two airports, mean Earth radius 6371.0088 km, rounded to a whole kilometre',
      'Airport.lat, Airport.lon': 'rounded to six decimal places',
    },
    checks: { pairsWhereAnAirlineIsListedTwice: pairsWithRepeatedAirline },
  },
  airports: table(['id', 'iata', 'icao', 'name', 'city', 'country', 'lat', 'lon', 'altitude'], airports),
  routes: table(['src', 'dst', 'listings', 'km'], routes),
};

// One row per line keeps the file readable in a diff and stable from run to run.
const lines = (t) => `{"columns":${JSON.stringify(t.columns)},"rows":[\n${t.rows.map((r) => JSON.stringify(r)).join(',\n')}\n]}`;
const text = `{"meta":${JSON.stringify(out.meta, null, 1)},\n"airports":${lines(out.airports)},\n"routes":${lines(out.routes)}}\n`;
mkdirSync(path.dirname(outFile), { recursive: true });
writeFileSync(outFile, text);
console.log(`wrote ${path.relative(root, outFile)}: ${airports.length} airports, ${routes.length} routes, ${text.length} bytes, sha256 ${sha256(Buffer.from(text))}`);
console.log(`left out: ${JSON.stringify(left)}; pairs where an airline is listed twice: ${pairsWithRepeatedAirline}`);
