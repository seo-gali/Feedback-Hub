import { crc32 } from 'node:zlib';
import { HttpError } from './http.js';

export interface ZipEntry { path: string; bytes: Buffer }
const maximum = 40 * 1024 * 1024;

export function createZip(entries: ZipEntry[], date = new Date()) {
  if (entries.length > 65535) throw new HttpError(413, 'ZIP_TOO_LARGE', 'ZIP 항목 수가 한도를 초과했습니다.');
  const paths = new Set<string>(), local: Buffer[] = [], central: Buffer[] = [];
  const year = Math.max(1980, Math.min(2107, date.getUTCFullYear()));
  const dosDate = ((year - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate();
  const dosTime = (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | Math.floor(date.getUTCSeconds() / 2);
  let offset = 0, directorySize = 0;
  for (const entry of entries) {
    if (!entry.path || entry.path.startsWith('/') || /^[a-z]:/i.test(entry.path) || /[\\\x00-\x1f]/.test(entry.path) || entry.path.split('/').some((part) => !part || part === '.' || part === '..') || paths.has(entry.path)) throw new HttpError(400, 'INVALID_ZIP_PATH', 'ZIP 경로를 확인해 주세요.');
    paths.add(entry.path);
    const name = Buffer.from(entry.path), size = entry.bytes.length;
    if (name.length > 65535 || offset + size + directorySize + 98 + name.length * 2 > maximum) throw new HttpError(413, 'ZIP_TOO_LARGE', 'ZIP 한도는 40 MiB입니다.');
    const crc = crc32(entry.bytes), header = Buffer.alloc(30), record = Buffer.alloc(46);
    header.writeUInt32LE(0x04034b50); header.writeUInt16LE(20, 4); header.writeUInt16LE(0x800, 6);
    header.writeUInt16LE(dosTime, 10); header.writeUInt16LE(dosDate, 12); header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(size, 18); header.writeUInt32LE(size, 22); header.writeUInt16LE(name.length, 26);
    record.writeUInt32LE(0x02014b50); record.writeUInt16LE(20, 4); record.writeUInt16LE(20, 6); record.writeUInt16LE(0x800, 8);
    record.writeUInt16LE(dosTime, 12); record.writeUInt16LE(dosDate, 14); record.writeUInt32LE(crc, 16);
    record.writeUInt32LE(size, 20); record.writeUInt32LE(size, 24); record.writeUInt16LE(name.length, 28); record.writeUInt32LE(offset, 42);
    local.push(header, name, entry.bytes); central.push(record, name);
    offset += header.length + name.length + size; directorySize += record.length + name.length;
  }
  const end = Buffer.alloc(22);
  if (offset + directorySize + end.length > maximum) throw new HttpError(413, 'ZIP_TOO_LARGE', 'ZIP 한도는 40 MiB입니다.');
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directorySize, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, ...central, end]);
}
