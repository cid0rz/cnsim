/**
 * Reads single files out of big zip files without loading the whole archive: a mod can be hundreds
 * of megabytes of pictures, and only a few of its text files are of interest.
 */
import fs from 'node:fs';
import { inflateRaw } from 'pako';

export interface ZipEntry {
  name: string;
  method: number;
  packed: number;
  size: number;
  /** Where the entry's local header starts. */
  offset: number;
}

/** The entries of a zip, from its central directory. Throws when it is not a zip. */
export function listZip(file: string): ZipEntry[] {
  const fd = fs.openSync(file, 'r');
  try {
    const total = fs.fstatSync(fd).size;
    // the end record is in the last 64 KiB plus its own length
    const tail = Buffer.alloc(Math.min(total, 65557));
    fs.readSync(fd, tail, 0, tail.length, total - tail.length);
    let end = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === 0x06054b50) {
        end = i;
        break;
      }
    }
    if (end < 0) throw new Error('not a zip file');
    const count = tail.readUInt16LE(end + 10);
    const size = tail.readUInt32LE(end + 12);
    const start = tail.readUInt32LE(end + 16);
    if (start === 0xffffffff) throw new Error('zip64 files are not supported');
    const dir = Buffer.alloc(size);
    fs.readSync(fd, dir, 0, size, start);
    const entries: ZipEntry[] = [];
    let at = 0;
    for (let n = 0; n < count; n++) {
      if (dir.readUInt32LE(at) !== 0x02014b50) throw new Error('damaged zip directory');
      const nameLength = dir.readUInt16LE(at + 28);
      const extra = dir.readUInt16LE(at + 30);
      const comment = dir.readUInt16LE(at + 32);
      entries.push({
        name: dir.toString('utf8', at + 46, at + 46 + nameLength),
        method: dir.readUInt16LE(at + 10),
        packed: dir.readUInt32LE(at + 20),
        size: dir.readUInt32LE(at + 24),
        offset: dir.readUInt32LE(at + 42)
      });
      at += 46 + nameLength + extra + comment;
    }
    return entries;
  } finally {
    fs.closeSync(fd);
  }
}

/** The bytes of one entry. */
export function readEntry(file: string, entry: ZipEntry): Buffer {
  const fd = fs.openSync(file, 'r');
  try {
    const head = Buffer.alloc(30);
    fs.readSync(fd, head, 0, 30, entry.offset);
    if (head.readUInt32LE(0) !== 0x04034b50) throw new Error('damaged zip entry');
    const data = Buffer.alloc(entry.packed);
    fs.readSync(fd, data, 0, entry.packed, entry.offset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28));
    if (entry.method === 0) return data;
    if (entry.method === 8) return Buffer.from(inflateRaw(data));
    throw new Error(`“${entry.name}” is packed in a way this cannot read`);
  } finally {
    fs.closeSync(fd);
  }
}
