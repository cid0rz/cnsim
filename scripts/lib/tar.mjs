/**
 * Writes and reads .tar.gz with nothing but Node, for the Linux bundle: a tar keeps the executable
 * bit whatever it is made on. Dates and owners are fixed so that the same files give the same archive.
 */
import zlib from 'node:zlib';

const BLOCK = 512;
const MTIME = 946684800; // 2000-01-01, like the zips

const octal = (value, width) => value.toString(8).padStart(width - 1, '0') + '\0';

function header({ name, data, mode = 0o644 }) {
  if (Buffer.byteLength(name) > 100) throw new Error(`${name}: too long a name for the tar writer`);
  const h = Buffer.alloc(BLOCK);
  h.write(name, 0, 'utf8');
  h.write(octal(mode, 8), 100);
  h.write(octal(0, 8), 108); // owner
  h.write(octal(0, 8), 116); // group
  h.write(octal(data.length, 12), 124);
  h.write(octal(MTIME, 12), 136);
  h.write('        ', 148); // the checksum counts as spaces while it is summed
  h.write('0', 156); // a plain file
  h.write('ustar\x0000', 257);
  h.write(octal(h.reduce((sum, byte) => sum + byte, 0), 7) + ' ', 148);
  return h;
}

/** entries: [{ name: 'folder/file', data: Buffer, mode?: 0o644 }] → a Buffer holding the .tar.gz. */
export function makeTarGz(entries) {
  const parts = [];
  for (const entry of entries) parts.push(header(entry), entry.data, Buffer.alloc((BLOCK - (entry.data.length % BLOCK)) % BLOCK));
  parts.push(Buffer.alloc(BLOCK * 2));
  return zlib.gzipSync(Buffer.concat(parts), { level: 9 });
}

/** The plain files of a .tar.gz: [{ name, data, mode }]. */
export function readTarGz(archive) {
  const tar = zlib.gunzipSync(archive);
  const text = (h, from, length) => h.toString('utf8', from, from + length).split('\0')[0];
  const out = [];
  for (let at = 0; at + BLOCK <= tar.length; ) {
    const h = tar.subarray(at, at + BLOCK);
    if (!h[0]) break;
    const size = parseInt(text(h, 124, 12), 8) || 0;
    const type = text(h, 156, 1);
    const prefix = text(h, 345, 155);
    const name = (prefix ? `${prefix}/` : '') + text(h, 0, 100);
    at += BLOCK;
    if (type === '0' || type === '') out.push({ name, data: tar.subarray(at, at + size), mode: parseInt(text(h, 100, 8), 8) & 0o777 });
    at += Math.ceil(size / BLOCK) * BLOCK;
  }
  return out;
}
