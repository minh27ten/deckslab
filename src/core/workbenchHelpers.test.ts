import test from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateCardEmbeddedChars,
  inferImageMimeFromName,
  isAllowedImageFile,
  isJsonFile,
  isPresetLikeJson,
  mergeSavedRaritiesIntoCard,
  normalizeFileMime,
  normalizeImageDataUrlHeader,
} from './workbenchHelpers';
import { preloadFontPairing } from './browserUtils';
import { createBlankCard } from './sampleCards';
import type { CustomRarityDef } from './types';

test('normalizeFileMime, isAllowedImageFile, inferImageMimeFromName, and isJsonFile classify assets accurately', () => {
  assert.equal(normalizeFileMime({ type: 'image/jpg; charset=utf-8' }), 'image/jpeg');
  assert.equal(normalizeFileMime({ type: 'application/svg+xml' }), 'image/svg+xml');
  assert.equal(isAllowedImageFile({ type: 'image/x-png', name: 'art' }), true);
  assert.equal(isAllowedImageFile({ type: 'application/octet-stream', name: 'crest.webp' }), true);
  assert.equal(isAllowedImageFile({ type: 'text/plain', name: 'notes.txt' }), false);
  assert.equal(inferImageMimeFromName('frame.SVG'), 'image/svg+xml');
  assert.equal(inferImageMimeFromName('unknown.bin'), null);
  assert.equal(isJsonFile({ type: 'application/json', name: 'data' }), true);
  assert.equal(isJsonFile({ type: '', name: 'deck.JSON' }), true);
  assert.equal(isJsonFile({ type: 'text/csv', name: 'deck.csv' }), false);
});

test('normalizeImageDataUrlHeader normalizes aliases and octet-stream headers using filename', () => {
  assert.equal(
    normalizeImageDataUrlHeader('data:image/jpg;base64,AAAA', 'photo.bin'),
    'data:image/jpeg;base64,AAAA'
  );
  assert.equal(
    normalizeImageDataUrlHeader('data:application/octet-stream;base64,AAAA', 'crest.svg'),
    'data:image/svg+xml;base64,AAAA'
  );
  assert.equal(
    normalizeImageDataUrlHeader('data:image/png;base64,AAAA', 'art.png'),
    'data:image/png;base64,AAAA'
  );
});

test('mergeSavedRaritiesIntoCard appends missing IDs case-insensitively without overwriting card rarities', () => {
  const card = createBlankCard('tcg', 'poker');
  const existing: CustomRarityDef = {
    id: 'custom-mythic',
    label: 'MYTHIC',
    badge: '#FF2E93',
    border: '#111111',
    text: '#FFFFFF',
    glow: '#FFE600',
  };
  card.customRarities = [existing];

  const merged = mergeSavedRaritiesIntoCard(card, [
    { ...existing, id: 'CUSTOM-MYTHIC', label: 'Duplicate' },
    { ...existing, id: 'custom-promo', label: 'PROMO' },
  ]);
  assert.equal(merged.customRarities.length, 2);
  assert.equal(merged.customRarities[0].label, 'MYTHIC');
  assert.equal(merged.customRarities[1].id, 'custom-promo');
});

test('estimateCardEmbeddedChars & isPresetLikeJson distinguish card vs preset payloads', () => {
  const card = createBlankCard('tcg', 'poker');
  card.artwork.customDataUrl = '12345';
  card.customFrame.dataUrl = '6789';
  assert.equal(estimateCardEmbeddedChars(card), 9);
  assert.equal(estimateCardEmbeddedChars(card, { art: true }), 4);

  assert.equal(isPresetLikeJson({ basePreset: 'tcg', name: 'Custom' }), true);
  assert.equal(isPresetLikeJson([{ basePreset: 'noir' }]), true);
  assert.equal(isPresetLikeJson(card), false);
  assert.equal(isPresetLikeJson([]), false);
});

test('v1.3.4 L4: normalizeFileMime, normalizeImageDataUrlHeader, and preloadFontPairing guard Object.prototype keys', async () => {
  assert.equal(normalizeFileMime({ type: 'toString' }), 'tostring');
  assert.equal(
    normalizeImageDataUrlHeader('data:toString;base64,AAAA', 'art.bin'),
    'data:toString;base64,AAAA'
  );
  const prevDoc = (globalThis as { document?: unknown }).document;
  try {
    (globalThis as { document?: unknown }).document = {
      fonts: {
        load: async () => [],
      },
    };
    await assert.doesNotReject(() => preloadFontPairing('toString' as never));
  } finally {
    if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
    else (globalThis as { document?: unknown }).document = prevDoc;
  }
});
