const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function hasPngSignature(bytes: Uint8Array): boolean {
  if (bytes.length < 33) return false;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return false;
  }
  return true;
}

function buildPhysChunk(dpi: number): Uint8Array {
  const safeDpi =
    Number.isFinite(dpi) && dpi > 0 && dpi <= 100_000 ? dpi : 300;
  const ppm = Math.max(1, Math.round(safeDpi / 0.0254)); // 300 DPI -> 11811 pixels per meter
  const chunk = new Uint8Array(21); // 4 len + 4 type + 9 data + 4 crc
  const view = new DataView(chunk.buffer);

  view.setUint32(0, 9, false);
  chunk[4] = 0x70; // 'p'
  chunk[5] = 0x48; // 'H'
  chunk[6] = 0x59; // 'Y'
  chunk[7] = 0x73; // 's'
  view.setUint32(8, ppm, false);
  view.setUint32(12, ppm, false);
  chunk[16] = 1; // unit specifier: meter

  const crc = crc32(chunk.subarray(4, 17));
  view.setUint32(17, crc, false);
  return chunk;
}

const MAX_PNG_CHUNK_LEN = 0x7fffffff;

function isValidPngChunkType(b0: number, b1: number, b2: number, b3: number): boolean {
  const isLetter = (b: number) => (b >= 65 && b <= 90) || (b >= 97 && b <= 122);
  return isLetter(b0) && isLetter(b1) && isLetter(b2) && isLetter(b3);
}

function verifyChunkCrc(bytes: Uint8Array, view: DataView, offset: number, dataLen: number): boolean {
  const expectedCrc = view.getUint32(offset + 8 + dataLen, false);
  const actualCrc = crc32(bytes.subarray(offset + 4, offset + 8 + dataLen));
  return expectedCrc === actualCrc;
}

/**
 * Injects (or replaces) a PNG `pHYs` chunk immediately after `IHDR`
 * so print/layout software reads the exact physical DPI (default 300 DPI).
 */
export function injectPngDpi(pngBuffer: ArrayBuffer | Uint8Array, dpi = 300): Uint8Array {
  const src =
    pngBuffer instanceof Uint8Array
      ? pngBuffer
      : new Uint8Array(pngBuffer);
  if (!hasPngSignature(src)) {
    return src;
  }

  const view = new DataView(src.buffer, src.byteOffset, src.byteLength);
  const physChunk = buildPhysChunk(dpi);
  const segments: Uint8Array[] = [src.subarray(0, 8)];

  let offset = 8;
  let physInserted = false;
  let sawIend = false;

  while (offset + 12 <= src.length) {
    const dataLen = view.getUint32(offset, false);
    if (dataLen > MAX_PNG_CHUNK_LEN) {
      return src;
    }
    const totalChunkLen = 12 + dataLen;
    if (offset + totalChunkLen > src.length) {
      // Malformed length: return untouched original bytes
      return src;
    }

    if (
      !isValidPngChunkType(
        src[offset + 4],
        src[offset + 5],
        src[offset + 6],
        src[offset + 7]
      )
    ) {
      return src;
    }

    const type = String.fromCharCode(
      src[offset + 4],
      src[offset + 5],
      src[offset + 6],
      src[offset + 7]
    );

    if (offset === 8 && (type !== 'IHDR' || dataLen !== 13 || !verifyChunkCrc(src, view, offset, dataLen))) {
      return src;
    }
    if (offset > 8 && type === 'IHDR') {
      return src;
    }

    if (type === 'IEND' && (dataLen !== 0 || !verifyChunkCrc(src, view, offset, dataLen))) {
      return src;
    }

    if (type !== 'pHYs') {
      segments.push(src.subarray(offset, offset + totalChunkLen));
    }

    if (type === 'IHDR' && !physInserted) {
      segments.push(physChunk);
      physInserted = true;
    }

    offset += totalChunkLen;
    if (type === 'IEND') {
      sawIend = true;
      break;
    }
  }

  if (!physInserted || !sawIend || offset !== src.length) {
    return src;
  }

  const totalOutLen = segments.reduce((acc, s) => acc + s.length, 0);
  const out = new Uint8Array(totalOutLen);
  let cursor = 0;
  for (const seg of segments) {
    out.set(seg, cursor);
    cursor += seg.length;
  }
  return out;
}

/**
 * Reads the valid `pHYs` chunk from PNG bytes, if present in a complete PNG.
 */
export function readPngDpi(
  pngBytes: Uint8Array
): { xPpm: number; yPpm: number; unit: number } | null {
  if (!hasPngSignature(pngBytes)) return null;
  const view = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
  let offset = 8;
  let sawIdat = false;
  let sawIend = false;
  let foundPhys: { xPpm: number; yPpm: number; unit: number } | null = null;

  while (offset + 12 <= pngBytes.length) {
    const dataLen = view.getUint32(offset, false);
    if (dataLen > MAX_PNG_CHUNK_LEN) return null;
    const totalChunkLen = 12 + dataLen;
    if (offset + totalChunkLen > pngBytes.length) return null;

    if (
      !isValidPngChunkType(
        pngBytes[offset + 4],
        pngBytes[offset + 5],
        pngBytes[offset + 6],
        pngBytes[offset + 7]
      )
    ) {
      return null;
    }

    const type = String.fromCharCode(
      pngBytes[offset + 4],
      pngBytes[offset + 5],
      pngBytes[offset + 6],
      pngBytes[offset + 7]
    );
    if (offset === 8 && (type !== 'IHDR' || dataLen !== 13 || !verifyChunkCrc(pngBytes, view, offset, dataLen))) {
      return null;
    }
    if (offset > 8 && type === 'IHDR') {
      return null;
    }
    if (type === 'IDAT') {
      sawIdat = true;
    }
    if (type === 'pHYs') {
      if (dataLen !== 9 || sawIdat || foundPhys !== null) return null;
      if (!verifyChunkCrc(pngBytes, view, offset, dataLen)) return null;
      const xPpm = view.getUint32(offset + 8, false);
      const yPpm = view.getUint32(offset + 12, false);
      const unit = pngBytes[offset + 16];
      if (xPpm === 0 || yPpm === 0 || xPpm > MAX_PNG_CHUNK_LEN || yPpm > MAX_PNG_CHUNK_LEN || (unit !== 0 && unit !== 1)) {
        return null;
      }
      foundPhys = { xPpm, yPpm, unit };
    }
    offset += totalChunkLen;
    if (type === 'IEND') {
      if (dataLen !== 0 || !verifyChunkCrc(pngBytes, view, offset - totalChunkLen, dataLen)) {
        return null;
      }
      sawIend = true;
      break;
    }
  }

  return sawIend && offset === pngBytes.length ? foundPhys : null;
}
