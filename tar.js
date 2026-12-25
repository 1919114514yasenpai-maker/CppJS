// Tiny ustar reader + gzip decompression, producing a nested Tree
// ({ name: Tree | Uint8Array }) as YoWASP's runClang expects.
export async function fetchVendorTree(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`vendor download failed: ${res.status}`);
  let bytes;
  if (typeof DecompressionStream !== 'undefined' && res.body) {
    const stream = res.body.pipeThrough(new DecompressionStream('gzip'));
    bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  } else {
    throw new Error('DecompressionStream is not available in this browser');
  }
  return untar(bytes);
}

export function untar(bytes) {
  const root = {};
  const dec = new TextDecoder();
  let offset = 0;
  let longName = null;
  while (offset + 512 <= bytes.length) {
    const header = bytes.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break;
    const name = dec.decode(header.subarray(0, 100)).replace(/\0.*$/, '');
    const prefix = dec.decode(header.subarray(345, 500)).replace(/\0.*$/, '');
    let full = (prefix ? prefix + '/' + name : name).replace(/^\.\//, '');
    const size = parseInt(dec.decode(header.subarray(124, 136)).replace(/\0.*$/, '').trim() || '0', 8);
    const type = String.fromCharCode(header[156] || 48);
    offset += 512;
    if (type === 'L') { // GNU longname: data is the next entry's name
      longName = dec.decode(bytes.subarray(offset, offset + size)).replace(/\0.*$/, '');
      offset += Math.ceil(size / 512) * 512;
      continue;
    }
    if (type === 'x' || type === 'g') { // pax extended header
      const text = dec.decode(bytes.subarray(offset, offset + size));
      const m = text.match(/ path=([^\n]+)\n/);
      if (m) longName = m[1];
      offset += Math.ceil(size / 512) * 512;
      continue;
    }
    if (longName) { full = longName.replace(/^\.\//, ''); longName = null; }
    if (full && (type === '0' || type === '\0' || type === '')) {
      const parts = full.split('/').filter(Boolean);
      let node = root;
      for (const part of parts.slice(0, -1)) node = node[part] ??= {};
      node[parts[parts.length - 1]] = bytes.slice(offset, offset + size);
    }
    offset += Math.ceil(size / 512) * 512;
  }
  return root;
}
