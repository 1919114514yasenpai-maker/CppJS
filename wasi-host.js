// Minimal WASI preview1 host for C++JS.
// Supports stdin/stdout/stderr, argv/env, clocks, random, and an in-memory
// virtual filesystem (enough for std::fstream basic use).
export class ExitError extends Error {
  constructor(code) { super(`exit ${code}`); this.code = code; }
}

export function makeWasiHost({ memory, stdin = '', argv = ['main'], onOutput = () => {}, files = new Map() }) {
  const stdinBytes = new TextEncoder().encode(stdin);
  let stdinPos = 0;
  const fds = new Map(); // fd -> {path, pos, append}
  let nextFd = 3;
  const dv = () => new DataView(memory.buffer);
  const u8 = () => new Uint8Array(memory.buffer);
  const dec = new TextDecoder();
  const enc = new TextEncoder();
  const ERRNO_BADF = 8, ERRNO_NOENT = 44, ERRNO_EXIST = 20, ERRNO_ISDIR = 31, ERRNO_NOTDIR = 54, ERRNO_INVAL = 28;

  function writeStr(ptr, s) { u8().set(enc.encode(s), ptr); }
  function readStr(ptr, len) { return dec.decode(u8().subarray(ptr, ptr + len)); }
  function normPath(p) {
    p = p.replace(/^\.\//, '').replace(/^\//, '');
    const parts = [];
    for (const part of p.split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') parts.pop(); else parts.push(part);
    }
    return parts.join('/');
  }

  const host = {
    args_sizes_get(argcPtr, argvBufSizePtr) {
      dv().setUint32(argcPtr, argv.length, true);
      dv().setUint32(argvBufSizePtr, argv.reduce((a, s) => a + enc.encode(s).length + 1, 0), true);
      return 0;
    },
    args_get(argvPtr, argvBufPtr) {
      let buf = argvBufPtr;
      argv.forEach((s, i) => {
        dv().setUint32(argvPtr + i * 4, buf, true);
        writeStr(buf, s); buf += enc.encode(s).length;
        u8()[buf++] = 0;
      });
      return 0;
    },
    environ_sizes_get(countPtr, sizePtr) {
      dv().setUint32(countPtr, 0, true); dv().setUint32(sizePtr, 0, true); return 0;
    },
    environ_get() { return 0; },
    clock_res_get(id, ptr) { dv().setBigUint64(ptr, 1000n, true); return 0; },
    clock_time_get(id, precision, ptr) {
      const ns = id === 0 ? BigInt(Date.now()) * 1000000n : BigInt(Math.round(performance.now() * 1e6));
      dv().setBigUint64(ptr, ns, true); return 0;
    },
    fd_advise: () => 0, fd_allocate: () => 0, fd_datasync: () => 0, fd_sync: () => 0,
    fd_close(fd) { fds.delete(fd); return 0; },
    fd_fdstat_get(fd, ptr) {
      u8().fill(0, ptr, ptr + 24);
      dv().setUint8(ptr, fd <= 2 ? 2 : 3); // character device / regular file
      return 0;
    },
    fd_fdstat_set_flags: () => 0, fd_fdstat_set_rights: () => 0,
    fd_filestat_get(fd, ptr) {
      u8().fill(0, ptr, ptr + 64);
      const f = fds.get(fd);
      const size = f ? (files.get(f.path)?.length ?? 0) : 0;
      dv().setUint8(ptr + 16, fd <= 2 ? 2 : 3);
      dv().setBigUint64(ptr + 32, BigInt(size), true);
      return 0;
    },
    fd_filestat_set_size(fd, size) {
      const f = fds.get(fd); if (!f) return ERRNO_BADF;
      const cur = files.get(f.path) ?? new Uint8Array();
      const next = new Uint8Array(Number(size));
      next.set(cur.subarray(0, Math.min(cur.length, next.length)));
      files.set(f.path, next); return 0;
    },
    fd_filestat_set_times: () => 0,
    fd_pread(fd, iovs, iovsLen, offset, readPtr) {
      const f = fds.get(fd); if (!f) return ERRNO_BADF;
      const data = files.get(f.path) ?? new Uint8Array();
      let pos = Number(offset), total = 0;
      for (let i = 0; i < iovsLen; i++) {
        const ptr = dv().getUint32(iovs + i * 8, true), len = dv().getUint32(iovs + i * 8 + 4, true);
        const chunk = data.subarray(pos, pos + len);
        u8().set(chunk, ptr); pos += chunk.length; total += chunk.length;
        if (chunk.length < len) break;
      }
      dv().setUint32(readPtr, total, true); return 0;
    },
    fd_prestat_get(fd, ptr) {
      if (fd !== 3) return ERRNO_BADF;
      dv().setUint8(ptr, 0); dv().setUint32(ptr + 4, 1, true); return 0; // dir "." len 1
    },
    fd_prestat_dir_name(fd, ptr, len) { if (fd !== 3) return ERRNO_BADF; writeStr(ptr, '.'); return 0; },
    fd_pwrite(fd, iovs, iovsLen, offset, writtenPtr) {
      const f = fds.get(fd); if (!f) return ERRNO_BADF;
      let pos = Number(offset), total = 0;
      for (let i = 0; i < iovsLen; i++) {
        const ptr = dv().getUint32(iovs + i * 8, true), len = dv().getUint32(iovs + i * 8 + 4, true);
        let data = files.get(f.path) ?? new Uint8Array();
        if (pos + len > data.length) { const n = new Uint8Array(pos + len); n.set(data); data = n; }
        data.set(u8().subarray(ptr, ptr + len), pos);
        files.set(f.path, data); pos += len; total += len;
      }
      dv().setUint32(writtenPtr, total, true); return 0;
    },
    fd_read(fd, iovs, iovsLen, readPtr) {
      let total = 0;
      const readChunk = (len) => {
        if (fd === 0) { const c = stdinBytes.subarray(stdinPos, stdinPos + len); stdinPos += c.length; return c; }
        const f = fds.get(fd); if (!f) return null;
        const data = files.get(f.path) ?? new Uint8Array();
        const c = data.subarray(f.pos, f.pos + len); f.pos += c.length; return c;
      };
      for (let i = 0; i < iovsLen; i++) {
        const ptr = dv().getUint32(iovs + i * 8, true), len = dv().getUint32(iovs + i * 8 + 4, true);
        const chunk = readChunk(len);
        if (chunk === null) return ERRNO_BADF;
        u8().set(chunk, ptr); total += chunk.length;
        if (chunk.length < len) break;
      }
      dv().setUint32(readPtr, total, true); return 0;
    },
    fd_readdir(fd, buf, bufLen, cookie, usedPtr) { dv().setUint32(usedPtr, 0, true); return 0; },
    fd_renumber: () => 0,
    fd_seek(fd, offset, whence, newPosPtr) {
      const f = fds.get(fd);
      if (!f) { dv().setBigUint64(newPosPtr, 0n, true); return 0; }
      const size = files.get(f.path)?.length ?? 0;
      const off = Number(offset);
      f.pos = whence === 0 ? off : whence === 1 ? f.pos + off : size + off;
      if (f.pos < 0) f.pos = 0;
      dv().setBigUint64(newPosPtr, BigInt(f.pos), true); return 0;
    },
    fd_tell(fd, ptr) { dv().setBigUint64(ptr, BigInt(fds.get(fd)?.pos ?? 0), true); return 0; },
    fd_write(fd, iovs, iovsLen, writtenPtr) {
      let total = 0;
      for (let i = 0; i < iovsLen; i++) {
        const ptr = dv().getUint32(iovs + i * 8, true), len = dv().getUint32(iovs + i * 8 + 4, true);
        const bytes = u8().slice(ptr, ptr + len);
        if (fd === 1 || fd === 2) onOutput(dec.decode(bytes), fd === 2);
        else {
          const f = fds.get(fd); if (!f) return ERRNO_BADF;
          if (f.append) f.pos = files.get(f.path)?.length ?? 0;
          let data = files.get(f.path) ?? new Uint8Array();
          if (f.pos + len > data.length) { const n = new Uint8Array(f.pos + len); n.set(data); data = n; }
          data.set(bytes, f.pos); files.set(f.path, data); f.pos += len;
        }
        total += len;
      }
      dv().setUint32(writtenPtr, total, true); return 0;
    },
    path_create_directory(fd, ptr, len) { files.set(normPath(readStr(ptr, len)) + '/', new Uint8Array()); return 0; },
    path_filestat_get(fd, flags, ptr, len, buf) {
      const p = normPath(readStr(ptr, len));
      u8().fill(0, buf, buf + 64);
      if (p === '' || p === '.') { dv().setUint8(buf + 16, 3); return 0; }
      const data = files.get(p);
      if (!data && !files.has(p + '/')) return ERRNO_NOENT;
      dv().setUint8(buf + 16, data ? 3 : 3);
      dv().setBigUint64(buf + 32, BigInt(data?.length ?? 0), true);
      return 0;
    },
    path_filestat_set_times: () => 0,
    path_link: () => ERRNO_INVAL,
    path_open(dirFd, dirFlags, ptr, len, oflags, rightsBase, rightsInheriting, fdFlags, openedPtr) {
      const p = normPath(readStr(ptr, len));
      const creat = (oflags & 1) !== 0, directory = (oflags & 2) !== 0, excl = (oflags & 4) !== 0, trunc = (oflags & 8) !== 0;
      const append = (fdFlags & 1) !== 0;
      if (directory) {
        const fd = nextFd++; fds.set(fd, { path: p, pos: 0, append: false });
        dv().setUint32(openedPtr, fd, true); return 0;
      }
      const exists = files.has(p);
      if (!exists && !creat) return ERRNO_NOENT;
      if (exists && creat && excl) return ERRNO_EXIST;
      if (!exists || trunc) files.set(p, new Uint8Array());
      const fd = nextFd++;
      fds.set(fd, { path: p, pos: append ? files.get(p).length : 0, append });
      dv().setUint32(openedPtr, fd, true); return 0;
    },
    path_readlink: () => ERRNO_INVAL,
    path_remove_directory(fd, ptr, len) { files.delete(normPath(readStr(ptr, len)) + '/'); return 0; },
    path_rename(fd, ptr, len, newFd, newPtr, newLen) {
      const from = normPath(readStr(ptr, len)), to = normPath(readStr(newPtr, newLen));
      if (!files.has(from)) return ERRNO_NOENT;
      files.set(to, files.get(from)); files.delete(from); return 0;
    },
    path_symlink: () => ERRNO_INVAL,
    path_unlink_file(fd, ptr, len) {
      const p = normPath(readStr(ptr, len));
      if (!files.has(p)) return ERRNO_NOENT;
      files.delete(p); return 0;
    },
    poll_oneoff(inPtr, outPtr, nsubscriptions, neventsPtr) {
      // No async IO: report all subscriptions as ready (clock subscriptions
      // are used for sleep; busy-wait briefly to avoid a hot loop).
      const start = performance.now();
      while (performance.now() - start < 1) { /* spin 1ms */ }
      for (let i = 0; i < nsubscriptions; i++) {
        const sub = inPtr + i * 48, ev = outPtr + i * 32;
        u8().fill(0, ev, ev + 32);
        dv().setBigUint64(ev, dv().getBigUint64(sub, true), true);
        dv().setUint8(ev + 8, dv().getUint8(sub + 8));
      }
      dv().setUint32(neventsPtr, nsubscriptions, true); return 0;
    },
    proc_exit(code) { throw new ExitError(code); },
    proc_raise: () => ERRNO_INVAL,
    sched_yield: () => 0,
    random_get(ptr, len) { crypto.getRandomValues(u8().subarray(ptr, ptr + len)); return 0; },
    sock_accept: () => ERRNO_INVAL, sock_recv: () => ERRNO_INVAL,
    sock_send: () => ERRNO_INVAL, sock_shutdown: () => ERRNO_INVAL,
  };
  // Preopen dir fd 3 is implicit in fd_prestat_*; user files start after it.
  nextFd = 4;
  return host;
}
