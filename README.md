# C++JS

**▶ デモ: https://cppjs.vercel.app/** （COOP/COEPヘッダ付き、スレッド対応）

ミラー: https://1919114514yasenpai-maker.github.io/CppJS/ （GitHub Pages。ヘッダを付けられないため環境によりスレッド不可）

> **C++JS** runs real Clang 22 (YoWASP build) entirely in your browser and
> compiles & executes your C++14–23 code to WebAssembly on the spot — no
> server involved. Exceptions (`throw`/`try`/`catch`) and threads
> (`std::thread`/`std::mutex`) work too. First visit downloads the compiler
> (~100 MB from CDN, cached afterwards). See below for details (Japanese).

ブラウザで動くC++。「C++JS」という名前の定番プロダクトは確認できなかったので作りました。
近い既存物は [JSCPP](https://github.com/felixhao28/JSCPP)（JavaScript製の限定的なC++インタプリタ）や
[Cpp.js](https://cpp.js.org/) / [Emscripten](https://emscripten.org/)（事前にWasm化する道具）です。

C++JSは玩具のサブセットではなく、**本物のClang 22（[YoWASP](https://yowasp.org/)版）をブラウザ内で動かし**、
書いたC++をその場でWebAssembly（wasm32-wasi）にコンパイルして実行します。コードはサーバーに送られません。

## 機能

- 複数ファイル編集（タブ追加/削除/リネーム、行番号、Tabインデント、下書き自動保存）
- C++14 / 17 / 20 / 23、最適化 -O0〜-O3、-Wall / -Wextra / -Wpedantic、追加フラグ
- 標準入力（stdin）、コマンドライン引数（argv）
- STL、`#include <bits/stdc++.h>` 互換、クラス/継承/仮想関数、テンプレート、ラムダ
- **例外（throw / try / catch）対応** — wasi-sdk 33 の例外対応libc++ + WebAssembly例外処理（exnref）
- **スレッド（std::thread / std::mutex）対応** — wasm32-wasip1-threads + SharedArrayBuffer + Web Worker
- 仮想ファイルシステムへのファイルI/O（std::fstream）
- サンプル集、.cpp / .wasm ダウンロード、ダーク/ライト、モバイル対応
- 実行タイムアウト＋停止ボタン（無限ループ対策）

## 使い方

```sh
npm start        # http://localhost:8080 （COOP/COEPヘッダ付きサーバー）
```

Vercel版デモ（https://cppjs.vercel.app/）は `vercel.json` でCOOP/COEPヘッダを
直接付与しているため、スレッド（SharedArrayBuffer）が有効になります。
GitHub Pages等の静的ホスティングでも動きますが、その場合 `coi-serviceworker.js` が
ヘッダ付与を試みる形になり、ブラウザによりスレッドが使えない場合があります（実測で不可の例あり）。

初回のみコンパイラ本体（約100MB、CDNから）と `vendor/vendor.tar.gz`（約8.5MB）を
ダウンロードします。2回目以降はブラウザキャッシュが効きます。

## 例外とスレッドについて（実証済み）

どちらも「仕様的にできない」ものではありませんでした。

- **例外**: YoWASP版Clangの同梱sysrootは例外なしlibc++のため、そのままではリンクできません。
  wasi-sdk 33（LLVM 22系）の例外対応libc++/libc++abi/libunwindを差し替え、
  `-fwasm-exceptions -mllvm -wasm-use-legacy-eh=false -nostdlib++ -lc++ -lc++abi -lunwind`
  でコンパイルすることで、`vector::at` の例外catchやデストラクタ実行まで動作を確認しています。
  実行にはWebAssembly例外処理対応ブラウザ（Chrome 137+ / Firefox 131+ / Safari 18.4+ 目安）が必要です。
- **スレッド**: wasm32-wasip1-threads用sysrootに差し替え、共有メモリでリンクし、
  `wasi.thread-spawn` をWeb Worker生成で実装することで、`std::thread` + `std::mutex` の
  動作（4スレッド×1000回加算 = 4000）を確認しています。
  ただしSharedArrayBufferには `crossOriginIsolated`（COOP/COEPヘッダ）が必要なため、
  ヘッダを付けられない配信環境ではスレッドだけ使えません。これは配信環境の制約です。

## 制限事項

- ソケット/ネットワーク、fork/exec、シグナル等のOS機能はありません（WASI preview1の範囲）。
- ファイルは実行中だけ存在する仮想FSです（永続化されません）。
- 32bit WebAssemblyのため `sizeof(void*)` / `sizeof(long)` は4です。64bit整数は `long long` を使ってください。

## ブラウザ要件

- WebAssembly例外処理（exnref）対応ブラウザ: Chrome 137+ / Firefox 131+ / Safari 18.4+ 目安
  （例外を使わないコードは、それより古いブラウザでも動く場合があります）
- スレッドには `crossOriginIsolated`（COOP/COEPヘッダ、または同梱の
  `coi-serviceworker.js`）が必要です。付けられない配信環境ではスレッドのみ不可。
- 初回はコンパイラ約100MB＋vendor約8.5MBのダウンロードがあるため、高速回線推奨。

## ファイル構成

| ファイル | 役割 |
|---|---|
| `index.html` / `styles.css` / `app.js` | エディタUI（複数ファイル、サンプル、設定） |
| `compiler-worker.js` | YoWASP Clangを読み込み、C++をwasmにコンパイル |
| `runner-worker.js` / `thread-worker.js` | 生成wasmの実行、`std::thread` 用Worker |
| `wasi-host.js` | WASI preview1ホスト（stdin/argv/仮想FS等） |
| `tar.js` | `vendor/vendor.tar.gz` の展開 |
| `coi-serviceworker.js` | 静的ホスティングでCOOP/COEPを付与 |
| `server.mjs` | ローカル用COOP/COEP付き静的サーバー（`npm start`） |
| `vendor/vendor.tar.gz` | 例外対応libc++一式、wasip1-threads sysroot、compiler-rt builtins |
| `test/` | Node上での検証（`npm test`） |

## 検証

```sh
npm install   # 検証用に @yowasp/clang を取得（アプリ本体はCDNから読みます）
npm test      # Hello World / STL / 例外 / stdin+argv / 複数ファイル / スレッド / エラー診断
```

## ライセンス

C++JS本体は MIT License。Clang/LLVM・libc++・wasi-libc・YoWASP等の第三者コンポーネントは
[THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) を参照してください。
`vendor/vendor.tar.gz` には wasi-sdk 33 の例外対応libc++一式と
wasm32-wasip1-threads用sysroot（必要な部分のみ）、compiler-rt builtinsが含まれます。
