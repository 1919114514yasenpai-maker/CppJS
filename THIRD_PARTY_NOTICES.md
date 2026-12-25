# Third-party notices

C++JS itself is MIT-licensed (see LICENSE). It relies on, and in
`vendor/vendor.tar.gz` redistributes parts of, the following projects:

- **Clang / LLVM / LLD / libc++ / libc++abi / libunwind / compiler-rt**
  Apache License 2.0 with LLVM Exceptions.
  https://llvm.org/ — exception-enabled libc++ etc. taken from
  [wasi-sdk](https://github.com/WebAssembly/wasi-sdk) 33
  (sysroot: `lib/wasm32-wasip1/eh`, `lib/wasm32-wasip1-threads`,
  `include/wasm32-wasip1-threads`).
- **wasi-libc** — Apache License 2.0 with LLVM Exceptions / Apache 2.0 / MIT
  (per-file). https://github.com/WebAssembly/wasi-libc
- **YoWASP Clang** (`@yowasp/clang`, loaded from CDN at runtime, and its
  `libclang_rt.builtins.a` included in vendor) — ISC License for the YoWASP
  packaging; the LLVM parts remain under the LLVM license above.
  https://github.com/YoWASP/clang

Full license texts are available from the projects above.
