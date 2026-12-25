// C++JS compiler worker: real Clang (YoWASP build) running in the browser.
// Exceptions: wasi-sdk 33 exception-enabled libc++ (vendor/eh) + Wasm EH.
// Threads: wasm32-wasip1-threads sysroot (vendor/sysroot) + shared memory.
import { fetchVendorTree } from './tar.js';

const CLANG_BUNDLE = 'https://cdn.jsdelivr.net/npm/@yowasp/clang@22.0.0-git20695-13/gen/bundle.js';
const BITS = [
  'algorithm','array','bitset','cassert','cctype','cerrno','cfenv','cfloat','charconv','chrono',
  'cinttypes','climits','clocale','cmath','complex','condition_variable','csetjmp','csignal',
  'cstdarg','cstddef','cstdint','cstdio','cstdlib','cstring','ctime','cuchar','cwchar','cwctype',
  'deque','exception','fstream','functional','future','iomanip','ios','iosfwd','iostream','istream',
  'iterator','limits','list','locale','map','memory','mutex','new','numeric','optional','ostream',
  'queue','random','ratio','regex','set','shared_mutex','sstream','stack','stdexcept','streambuf',
  'string','string_view','system_error','thread','tuple','type_traits','typeinfo','unordered_map',
  'unordered_set','utility','valarray','variant','vector',
].map((h) => `#include <${h}>`).join('\n') + '\n';

let clangPromise = null;
let vendorPromise = null;

function loadClang(onProgress) {
  clangPromise ??= import(/* @vite-ignore */ CLANG_BUNDLE);
  return clangPromise;
}
function loadVendor() {
  vendorPromise ??= fetchVendorTree(new URL('./vendor/vendor.tar.gz', import.meta.url));
  return vendorPromise;
}

function filesToTree(files) {
  const root = {};
  for (const f of files) {
    const parts = f.name.split('/').filter(Boolean);
    let node = root;
    for (const part of parts.slice(0, -1)) node = node[part] ??= {};
    node[parts[parts.length - 1]] = f.content;
  }
  return root;
}

async function compile({ files, std, opt, warnings, extraFlags, threadMode }) {
  const [{ runClang }, vendor] = await Promise.all([loadClang(), loadVendor()]);
  const sources = files.filter((f) => /\.(cpp|cc|cxx|c)$/.test(f.name)).map((f) => f.name);
  if (!sources.length) throw new Error('コンパイル対象の .cpp ファイルがありません');
  const tree = filesToTree(files);
  tree.bits = { 'stdc++.h': BITS };
  const warnFlags = warnings.flatMap((w) => [`-W${w}`]);
  const extra = extraFlags.trim() ? extraFlags.trim().split(/\s+/) : [];
  let args;
  if (threadMode) {
    tree.sysroot = vendor.sysroot;
    tree.rt = vendor.rt;
    const L = 'sysroot/lib/wasm32-wasip1-threads';
    args = [
      'clang++', '--target=wasm32-wasip1-threads', '--sysroot=sysroot',
      `-std=${std}`, `-${opt}`, '-pthread', ...warnFlags, ...extra,
      '-fwasm-exceptions', '-mllvm', '-wasm-use-legacy-eh=false',
      '-nostdlib', '-isystem', 'sysroot/include/wasm32-wasip1-threads/eh/c++/v1', '-isystem', '.',
      ...sources, `${L}/crt1.o`, `-L${L}/eh`, `-L${L}`,
      '-lc++', '-lc++abi', '-lunwind', '-lpthread', '-lc', '-lm',
      'rt/libclang_rt.builtins.a',
      '-Wl,--import-memory', '-Wl,--shared-memory', '-Wl,--max-memory=67108864',
      '-Wl,--export=__wasm_init_tls', '-Wl,--export=__tls_size',
      '-Wl,--export=__tls_align', '-Wl,--export=__tls_base',
      '-o', 'main.wasm',
    ];
  } else {
    tree.eh = vendor.eh;
    args = [
      'clang++', `-std=${std}`, `-${opt}`, ...warnFlags, ...extra,
      '-fwasm-exceptions', '-mllvm', '-wasm-use-legacy-eh=false',
      '-nostdlib++', '-Leh', '-isystem', '.',
      ...sources, '-lc++', '-lc++abi', '-lunwind',
      '-o', 'main.wasm',
    ];
  }
  let stderr = '';
  const dec = new TextDecoder();
  try {
    const out = await runClang(args, tree, {
      stdout: (s) => { if (s) stderr += dec.decode(s); },
      stderr: (s) => { if (s) stderr += dec.decode(s); },
      fetchProgress: ({ totalLength, doneLength }) => {
        self.postMessage({ type: 'progress', done: doneLength, total: totalLength });
      },
    });
    return { wasm: out['main.wasm'], diagnostics: stderr };
  } catch (e) {
    const err = new Error(stderr.trim() || e.message);
    err.diagnostics = stderr;
    throw err;
  }
}

self.onmessage = async (ev) => {
  const { id, ...req } = ev.data;
  try {
    const { wasm, diagnostics } = await compile(req);
    self.postMessage({ id, ok: true, wasm, diagnostics }, [wasm.buffer]);
  } catch (e) {
    self.postMessage({ id, ok: false, error: e.message, diagnostics: e.diagnostics ?? '' });
  }
};
