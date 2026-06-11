/**
 * Multi-file container — a tiny TLV bundle so one transmission can carry
 * several files (and their names). Layout:
 *
 *   uint16  fileCount
 *   repeat:
 *     uint16  nameLen
 *     name    (utf-8)
 *     uint32  dataLen
 *     data
 *
 * A single file with no need for names can skip this entirely (the FLAGS byte
 * decides), but the studio always bundles so the recovered download keeps its
 * original filename.
 */
export interface BundledFile {
  name: string;
  bytes: Uint8Array;
}

export function buildContainer(files: BundledFile[]): Uint8Array {
  const enc = new TextEncoder();
  const names = files.map((f) => enc.encode(f.name));
  let size = 2;
  for (let i = 0; i < files.length; i++) size += 2 + names[i].length + 4 + files[i].bytes.length;
  const out = new Uint8Array(size);
  const dv = new DataView(out.buffer);
  let p = 0;
  dv.setUint16(p, files.length, false);
  p += 2;
  for (let i = 0; i < files.length; i++) {
    dv.setUint16(p, names[i].length, false);
    p += 2;
    out.set(names[i], p);
    p += names[i].length;
    dv.setUint32(p, files[i].bytes.length, false);
    p += 4;
    out.set(files[i].bytes, p);
    p += files[i].bytes.length;
  }
  return out;
}

export function parseContainer(bytes: Uint8Array): BundledFile[] {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dec = new TextDecoder();
  let p = 0;
  const count = dv.getUint16(p, false);
  p += 2;
  const files: BundledFile[] = [];
  for (let i = 0; i < count; i++) {
    const nameLen = dv.getUint16(p, false);
    p += 2;
    const name = dec.decode(bytes.subarray(p, p + nameLen));
    p += nameLen;
    const dataLen = dv.getUint32(p, false);
    p += 4;
    files.push({ name, bytes: bytes.slice(p, p + dataLen) });
    p += dataLen;
  }
  return files;
}
