import { inflateRawSync } from 'node:zlib';

/** For tests: reads back the files of a zip written by zip(). */
export function unzip(file: Buffer): Map<string, string> {
  const files = new Map<string, string>();
  let at = 0;
  while (file.readUInt32LE(at) === 0x04034b50) {
    const size = file.readUInt32LE(at + 18);
    const nameLength = file.readUInt16LE(at + 26);
    const name = file.toString('utf8', at + 30, at + 30 + nameLength);
    const start = at + 30 + nameLength;
    files.set(
      name,
      inflateRawSync(file.subarray(start, start + size)).toString('utf8'),
    );
    at = start + size;
  }
  return files;
}
