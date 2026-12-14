/** Only still, non-interlaced 8-bit RGB/RGBA PNG is supported by the reporting protocol. */
export const screenshotMaxBytes = 192 * 1024;
export const screenshotMaxSide = 960;
const signature = [137, 80, 78, 71, 13, 10, 26, 10];
const crcTable = Uint32Array.from({length:256}, (_, index) => {
  let crc = index;
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  return crc >>> 0;
});

export function parseScreenshotPng(bytes: Uint8Array, stripMetadata = false) {
  const limit = stripMetadata ? screenshotMaxBytes * 4 : screenshotMaxBytes;
  if (bytes.length < 57 || bytes.length > limit || signature.some((byte,i) => bytes[i] !== byte)) return null;
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const retained = [bytes.subarray(0,8)];
  const compressed: Uint8Array[] = [];
  let position = 8;
  let length = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  let dataClosed = false;
  while (position + 12 <= bytes.length) {
    const size = view.getUint32(position);
    const start = position + 8;
    const end = start + size;
    if (end + 4 > bytes.length) return null;
    const type = String.fromCharCode(...bytes.subarray(position+4,start));
    if (!/^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(type)) return null;
    if (position === 8 && type !== 'IHDR') return null;
    if (type === 'IHDR') {
      if (position !== 8 || size !== 13) return null;
      width = view.getUint32(start);
      height = view.getUint32(start+4);
      channels = bytes[start+9] === 2 ? 3 : bytes[start+9] === 6 ? 4 : 0;
      if (!width || !height || width > screenshotMaxSide || height > screenshotMaxSide || !channels ||
          bytes[start+8] !== 8 || bytes[start+10] || bytes[start+11] || bytes[start+12]) return null;
    } else if (type === 'IDAT') {
      if (dataClosed || compressed.length >= 128 || size === 0) return null;
      compressed.push(bytes.subarray(start,end));
    } else if (type === 'IEND') {
      if (!compressed.length || size || end + 4 !== bytes.length) return null;
    } else {
      if (!stripMetadata || /^[A-Z]/.test(type) || ['acTL','fcTL','fdAT','tRNS'].includes(type)) return null;
      dataClosed ||= compressed.length > 0;
      position = end + 4;
      continue;
    }
    let crc = 0xffffffff;
    for (let i = position + 4; i < end; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]!) & 255]!;
    if (((crc ^ 0xffffffff) >>> 0) !== view.getUint32(end)) return null;
    retained.push(bytes.subarray(position,end+4));
    length += size + 12;
    if (length > screenshotMaxBytes) return null;
    if (type === 'IEND') {
      const normalized = new Uint8Array(length);
      let offset = 0;
      for (const chunk of retained) {
        normalized.set(chunk,offset);
        offset += chunk.length;
      }
      return { normalized, compressed, width, height, channels };
    }
    position = end + 4;
  }
  return null;
}
