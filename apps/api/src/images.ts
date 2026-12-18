import { HttpError } from './http.js';

const invalid = () => new HttpError(415, 'INVALID_IMAGE', 'PNG·JPEG·WebP 이미지의 실제 형식과 크기를 확인해 주세요.');
const dimensions = (width: number, height: number) => {
  if (!width || !height || width > 8192 || height > 8192 || width * height > 16_777_216) throw invalid();
};

export function normalizeImage(bytes: Buffer, contentType: string) {
  if (!bytes.length || bytes.length > 10 * 1024 * 1024) throw new HttpError(413, 'TOO_LARGE', '이미지 한도는 10 MiB입니다.');
  if (contentType === 'image/png') {
    if (bytes.length < 45 || !bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw invalid();
    const chunks = [bytes.subarray(0, 8)];
    let offset = 8, image = false, end = false;
    while (offset < bytes.length) {
      if (offset + 12 > bytes.length) throw invalid();
      const size = bytes.readUInt32BE(offset), next = offset + size + 12;
      if (next > bytes.length) throw invalid();
      const name = bytes.toString('ascii', offset + 4, offset + 8);
      if (offset === 8) { if (name !== 'IHDR' || size !== 13) throw invalid(); dimensions(bytes.readUInt32BE(offset + 8), bytes.readUInt32BE(offset + 12)); }
      else if (name === 'IHDR') throw invalid();
      if (['acTL', 'fcTL', 'fdAT'].includes(name)) throw invalid();
      if (name === 'IDAT') image = true;
      if (name === 'IEND') { if (size || next !== bytes.length) throw invalid(); end = true; }
      if (['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND'].includes(name)) chunks.push(bytes.subarray(offset, next));
      else if (/^[A-Z]/.test(name)) throw invalid();
      offset = next;
    }
    if (!image || !end) throw invalid();
    return Buffer.concat(chunks);
  }
  if (contentType === 'image/jpeg') {
    if (bytes.length < 6 || bytes.readUInt16BE(0) !== 0xffd8) throw invalid();
    const chunks = [bytes.subarray(0, 2)];
    let offset = 2, frame = false, scan = false, end = false;
    while (offset < bytes.length) {
      const start = offset;
      if (bytes[offset++] !== 0xff) throw invalid();
      while (bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++];
      if (marker === 0xd9) { if (offset !== bytes.length) throw invalid(); chunks.push(bytes.subarray(start, offset)); end = true; break; }
      if (offset + 2 > bytes.length) throw invalid();
      const size = bytes.readUInt16BE(offset), next = offset + size;
      if (size < 2 || next > bytes.length) throw invalid();
      if ([0xc0, 0xc1, 0xc2].includes(marker)) { if (size < 8) throw invalid(); dimensions(bytes.readUInt16BE(offset + 5), bytes.readUInt16BE(offset + 3)); frame = true; }
      if (!(marker >= 0xe0 && marker <= 0xef) && marker !== 0xfe) chunks.push(bytes.subarray(start, next));
      offset = next;
      if (marker === 0xda) {
        scan = true;
        const dataStart = offset;
        while (offset < bytes.length) {
          if (bytes[offset] !== 0xff) { offset++; continue; }
          const nextByte = bytes[offset + 1];
          if (nextByte === 0 || (nextByte >= 0xd0 && nextByte <= 0xd7)) { offset += 2; continue; }
          break;
        }
        chunks.push(bytes.subarray(dataStart, offset));
      }
    }
    if (!frame || !scan || !end) throw invalid();
    return Buffer.concat(chunks);
  }
  if (contentType === 'image/webp') {
    if (bytes.length < 20 || bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP' || bytes.readUInt32LE(4) + 8 !== bytes.length) throw invalid();
    const chunks: Buffer[] = [];
    let offset = 12, image = false;
    while (offset < bytes.length) {
      if (offset + 8 > bytes.length) throw invalid();
      const name = bytes.toString('ascii', offset, offset + 4), size = bytes.readUInt32LE(offset + 4), next = offset + 8 + size + (size % 2);
      if (next > bytes.length) throw invalid();
      const chunk = Buffer.from(bytes.subarray(offset, next)), data = chunk.subarray(8);
      if (name === 'VP8X') { if (size !== 10 || (data[0] & 2)) throw invalid(); dimensions(data.readUIntLE(4, 3) + 1, data.readUIntLE(7, 3) + 1); data[0] &= ~0x2c; }
      if (name === 'VP8 ') { if (size < 10 || data[0] & 1 || data.toString('hex', 3, 6) !== '9d012a' || image) throw invalid(); dimensions(data.readUInt16LE(6) & 0x3fff, data.readUInt16LE(8) & 0x3fff); image = true; }
      if (name === 'VP8L') { if (size < 5 || data[0] !== 0x2f || image) throw invalid(); const bits = data.readUInt32LE(1); dimensions((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1); image = true; }
      if (['ANIM', 'ANMF'].includes(name)) throw invalid();
      if (['VP8X', 'VP8 ', 'VP8L', 'ALPH'].includes(name)) chunks.push(chunk);
      else if (!['EXIF', 'XMP ', 'ICCP'].includes(name)) throw invalid();
      offset = next;
    }
    if (!image) throw invalid();
    const body = Buffer.concat(chunks), header = Buffer.alloc(12);
    header.write('RIFF'); header.writeUInt32LE(body.length + 4, 4); header.write('WEBP', 8);
    return Buffer.concat([header, body]);
  }
  throw invalid();
}
