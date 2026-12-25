const $ = (id) => document.getElementById(id);

const SAMPLES = {
  'Hello World': { threads: false, files: { 'main.cpp': `#include <iostream>\n\nint main() {\n    std::cout << "Hello, C++JS!" << std::endl;\n    return 0;\n}\n` } },
  'STL / algorithm': { threads: false, files: { 'main.cpp': `#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    vector<int> v = {5, 2, 8, 1, 9, 3};\n    sort(v.begin(), v.end());\n    map<string, int> m;\n    for (int x : v) { cout << x << ' '; m["sum"] += x; }\n    cout << "\\nsum = " << m["sum"] << endl;\n}\n` } },
  '例外 (throw/try)': { threads: false, files: { 'main.cpp': `#include <iostream>\n#include <stdexcept>\n#include <vector>\n\nstruct Guard { ~Guard() { std::cout << "デストラクタ実行\\n"; } };\nvoid boom() { Guard g; throw std::runtime_error("boom!"); }\n\nint main() {\n    try {\n        std::vector<int> v{1, 2, 3};\n        std::cout << v.at(10) << "\\n";\n    } catch (const std::exception& e) {\n        std::cout << "catch: " << e.what() << "\\n";\n    }\n    try { boom(); } catch (const std::exception& e) {\n        std::cout << "catch2: " << e.what() << "\\n";\n    }\n}\n` } },
  'スレッド (std::thread)': { threads: true, files: { 'main.cpp': `#include <iostream>\n#include <thread>\n#include <mutex>\n#include <vector>\n\nint main() {\n    std::mutex m;\n    int x = 0;\n    std::vector<std::thread> ts;\n    for (int i = 0; i < 4; i++)\n        ts.emplace_back([&] {\n            for (int j = 0; j < 1000; j++) {\n                std::lock_guard<std::mutex> g(m);\n                x++;\n            }\n        });\n    for (auto& t : ts) t.join();\n    std::cout << "x = " << x << " (期待値 4000)\\n";\n}\n` } },
  'クラス / テンプレート': { threads: false, files: { 'main.cpp': `#include <iostream>\n#include <memory>\n#include <string>\n\ntemplate <typename T>\nT twice(T v) { return v + v; }\n\nstruct Animal {\n    virtual ~Animal() = default;\n    virtual std::string cry() const = 0;\n};\nstruct Cat : Animal { std::string cry() const override { return "にゃー"; } };\n\nint main() {\n    std::unique_ptr<Animal> a = std::make_unique<Cat>();\n    std::cout << a->cry() << " " << twice(21) << " " << twice(std::string("ab")) << "\\n";\n}\n` } },
  'stdin / argv': { threads: false, stdin: '3\n10 20 30\n', files: { 'main.cpp': `#include <iostream>\n\nint main(int argc, char** argv) {\n    for (int i = 0; i < argc; i++) std::cout << "argv[" << i << "] = " << argv[i] << "\\n";\n    int n, sum = 0;\n    if (std::cin >> n) { for (int i = 0, x; i < n && std::cin >> x; i++) sum += x; }\n    std::cout << "sum = " << sum << "\\n";\n}\n` } },
  '複数ファイル': { threads: false, files: {
    'main.cpp': `#include <iostream>\n#include "greet.hpp"\n\nint main() { std::cout << greet("むつ") << "\\n"; }\n`,
    'greet.hpp': `#pragma once\n#include <string>\nstd::string greet(const std::string& name);\n`,
    'greet.cpp': `#include "greet.hpp"\nstd::string greet(const std::string& name) { return "こんにちは、" + name + "!"; }\n`,
  } },
  'ファイルI/O': { threads: false, files: { 'main.cpp': `#include <fstream>\n#include <iostream>\n#include <string>\n\nint main() {\n    { std::ofstream out("memo.txt"); out << "ブラウザの中のファイル\\n"; }\n    std::ifstream in("memo.txt");\n    std::string line;\n    std::getline(in, line);\n    std::cout << line << "\\n";\n}\n` } },
};

// --- state ---
let files = [{ name: 'main.cpp', content: SAMPLES['Hello World'].files['main.cpp'] }];
let active = 0;
try {
  const saved = JSON.parse(localStorage.getItem('cppjs-draft') || 'null');
  if (saved?.files?.length) { files = saved.files; $('stdin').value = saved.stdin || ''; }
} catch { /* ignore */ }

const editor = $('editor');
function saveDraft() {
  files[active].content = editor.value;
  localStorage.setItem('cppjs-draft', JSON.stringify({ files, stdin: $('stdin').value }));
}
function renderTabs() {
  const tabs = $('tabs');
  tabs.innerHTML = '';
  files.forEach((f, i) => {
    const el = document.createElement('span');
    el.className = 'tab' + (i === active ? ' active' : '');
    el.textContent = f.name;
    const x = document.createElement('span');
    x.className = 'x'; x.textContent = '×'; x.title = '削除';
    x.onclick = (e) => {
      e.stopPropagation();
      if (files.length === 1) return;
      files.splice(i, 1); active = Math.max(0, active - (i <= active ? 1 : 0));
      syncEditor(); renderTabs(); saveDraft();
    };
    el.appendChild(x);
    el.onclick = () => { files[active].content = editor.value; active = i; syncEditor(); renderTabs(); };
    el.ondblclick = () => {
      const name = prompt('ファイル名', f.name);
      if (name) { f.name = name; renderTabs(); saveDraft(); }
    };
    tabs.appendChild(el);
  });
  const add = document.createElement('span');
  add.className = 'tab'; add.textContent = '＋';
  add.title = 'ファイル追加';
  add.onclick = () => {
    const name = prompt('ファイル名 (.cpp/.hpp など)', 'sub.cpp');
    if (!name) return;
    files[active].content = editor.value;
    files.push({ name, content: '' }); active = files.length - 1;
    syncEditor(); renderTabs(); saveDraft();
  };
  tabs.appendChild(add);
}
function syncEditor() {
  editor.value = files[active].content;
  updateLines();
}
function updateLines() {
  const n = editor.value.split('\n').length;
  $('line-numbers').textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n');
  $('line-numbers').scrollTop = editor.scrollTop;
}
editor.addEventListener('input', () => { updateLines(); saveDraft(); });
editor.addEventListener('scroll', () => { $('line-numbers').scrollTop = editor.scrollTop; });
editor.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') {
    e.preventDefault();
    const { selectionStart: s, selectionEnd: en } = editor;
    editor.setRangeText('    ', s, en, 'end');
    updateLines(); saveDraft();
  }
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') run();
});
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') run();
});

// --- samples / theme / env badge ---
const sampleSel = $('sample');
for (const name of Object.keys(SAMPLES)) {
  const o = document.createElement('option'); o.textContent = name; sampleSel.appendChild(o);
}
sampleSel.onchange = () => {
  const s = SAMPLES[sampleSel.value];
  files = Object.entries(s.files).map(([name, content]) => ({ name, content }));
  active = 0;
  $('stdin').value = s.stdin || '';
  $('threads').checked = !!s.threads;
  syncEditor(); renderTabs(); saveDraft();
};
$('theme').onclick = () => document.body.classList.toggle('light');
const coi = window.crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined';
$('env-badge').textContent = coi ? 'スレッド: 利用可 (COI)' : 'スレッド: 不可 (COOP/COEPなし)';
$('env-badge').title = coi
  ? 'SharedArrayBufferが使えるのでstd::threadが動きます'
  : 'npm start のサーバー、またはCOOP/COEPヘッダ付き配信で開くとstd::threadが使えます';

// --- compile & run ---
let compilerWorker = null, runnerWorker = null, compileSeq = 0, lastWasm = null, runTimer = null;
function getCompiler() {
  compilerWorker ??= new Worker(new URL('./compiler-worker.js', import.meta.url), { type: 'module' });
  return compilerWorker;
}
function setStatus(s) { $('status').textContent = s; }

async function run() {
  files[active].content = editor.value;
  const threadMode = $('threads').checked;
  if (threadMode && !coi) {
    $('output').textContent = 'スレッドモードには SharedArrayBuffer が必要ですが、この配信環境では crossOriginIsolated になっていません。\n`npm start` のサーバー（COOP/COEP付き）で開くか、ヘッダ付きで配信してください。\n（例外は通常モードでも使えます）';
    return;
  }
  $('run').disabled = true; $('stop').disabled = false;
  $('output').textContent = ''; $('diagnostics').textContent = '';
  setStatus('コンパイル中…（初回はコンパイラのダウンロードに時間がかかります）');
  const id = ++compileSeq;
  const worker = getCompiler();
  const result = await new Promise((resolve) => {
    const onMsg = (ev) => {
      if (ev.data.type === 'progress') {
        const pct = ev.data.total ? Math.round(ev.data.done / ev.data.total * 100) : 0;
        setStatus(`コンパイラ取得中… ${pct}%`);
        return;
      }
      if (ev.data.id !== id) return;
      worker.removeEventListener('message', onMsg);
      resolve(ev.data);
    };
    worker.addEventListener('message', onMsg);
    worker.postMessage({
      id, files, threadMode,
      std: $('std').value, opt: $('opt').value,
      warnings: [$('wall').checked && 'all', $('wextra').checked && 'extra', $('wpedantic').checked && 'pedantic'].filter(Boolean),
      extraFlags: $('extra-flags').value,
    });
  });
  $('diagnostics').textContent = result.diagnostics || '';
  if (!result.ok) {
    setStatus('コンパイルエラー');
    $('output').textContent = result.error;
    $('run').disabled = false; $('stop').disabled = true;
    return;
  }
  lastWasm = result.wasm;
  $('download-wasm').disabled = false;
  setStatus('実行中…');
  runnerWorker?.terminate();
  runnerWorker = new Worker(new URL('./runner-worker.js', import.meta.url), { type: 'module' });
  const argv = ['main', ...($('argv').value.trim() ? $('argv').value.trim().split(/\s+/) : [])];
  runTimer = setTimeout(() => stopRun('タイムアウト（10秒）で停止しました'), 10000);
  runnerWorker.onmessage = (ev) => {
    if (ev.data.type === 'output') $('output').textContent += ev.data.text;
    if (ev.data.type === 'done') {
      clearTimeout(runTimer);
      if (ev.data.error) $('output').textContent += `\n[実行エラー] ${ev.data.error}\n`;
      setStatus(`終了コード ${ev.data.exitCode ?? '?'} / ${ev.data.ms}ms`);
      $('run').disabled = false; $('stop').disabled = true;
    }
  };
  runnerWorker.postMessage({ wasm: result.wasm, stdin: $('stdin').value, argv, threadMode });
}
function stopRun(msg) {
  clearTimeout(runTimer);
  runnerWorker?.terminate(); runnerWorker = null;
  compilerWorker?.terminate(); compilerWorker = null;
  if (msg) $('output').textContent += `\n[${msg}]\n`;
  setStatus('停止');
  $('run').disabled = false; $('stop').disabled = true;
}
$('run').onclick = run;
$('stop').onclick = () => stopRun('停止しました');
$('download-cpp').onclick = () => {
  files[active].content = editor.value;
  download(new Blob([files[active].content], { type: 'text/plain' }), files[active].name);
};
$('download-wasm').onclick = () => { if (lastWasm) download(new Blob([lastWasm], { type: 'application/wasm' }), 'main.wasm'); };
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  URL.revokeObjectURL(a.href);
}

renderTabs();
syncEditor();
