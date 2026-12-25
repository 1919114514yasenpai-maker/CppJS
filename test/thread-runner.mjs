import { workerData } from 'node:worker_threads';
import { makeWasiHost, ExitError } from '../wasi-host.js';
const { wasm, memory, tid, startArg } = workerData;
const mod = await WebAssembly.compile(wasm);
const inst = await WebAssembly.instantiate(mod, {
  env: { memory },
  wasi_snapshot_preview1: makeWasiHost({ memory, onOutput: (t) => process.stdout.write(t) }),
  wasi: { 'thread-spawn': () => -1 },
});
try { inst.exports.wasi_thread_start(tid, startArg); } catch (e) { if (!(e instanceof ExitError)) throw e; }
