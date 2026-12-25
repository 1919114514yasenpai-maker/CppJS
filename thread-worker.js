// One C++ thread = one Web Worker sharing the program's memory.
import { makeWasiHost, ExitError } from './wasi-host.js';

self.onmessage = async (ev) => {
  const { wasm, memory, tid, startArg } = ev.data;
  try {
    const mod = await WebAssembly.compile(wasm);
    const inst = await WebAssembly.instantiate(mod, {
      env: { memory },
      wasi_snapshot_preview1: makeWasiHost({
        memory,
        onOutput: (text, isErr) => self.postMessage({ type: 'output', text, isErr }),
      }),
      wasi: { 'thread-spawn': () => -1 },
    });
    inst.exports.wasi_thread_start(tid, startArg);
  } catch (e) {
    if (!(e instanceof ExitError)) {
      self.postMessage({ type: 'output', text: `\n[thread ${tid} error] ${e.message}\n`, isErr: true });
    }
  } finally {
    self.postMessage({ type: 'thread-done', tid });
  }
};
