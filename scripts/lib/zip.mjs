/**
 * A zip file written with nothing but Node, so that releases can be made on any computer.
 * Names are UTF-8, files are deflated, and dates are fixed so that the same files give the same zip.
 */
import zlib from 'node:zlib';

const DOS_DATE = ((2000 - 1980) << 9) | (1 << 5) | 1; // 2000-01-01
const DOS_TIME = 0;

/** entries: [{ name: 'folder/file.txt', data: Buffer, mode?: 0o644 }] → a Buffer holding the zip. */
export function makeZip(entries) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const packed = zlib.deflateRawSync(data, { level: 9 });
    const crc = zlib.crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // names are UTF-8
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    parts.push(local, name, packed);

    const entryCentral = Buffer.alloc(46);
    entryCentral.writeUInt32LE(0x02014b50, 0);
    entryCentral.writeUInt16LE((3 << 8) | 20, 4); // made on Unix, so the mode below counts
    entryCentral.writeUInt16LE(20, 6);
    entryCentral.writeUInt16LE(0x0800, 8);
    entryCentral.writeUInt16LE(8, 10);
    entryCentral.writeUInt16LE(DOS_TIME, 12);
    entryCentral.writeUInt16LE(DOS_DATE, 14);
    entryCentral.writeUInt32LE(crc, 16);
    entryCentral.writeUInt32LE(packed.length, 20);
    entryCentral.writeUInt32LE(data.length, 24);
    entryCentral.writeUInt16LE(name.length, 28);
    entryCentral.writeUInt32LE(((0o100000 | (entry.mode ?? 0o644)) << 16) >>> 0, 38);
    entryCentral.writeUInt32LE(offset, 42);
    central.push(entryCentral, name);
    offset += local.length + name.length + packed.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

/** Reads a zip made by makeZip (or any plain one) back: [{ name, data, mode }]. Used by the tests. */
export function readZip(zip) {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error('not a zip file');
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  const out = [];
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error('damaged zip directory');
    const method = zip.readUInt16LE(at + 10);
    const crc = zip.readUInt32LE(at + 16);
    const size = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const extra = zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    const mode = zip.readUInt32LE(at + 38) >>> 16;
    const local = zip.readUInt32LE(at + 42);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const body = zip.subarray(start, start + size);
    const data = method === 8 ? zlib.inflateRawSync(body) : body;
    if (zlib.crc32(data) !== crc) throw new Error(`${name}: checksum does not match`);
    out.push({ name, data, mode: mode & 0o777 });
    at += 46 + nameLength + extra;
  }
  return out;
}
