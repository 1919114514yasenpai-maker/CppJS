// Verifies C++JS end to end in Node: compile with the same YoWASP Clang and
// vendor libraries the browser uses, then run under the same WASI host.
import { runClang } from '@yowasp/clang';
import { Worker } from 'node:worker_threads';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { untar } from '../tar.js';
import { makeWasiHost, ExitError } from '../wasi-host.js';

const vendor = untar(zlib.gunzipSync(fs.readFileSync(new URL('../vendor/vendor.tar.gz', import.meta.url))));
const BITS = '#include <bits/stdc++.h>\n'; // placeholder, replaced below
const bitsHeader = [
  'algorithm','array','chrono','cmath','cstdint','cstdio','cstdlib','cstring','deque','exception',
  'fstream','functional','iomanip','iostream','iterator','limits','map','memory','mutex','numeric',
  'optional','queue','random','set','sstream','stack','stdexcept','string','thread','tuple',
  'unordered_map','unordered_set','utility','vector',
].map((h) => `#include <${h}>`).join('\n') + '\n';

async function compile(files, threadMode = false) {
  const tree = { bits: { 'stdc++.h': bitsHeader } };
  for (const [name, content] of Object.entries(files)) tree[name] = content;
  const sources = Object.keys(files).filter((n) => /\.(cpp|cc|cxx)$/.test(n));
  let args;
  if (threadMode) {
    tree.sysroot = vendor.sysroot; tree.rt = vendor.rt;
    const L = 'sysroot/lib/wasm32-wasip1-threads';
    args = ['clang++', '--target=wasm32-wasip1-threads', '--sysroot=sysroot', '-std=c++20', '-O2',
      '-pthread', '-Wall', '-fwasm-exceptions', '-mllvm', '-wasm-use-legacy-eh=false', '-nostdlib',
      '-isystem', 'sysroot/include/wasm32-wasip1-threads/eh/c++/v1', '-isystem', '.',
      ...sources, `${L}/crt1.o`, `-L${L}/eh`, `-L${L}`, '-lc++', '-lc++abi', '-lunwind',
      '-lpthread', '-lc', '-lm', 'rt/libclang_rt.builtins.a',
      '-Wl,--import-memory', '-Wl,--shared-memory', '-Wl,--max-memory=67108864',
      '-Wl,--export=__wasm_init_tls', '-Wl,--export=__tls_size',
      '-Wl,--export=__tls_align', '-Wl,--export=__tls_base', '-o', 'main.wasm'];
  } else {
    tree.eh = vendor.eh;
    args = ['clang++', '-std=c++20', '-O2', '-Wall', '-fwasm-exceptions', '-mllvm',
      '-wasm-use-legacy-eh=false', '-nostdlib++', '-Leh', '-isystem', '.',
      ...sources, '-lc++', '-lc++abi', '-lunwind', '-o', 'main.wasm'];
  }
  let stderr = '';
  const dec = new TextDecoder();
  try {
    const out = await runClang(args, tree, { stderr: (s) => { if (s) stderr += dec.decode(s); } });
    return { wasm: out['main.wasm'], diagnostics: stderr };
  } catch (e) {
    throw new Error(stderr || e.message);
  }
}

async function run(wasm, { stdin = '', argv = ['main'], threadMode = false } = {}) {
  let output = '';
  const onOutput = (t) => { output += t; };
  const mod = await WebAssembly.compile(wasm);
  if (threadMode) {
    const memory = new WebAssembly.Memory({ initial: 256, maximum: 1024, shared: true });
    let nextTid = 1; const workers = [];
    const inst = await WebAssembly.instantiate(mod, {
      env: { memory },
      wasi_snapshot_preview1: makeWasiHost({ memory, stdin, argv, onOutput }),
      wasi: { 'thread-spawn': (startArg) => {
        const tid = nextTid++;
        const w = new Worker(new URL('./thread-runner.mjs', import.meta.url),
          { workerData: { wasm, memory, tid, startArg } });
        workers.push(w); return tid;
      } },
    });
    let code = 0;
    try { inst.exports._start(); } catch (e) { if (e instanceof ExitError) code = e.code; else throw e; }
    await Promise.all(workers.map((w) => new Promise((r) => w.on('exit', r))));
    return { output, code };
  }
  const holder = { buffer: new ArrayBuffer(0) };
  const inst = await WebAssembly.instantiate(mod, {
    wasi_snapshot_preview1: makeWasiHost({ memory: holder, stdin, argv, onOutput }),
    wasi: { 'thread-spawn': () => -1 },
  });
  Object.defineProperty(holder, 'buffer', { get: () => inst.exports.memory.buffer });
  let code = 0;
  try { inst.exports._start(); } catch (e) { if (e instanceof ExitError) code = e.code; else throw e; }
  return { output, code };
}

const cases = [
  { name: 'hello', files: { 'main.cpp': '#include <iostream>\nint main(){std::cout<<"hello\\n";}' }, expect: 'hello\n' },
  { name: 'stl+bits', files: { 'main.cpp': '#include <bits/stdc++.h>\nusing namespace std;int main(){vector<int>v{3,1,2};sort(v.begin(),v.end());for(int x:v)cout<<x;cout<<"\\n";}' }, expect: '123\n' },
  { name: 'exceptions', files: { 'main.cpp': '#include <iostream>\n#include <stdexcept>\n#include <vector>\nstruct D{~D(){std::cout<<"dtor\\n";}};\nvoid f(){D d;throw std::runtime_error("boom");}\nint main(){try{std::vector<int>v{1};std::cout<<v.at(5);}catch(const std::exception&e){std::cout<<"caught\\n";}try{f();}catch(const std::exception&e){std::cout<<"caught2 "<<e.what()<<"\\n";}}' },
    expect: 'caught\ndtor\ncaught2 boom\n' },
  { name: 'stdin+argv', files: { 'main.cpp': '#include <iostream>\nint main(int argc,char**argv){int n;std::cin>>n;std::cout<<argv[1]<<" "<<n*2<<"\\n";}' },
    stdin: '21\n', argv: ['main', 'arg!'], expect: 'arg! 42\n' },
  { name: 'multi-file', files: {
      'main.cpp': '#include <iostream>\n#include "g.hpp"\nint main(){std::cout<<g()<<"\\n";}',
      'g.hpp': '#pragma once\n#include <string>\nstd::string g();',
      'g.cpp': '#include "g.hpp"\nstd::string g(){return "multi";}' },
    expect: 'multi\n' },
  { name: 'file-io', files: { 'main.cpp': '#include <fstream>\n#include <iostream>\n#include <string>\nint main(){{std::ofstream o("m.txt");o<<"memo\\n";}std::ifstream i("m.txt");std::string s;std::getline(i,s);std::cout<<s<<"\\n";}' },
    expect: 'memo\n' },
  { name: 'threads+exceptions', threadMode: true,
    files: { 'main.cpp': '#include <iostream>\n#include <thread>\n#include <mutex>\n#include <vector>\nint main(){std::mutex m;int x=0;std::vector<std::thread>ts;for(int i=0;i<4;i++)ts.emplace_back([&]{for(int j=0;j<1000;j++){std::lock_guard<std::mutex>g(m);x++;}});for(auto&t:ts)t.join();std::cout<<"x="<<x<<"\\n";try{throw 7;}catch(int e){std::cout<<"exc "<<e<<"\\n";}return x==4000?0:1;}' },
    expect: 'x=4000\nexc 7\n' },
];

let failed = 0;
for (const c of cases) {
  try {
    const { wasm } = await compile(c.files, c.threadMode);
    const { output, code } = await run(wasm, c);
    const ok = output === c.expect && code === 0;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${c.name} (exit ${code}) output=${JSON.stringify(output)}`);
    if (!ok) failed++;
  } catch (e) {
    console.log(`FAIL ${c.name}: ${e.message.slice(0, 500)}`); failed++;
  }
}
// Compile error diagnostics
try {
  await compile({ 'main.cpp': 'int main(){ return undefined_symbol; }' });
  console.log('FAIL compile-error: unexpectedly succeeded'); failed++;
} catch (e) {
  const ok = /error/.test(e.message);
  console.log(`${ok ? 'PASS' : 'FAIL'} compile-error diagnostics`);
  if (!ok) failed++;
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
