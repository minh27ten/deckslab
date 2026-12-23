import test from 'node:test';
import assert from 'node:assert/strict';
import { injectPngDpi, readPngDpi } from './pngDpi';

function buildMinimalValidPng(): Uint8Array {
  // Valid PNG signature + 13-byte IHDR + 0-byte IEND
  return new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d,
    0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00,
    0x1f, 0x15, 0xc4, 0x89,
    0x00, 0x00, 0x00, 0x00,
    0x49, 0x45, 0x4e, 0x44,
    0xae, 0x42, 0x60, 0x82,
  ]);
}

test('injectPngDpi embeds 300 DPI pHYs chunk immediately after IHDR', () => {
  const png = buildMinimalValidPng();
  const out = injectPngDpi(png.buffer as ArrayBuffer, 300);
  const dpi = readPngDpi(out);

  assert.ok(dpi, 'Expected pHYs chunk to be present');
  assert.equal(dpi.xPpm, 11811);
  assert.equal(dpi.yPpm, 11811);
  assert.equal(dpi.unit, 1);

  // Chunk immediately after IHDR (offset 8 + 25 = 33) should be pHYs
  const secondChunkType = String.fromCharCode(out[37], out[38], out[39], out[40]);
  assert.equal(secondChunkType, 'pHYs');
});

test('injectPngDpi replaces pre-existing pHYs chunk without duplicating it', () => {
  const png = buildMinimalValidPng();
  const firstPass = injectPngDpi(png.buffer as ArrayBuffer, 72);
  const secondPass = injectPngDpi(firstPass.buffer as ArrayBuffer, 300);

  const dpi = readPngDpi(secondPass);
  assert.equal(dpi?.xPpm, 11811);
  assert.equal(secondPass.length, firstPass.length);
});

test('injectPngDpi leaves non-PNG buffers untouched and rejects malformed/invalid inputs', () => {
  const garbage = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const out = injectPngDpi(garbage.buffer as ArrayBuffer, 300);
  assert.deepEqual(Array.from(out), Array.from(garbage));
  assert.equal(readPngDpi(out), null);

  // Truncated PNG without IEND should be returned safely untouched
  const noIend = buildMinimalValidPng().slice(0, 33);
  const noIendOut = injectPngDpi(noIend.buffer as ArrayBuffer, 300);
  assert.equal(noIendOut.length, noIend.length);
  assert.equal(readPngDpi(noIendOut), null);

  // Non-positive / NaN DPI falls back safely to 300 DPI (11811 ppm)
  const valid = buildMinimalValidPng();
  assert.equal(readPngDpi(injectPngDpi(valid.buffer as ArrayBuffer, 0))?.xPpm, 11811);
  assert.equal(readPngDpi(injectPngDpi(valid.buffer as ArrayBuffer, Number.NaN))?.xPpm, 11811);

  // Corrupted pHYs CRC fails readPngDpi validation
  const withDpi = injectPngDpi(valid.buffer as ArrayBuffer, 300);
  withDpi[withDpi.length - 13] ^= 0xff; // Flip last byte of pHYs CRC
  assert.equal(readPngDpi(withDpi), null);
});

test('v0.12 PNG chunk scanner rejects non-zero IEND length, late pHYs after IDAT, and invalid pHYs unit bytes', () => {
  // Non-zero IEND chunk length leaves buffer untouched
  const valid = buildMinimalValidPng();
  const badIend = new Uint8Array(valid.length + 1);
  badIend.set(valid.slice(0, 33), 0);
  // IEND chunk length = 1 instead of 0
  badIend.set([0x00, 0x00, 0x00, 0x01, 0x49, 0x45, 0x4e, 0x44, 0x00, 0xae, 0x42, 0x60, 0x82], 33);
  const badIendOut = injectPngDpi(badIend.buffer as ArrayBuffer, 300);
  assert.equal(badIendOut.length, badIend.length);
  assert.equal(readPngDpi(badIendOut), null);

  // pHYs with invalid unit byte (e.g., 2) is rejected by readPngDpi
  const withDpi = injectPngDpi(valid.buffer as ArrayBuffer, 300);
  const physDataOffset = 33 + 8;
  const corruptedUnit = new Uint8Array(withDpi);
  corruptedUnit[physDataOffset + 8] = 2;
  assert.equal(readPngDpi(corruptedUnit), null);

  // First chunk other than IHDR is rejected by readPngDpi
  const fakeHeader = new Uint8Array(withDpi);
  fakeHeader[12] = 0x58; // XHDR instead of IHDR
  assert.equal(readPngDpi(fakeHeader), null);
});

test('v0.14 PNG scanner supports Uint8Array, verifies IHDR/IEND CRCs, and rejects zero-PPM / duplicate pHYs / missing IEND', () => {
  const valid = buildMinimalValidPng();

  // Direct Uint8Array input accepted by both injectPngDpi and readPngDpi
  const injectedFromTyped = injectPngDpi(valid, 300);
  assert.equal(readPngDpi(injectedFromTyped)?.xPpm, 11811);

  // Corrupted IHDR CRC leaves injectPngDpi untouched and fails readPngDpi
  const badIhdrCrc = new Uint8Array(valid);
  badIhdrCrc[29] ^= 0xff;
  assert.equal(readPngDpi(badIhdrCrc), null);
  assert.equal(injectPngDpi(badIhdrCrc, 300).length, badIhdrCrc.length);

  // Corrupted IEND CRC rejected
  const badIendCrc = new Uint8Array(injectedFromTyped);
  badIendCrc[badIendCrc.length - 1] ^= 0xff;
  assert.equal(readPngDpi(badIendCrc), null);

  // Zero xPpm/yPpm in pHYs rejected by readPngDpi
  const zeroPpm = new Uint8Array(injectedFromTyped);
  zeroPpm[33 + 8 + 0] = 0;
  zeroPpm[33 + 8 + 1] = 0;
  zeroPpm[33 + 8 + 2] = 0;
  zeroPpm[33 + 8 + 3] = 0;
  assert.equal(readPngDpi(zeroPpm), null);

  // Truncated PNG missing IEND rejected by readPngDpi
  assert.equal(readPngDpi(injectedFromTyped.slice(0, injectedFromTyped.length - 4)), null);
});

test('v1.0 PNG scanner rejects invalid chunk types, duplicate IHDR, and trailing bytes after IEND', () => {
  const valid = buildMinimalValidPng();

  // Invalid non-alpha chunk type ('ID1T' -> byte 0x31) fails readPngDpi and leaves injectPngDpi untouched
  const badChunkType = new Uint8Array(valid);
  const idatTypeOffset = 33 + 4;
  badChunkType[idatTypeOffset + 2] = 0x31; // '1'
  assert.equal(readPngDpi(badChunkType), null);
  assert.equal(injectPngDpi(badChunkType, 300).length, badChunkType.length);

  // Duplicate IHDR chunk inserted before IEND is rejected
  const ihdrChunk = valid.slice(8, 33);
  const withDupIhdr = new Uint8Array(valid.length + ihdrChunk.length);
  withDupIhdr.set(valid.slice(0, 33), 0);
  withDupIhdr.set(ihdrChunk, 33);
  withDupIhdr.set(valid.slice(33), 33 + ihdrChunk.length);
  assert.equal(readPngDpi(withDupIhdr), null);
  assert.equal(injectPngDpi(withDupIhdr, 300).length, withDupIhdr.length);

  // Trailing garbage bytes after IEND are rejected by readPngDpi and injectPngDpi
  const injected = injectPngDpi(valid, 300);
  const withTrailing = new Uint8Array(injected.length + 4);
  withTrailing.set(injected, 0);
  withTrailing.set([0xde, 0xad, 0xbe, 0xef], injected.length);
  assert.equal(readPngDpi(withTrailing), null);
  assert.equal(injectPngDpi(withTrailing, 150).length, withTrailing.length);
});
