// A worker thread that holds one Relate store filled with the flights data and runs one statement per message.
// The page hosts the engine the same way (a Web Worker), because a statement that runs too long can only be
// stopped by ending the thread it runs on.
import { parentPort } from 'node:worker_threads';
import { engine, loadFlights } from './lib.mjs';

const db = engine();
const { times } = loadFlights(db);
parentPort.postMessage({ ready: true, times });
parentPort.on('message', ({ id, statement, params }) => {
  const t = performance.now();
  const text = db.execute(statement, params == null ? null : JSON.stringify(params));
  parentPort.postMessage({ id, text, wall: performance.now() - t });
});
