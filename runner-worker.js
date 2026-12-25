// Runs the compiled program under the WASI host. In thread mode the memory
// is shared and wasi.thread-spawn creates thread workers.
import { makeWasiHost, ExitError } from './wasi-host.js';

self.onmessage = async (ev) => {
  const { wasm, stdin, argv, threadMode } = ev.data;
  const started = performance.now();
  const threadWorkers = [];
  let nextTid = 1;
  let threadsAlive = 0;
  try {
    const memory = threadMode
      ? new WebAssembly.Memory({ initial: 256, maximum: 1024, shared: true })
      : null;
    const mod = await WebAssembly.compile(wasm);
    const imports = {
      wasi_snapshot_preview1: null, // filled below (needs memory)
      wasi: {
        'thread-spawn': (startArg) => {
          const tid = nextTid++;
          threadsAlive++;
          const w = new Worker(new URL('./thread-worker.js', import.meta.url), { type: 'module' });
          threadWorkers.push(w);
          w.onmessage = (e) => {
            if (e.data.type === 'output') self.postMessage(e.data);
            if (e.data.type === 'thread-done') { threadsAlive--; w.terminate(); }
          };
          w.onerror = () => { threadsAlive--; };
          w.postMessage({ wasm, memory, tid, startArg });
          return tid;
        },
      },
    };
    let inst;
    if (threadMode) {
      imports.env = { memory };
      imports.wasi_snapshot_preview1 = makeWasiHost({
        memory, stdin, argv,
        onOutput: (text, isErr) => self.postMessage({ type: 'output', text, isErr }),
      });
      inst = await WebAssembly.instantiate(mod, imports);
    } else {
      // Memory is exported by the program; host needs it before instantiation,
      // so use a placeholder object patched right after instantiate. WASI
      // calls only happen from _start, after patching.
      const holder = { buffer: new ArrayBuffer(0) };
      imports.wasi_snapshot_preview1 = makeWasiHost({
        memory: holder, stdin, argv,
        onOutput: (text, isErr) => self.postMessage({ type: 'output', text, isErr }),
      });
      inst = await WebAssembly.instantiate(mod, imports);
      Object.defineProperty(holder, 'buffer', { get: () => inst.exports.memory.buffer });
    }
    let exitCode = 0;
    try {
      inst.exports._start();
    } catch (e) {
      if (e instanceof ExitError) exitCode = e.code;
      else throw e;
    }
    // Wait briefly for spawned threads to finish (join() normally ensures it).
    const deadline = Date.now() + 5000;
    while (threadsAlive > 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 20));
    }
    self.postMessage({ type: 'done', exitCode, ms: Math.round(performance.now() - started) });
  } catch (e) {
    self.postMessage({
      type: 'done', exitCode: null, ms: Math.round(performance.now() - started),
      error: e instanceof ExitError ? null : String(e?.message ?? e),
    });
  } finally {
    for (const w of threadWorkers) w.terminate();
  }
};
