import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_CUSTOM_ICONS } from './presets';
import { cloneCardState, SAMPLE_CARDS } from './sampleCards';
import { estimateCardEmbeddedChars } from './workbenchHelpers';
import {
  areCardStatesEqual,
  areCardStylesEqual,
  areLayoutsEqual,
  describeActionLabel,
  LARGE_IMAGE_CHAR_THRESHOLD,
  pruneHistoryImageMemory,
  workbenchReducer,
  type WorkbenchState,
} from './workbenchReducer';

function makeInitialState(): WorkbenchState {
  return {
    card: cloneCardState(SAMPLE_CARDS[0].card),
    activeSampleId: SAMPLE_CARDS[0].id,
    past: [],
    future: [],
    lastCommitAt: 0,
    lastCoalesceKey: null,
    hasModified: false,
    restoredWithoutLargeArt: false,
    restoredPrunedArt: false,
    lastUndoRedoLabel: null,
    lastUndoRedoTick: 0,
  };
}

test('workbenchReducer coalesces rapid edits, tracks undo/redo labels, and handles sample/reset', () => {
  let state = makeInitialState();

  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, content: { ...prev.content, title: 'A' } }),
    coalesceKey: 'content:title',
    now: 1000,
  });
  assert.equal(state.past.length, 1);
  assert.equal(state.activeSampleId, null);

  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, content: { ...prev.content, title: 'AB' } }),
    coalesceKey: 'content:title',
    now: 1200,
  });
  assert.equal(state.past.length, 1, 'rapid edits within 500ms should coalesce');

  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, content: { ...prev.content, title: 'ABC' } }),
    coalesceKey: 'content:title',
    now: 2000,
  });
  assert.equal(state.past.length, 2);

  state = workbenchReducer(state, { type: 'UNDO' });
  assert.equal(state.card.content.title, 'AB');
  assert.equal(state.lastUndoRedoLabel, 'Undid: Title');
  assert.equal(state.lastUndoRedoTick, 1);

  state = workbenchReducer(state, { type: 'REDO' });
  assert.equal(state.card.content.title, 'ABC');
  assert.equal(state.lastUndoRedoLabel, 'Redid: Title');
  assert.equal(state.lastUndoRedoTick, 2);

  state = workbenchReducer(state, {
    type: 'LOAD_SAMPLE',
    card: cloneCardState(SAMPLE_CARDS[1].card),
    sampleId: SAMPLE_CARDS[1].id,
    label: 'Sample: IRONCLAD GOLEM',
  });
  assert.equal(state.activeSampleId, SAMPLE_CARDS[1].id);
  assert.equal(state.lastUndoRedoLabel, null);

  state = workbenchReducer(state, { type: 'RESET_WORKSPACE' });
  assert.equal(state.activeSampleId, SAMPLE_CARDS[0].id);
  assert.equal(state.hasModified, false);
});

test('pruneHistoryImageMemory keeps 1 history image when large payloads exist and 2 otherwise', () => {
  const makeEntry = (url: string) => {
    const card = cloneCardState(SAMPLE_CARDS[0].card);
    card.artwork.mode = 'custom';
    card.artwork.customDataUrl = url;
    return { card };
  };

  const smallEntries = [
    makeEntry('data:image/png;base64,AAA'),
    makeEntry('data:image/png;base64,BBB'),
    makeEntry('data:image/png;base64,CCC'),
  ];
  const prunedSmall = pruneHistoryImageMemory(smallEntries, 'data:image/png;base64,ACTIVE');
  assert.equal(prunedSmall[0].artPruned, true);
  assert.equal(prunedSmall[1].artPruned, undefined);
  assert.equal(prunedSmall[2].artPruned, undefined);

  const bigUrl = `data:image/png;base64,${'A'.repeat(LARGE_IMAGE_CHAR_THRESHOLD + 100)}`;
  const bigEntries = [
    makeEntry('data:image/png;base64,OLDER'),
    makeEntry(bigUrl),
  ];
  const prunedBig = pruneHistoryImageMemory(bigEntries, 'data:image/png;base64,ACTIVE');
  assert.equal(prunedBig[0].artPruned, true);
  assert.equal(prunedBig[1].artPruned, undefined);

  // Overlays and customFrame binaries on older entries are reclaimed once heavy budget (>24MB) is exceeded
  const mediaEntries = [0, 1, 2, 3].map((idx) => {
    const c = cloneCardState(SAMPLE_CARDS[0].card);
    c.customFrame = {
      enabled: true,
      dataUrl: `data:image/png;base64,${String(idx).repeat(9_000_000)}`,
      fileName: `frame-${idx}.png`,
      fit: 'stretch',
      opacity: 100,
      hidePresetFrame: false,
      scaleToBleed: false,
      widthPct: 100,
      heightPct: 100,
    };
    return { card: c };
  });
  const prunedMedia = pruneHistoryImageMemory(mediaEntries, 'data:image/png;base64,ACTIVE');
  assert.equal(prunedMedia[0].card.customFrame.dataUrl, null);
  assert.equal(prunedMedia[0].card.customFrame.enabled, false);
  assert.ok(prunedMedia[3].card.customFrame.dataUrl !== null);
});

test('HYDRATE_ASSETS restores assets non-destructively without pushing onto undo stack', () => {
  const initial = makeInitialState();
  const next = workbenchReducer(initial, {
    type: 'HYDRATE_ASSETS',
    updater: (prev) => ({
      ...prev,
      artwork: {
        ...prev.artwork,
        mode: 'custom',
        customDataUrl: 'data:image/png;base64,IDB_ART',
      },
    }),
  });
  assert.equal(next.past.length, 0);
  assert.equal(next.hasModified, false);
  assert.equal(next.card.artwork.customDataUrl, 'data:image/png;base64,IDB_ART');
});

test('pruneHistoryImageMemory bounds customIcons and CANCEL_INLINE_EDIT avoids no-op/cancelled undo pollution', () => {
  const iconEntries = [0, 1, 2, 3].map((idx) => {
    const c = cloneCardState(SAMPLE_CARDS[0].card);
    c.customIcons = [
      {
        key: `IC${idx}`,
        label: `IC${idx}`,
        dataUrl: `data:image/png;base64,${String(idx).repeat(9_000_000)}`,
      },
    ];
    return { card: c };
  });
  const pruned = pruneHistoryImageMemory(iconEntries, 'data:image/png;base64,ACTIVE');
  assert.equal(pruned[0].card.customIcons.length, 0);
  assert.equal(pruned[0].artPruned, true);
  assert.equal(pruned[3].card.customIcons.length, 1);

  let state = makeInitialState();
  const originalTitle = state.card.content.title;
  // Zero-edit Escape leaves state & future untouched
  state = workbenchReducer(state, {
    type: 'CANCEL_INLINE_EDIT',
    coalesceKey: 'inline:title',
    snapshot: { title: originalTitle },
  });
  assert.equal(state.past.length, 0);
  assert.equal(state.hasModified, false);

  // Typing then pressing Escape pops the inline edit cleanly without leaving a cancelled draft in past
  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, content: { ...prev.content, title: 'TEMP' } }),
    coalesceKey: 'inline:title',
    now: 1000,
  });
  assert.equal(state.past.length, 1);
  state = workbenchReducer(state, {
    type: 'CANCEL_INLINE_EDIT',
    coalesceKey: 'inline:title',
    snapshot: { title: originalTitle },
  });
  assert.equal(state.card.content.title, originalTitle);
  assert.equal(state.past.length, 0);
});

test('v0.12 reducer COMMIT_INLINE_EDIT, guarded CANCEL_INLINE_EDIT, HYDRATE_ASSETS across history, and RESET_WORKSPACE customIcons retention', () => {
  let state = makeInitialState();
  const originalTitle = state.card.content.title;

  // COMMIT_INLINE_EDIT clears lastCoalesceKey so next update pushes a separate undo entry
  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, content: { ...prev.content, title: 'INLINE EDITED' } }),
    coalesceKey: 'inline:title',
    now: 1000,
  });
  state = workbenchReducer(state, { type: 'COMMIT_INLINE_EDIT' });
  assert.equal(state.lastCoalesceKey, null);

  // Stale CANCEL_INLINE_EDIT after commit must NOT destroy committed edits
  state = workbenchReducer(state, {
    type: 'CANCEL_INLINE_EDIT',
    coalesceKey: 'inline:title',
    snapshot: { title: originalTitle },
  });
  assert.equal(state.card.content.title, 'INLINE EDITED');
  assert.equal(state.past.length, 1);

  // Subsequent edit within 500ms does NOT coalesce into already-committed inline edit
  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, content: { ...prev.content, title: 'NEXT STEP' } }),
    coalesceKey: 'inline:title',
    now: 1100,
  });
  assert.equal(state.past.length, 2);

  // HYDRATE_ASSETS populates active card, past, and future when stripped tokens are present
  const withStripped = makeInitialState();
  withStripped.card.artwork.mode = 'custom';
  withStripped.card.artwork.customDataUrl = '__DECKSLAB_STORED_ART__';
  withStripped.past = [{ card: cloneCardState(withStripped.card), label: 'Edit 1' }];
  withStripped.future = [{ card: cloneCardState(withStripped.card), label: 'Redo 1' }];

  const hydrated = workbenchReducer(withStripped, {
    type: 'HYDRATE_ASSETS',
    updater: (prev) => ({
      ...prev,
      artwork: {
        ...prev.artwork,
        mode: 'custom',
        customDataUrl: 'data:image/png;base64,HYDRATED_ART',
        customFileName: 'art.png',
      },
    }),
  });
  assert.equal(hydrated.card.artwork.customDataUrl, 'data:image/png;base64,HYDRATED_ART');
  assert.equal(hydrated.past[0].card.artwork.customDataUrl, 'data:image/png;base64,HYDRATED_ART');
  assert.equal(hydrated.future[0].card.artwork.customDataUrl, 'data:image/png;base64,HYDRATED_ART');

  // RESET_WORKSPACE preserves user customIcons library
  hydrated.card.customIcons = [
    { key: 'WIND', label: 'WIND', dataUrl: 'data:image/png;base64,W1' },
  ];
  const reset = workbenchReducer(hydrated, { type: 'RESET_WORKSPACE' });
  assert.deepEqual(
    reset.card.customIcons.map((ic) => ic.key),
    ['WIND']
  );
  assert.equal(reset.past.length, 2);
});

test('v0.13 reducer CANCEL_CUSTOM_SIZE reverts snapshot without polluting Undo history', () => {
  let state = makeInitialState();
  const snap = {
    format: state.card.format,
    customSize: { ...state.card.customSize },
  };
  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({
      ...prev,
      format: 'custom',
      customSize: { widthMm: 50, heightMm: 70, lockAspect: false },
    }),
    coalesceKey: 'card:customSize',
    now: 2000,
  });
  assert.equal(state.past.length, 1);

  state = workbenchReducer(state, {
    type: 'CANCEL_CUSTOM_SIZE',
    snapshot: snap,
  });
  assert.equal(state.card.format, snap.format);
  assert.deepEqual(state.card.customSize, snap.customSize);
  assert.equal(state.past.length, 0);
  assert.equal(state.lastCoalesceKey, null);
});

test('v0.14 reducer tracks activeSlotId across LOAD_SAMPLE/UNDO/REDO and preserves redo stack across cancelled inline edits', () => {
  let state = makeInitialState();

  // Push an edit then undo so future stack is populated
  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, content: { ...prev.content, title: 'Step 1' } }),
    coalesceKey: null,
    now: 1000,
  });
  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, content: { ...prev.content, title: 'Step 2' } }),
    coalesceKey: null,
    now: 2000,
  });
  state = workbenchReducer(state, { type: 'UNDO' });
  assert.equal(state.future.length, 1);

  // Cancelled inline custom size typing restores preEditFuture redo stack
  const snap = {
    format: state.card.format,
    customSize: { ...state.card.customSize },
  };
  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({
      ...prev,
      format: 'custom',
      customSize: { widthMm: 50, heightMm: 70, lockAspect: false },
    }),
    coalesceKey: 'inline:customSize',
    now: 3000,
  });
  state = workbenchReducer(state, {
    type: 'CANCEL_CUSTOM_SIZE',
    snapshot: snap,
  });
  assert.equal(state.future.length, 1);
  assert.equal(state.card.content.title, 'Step 1');

  // SET_ACTIVE_SLOT and LOAD_SAMPLE slotId round-trip cleanly through UNDO/REDO
  state = workbenchReducer(state, { type: 'SET_ACTIVE_SLOT', slotId: 'slot-alpha' });
  assert.equal(state.activeSlotId, 'slot-alpha');

  const slotCard = cloneCardState(SAMPLE_CARDS[1].card);
  slotCard.content.title = 'Loaded Slot Card';
  state = workbenchReducer(state, {
    type: 'LOAD_SAMPLE',
    card: slotCard,
    sampleId: null,
    slotId: 'slot-beta',
    label: 'Session: Beta',
  });
  assert.equal(state.activeSlotId, 'slot-beta');

  state = workbenchReducer(state, { type: 'UNDO' });
  assert.equal(state.activeSlotId, 'slot-alpha');

  state = workbenchReducer(state, { type: 'REDO' });
  assert.equal(state.activeSlotId, 'slot-beta');
});

test('v0.15 reducer coalesces frame/overlay/foil sliders and cancels axis-specific customSize inline edits', () => {
  let state = makeInitialState();

  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({
      ...prev,
      content: { ...prev.content, title: 'Base' },
    }),
    coalesceKey: null,
    now: 100,
  });
  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({
      ...prev,
      content: { ...prev.content, title: 'FutureTitle' },
    }),
    coalesceKey: null,
    now: 200,
  });
  state = workbenchReducer(state, { type: 'UNDO' });
  assert.equal(state.future.length, 1);

  const snap = {
    format: state.card.format,
    customSize: { ...state.card.customSize },
  };
  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({
      ...prev,
      format: 'custom',
      customSize: { widthMm: 75, heightMm: 95, lockAspect: false },
    }),
    coalesceKey: 'inline:customSize:w',
    now: 300,
  });
  state = workbenchReducer(state, {
    type: 'CANCEL_CUSTOM_SIZE',
    snapshot: snap,
  });
  assert.equal(state.future.length, 1);
  assert.equal(state.card.format, snap.format);

  // Per-layer foil & frame scale continuous coalesce keys compress into 1 Undo step
  const pastBefore = state.past.length;
  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({
      ...prev,
      customFrame: { ...prev.customFrame, widthPct: 110 },
    }),
    coalesceKey: 'frame:scaleX',
    now: 1000,
  });
  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({
      ...prev,
      customFrame: { ...prev.customFrame, widthPct: 120 },
    }),
    coalesceKey: 'frame:scaleX',
    now: 1500,
  });
  assert.equal(state.past.length, pastBefore + 1);
  assert.equal(state.card.customFrame.widthPct, 120);

  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, customFrame: { ...prev.customFrame, opacity: 50 } }),
    coalesceKey: 'style:foil:holo:opacity',
    now: 2000,
  });
  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, customFrame: { ...prev.customFrame, opacity: 70 } }),
    coalesceKey: 'style:foil:holo:opacity',
    now: 2600,
  });
  assert.equal(state.past.length, pastBefore + 2);
});

test('v0.16 reducer supports CANCEL_COALESCED_EDIT, zero-diff future preservation, iconsPruned preservation, and negative clock guard', () => {
  let state = makeInitialState();
  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, content: { ...prev.content, title: 'Step1' } }),
    coalesceKey: null,
    now: 500,
  });
  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, content: { ...prev.content, title: 'Step2' } }),
    coalesceKey: null,
    now: 600,
  });
  state = workbenchReducer(state, { type: 'UNDO' });
  assert.equal(state.future.length, 1);

  // Zero-diff CANCEL_INLINE_EDIT after typing->reverting keeps future intact and pops duplicate
  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, content: { ...prev.content, title: 'Step1Temp' } }),
    coalesceKey: 'inline:title',
    now: 700,
  });
  state = workbenchReducer(state, {
    type: 'CANCEL_INLINE_EDIT',
    coalesceKey: 'inline:title',
    snapshot: { title: 'Step1' },
  });
  assert.equal(state.card.content.title, 'Step1');
  assert.equal(state.future.length, 1);
  assert.equal(state.past.length, 1);

  // CANCEL_COALESCED_EDIT reverts scale edit cleanly
  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, artwork: { ...prev.artwork, zoom: 180 } }),
    coalesceKey: 'inline:art:scale',
    now: 900,
  });
  assert.equal(state.card.artwork.zoom, 180);
  state = workbenchReducer(state, {
    type: 'CANCEL_COALESCED_EDIT',
    coalesceKey: 'inline:art:scale',
  });
  assert.equal(state.card.artwork.zoom, 100);
  assert.equal(state.past.length, 1);

  // Negative elapsed timestamp does not coalesce separate edits
  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, content: { ...prev.content, subtitle: 'A' } }),
    coalesceKey: 'content:subtitle',
    now: 1000,
  });
  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, content: { ...prev.content, subtitle: 'B' } }),
    coalesceKey: 'content:subtitle',
    now: 900,
  });
  assert.equal(state.past.length, 3);

  // iconsPruned preserves live customIcons on UNDO instead of wiping them
  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({
      ...prev,
      customIcons: [{ key: 'GEM', label: 'GEM', dataUrl: 'data:image/png;base64,LIVE' }],
    }),
    coalesceKey: null,
    now: 1100,
  });
  state = {
    ...state,
    past: state.past.map((entry, idx) =>
      idx === state.past.length - 1
        ? { ...entry, card: { ...entry.card, customIcons: [] }, iconsPruned: true }
        : entry
    ),
  };
  state = workbenchReducer(state, { type: 'UNDO' });
  assert.equal(state.card.customIcons.length, 1);
  assert.equal(state.card.customIcons[0].key, 'GEM');
});

test('v0.17 reducer prunes reverted procedural artwork, restores preEditMeta on CANCEL_INLINE_EDIT, and supports CANCEL_COALESCED_EDIT fallbackUpdater', () => {
  // Large reverted customDataUrl while mode === 'procedural' must still be pruned to protect Undo memory
  const bigUrl1 = 'data:image/png;base64,' + 'A'.repeat(LARGE_IMAGE_CHAR_THRESHOLD + 512);
  const bigUrl2 = 'data:image/png;base64,' + 'B'.repeat(LARGE_IMAGE_CHAR_THRESHOLD + 512);
  const cleanCard = cloneCardState(SAMPLE_CARDS[0].card);
  const revertedBig1 = cloneCardState(SAMPLE_CARDS[0].card);
  revertedBig1.artwork.mode = 'procedural';
  revertedBig1.artwork.customDataUrl = bigUrl1;
  revertedBig1.artwork.customFileName = 'reverted-older.png';
  const revertedBig2 = cloneCardState(SAMPLE_CARDS[0].card);
  revertedBig2.artwork.mode = 'procedural';
  revertedBig2.artwork.customDataUrl = bigUrl2;
  revertedBig2.artwork.customFileName = 'reverted-newer.png';

  const pruned = pruneHistoryImageMemory(
    [
      { card: cloneCardState(revertedBig1), label: 'Step 0' },
      { card: cloneCardState(revertedBig2), label: 'Step 1' },
    ],
    cleanCard
  );
  assert.equal(pruned[0].card.artwork.customDataUrl, null);
  assert.equal(pruned[0].card.artwork.customFileName, null);
  assert.equal(Boolean(pruned[0].artPruned), false);
  assert.equal(pruned[1].card.artwork.customDataUrl, bigUrl2);

  // Cancelling inline edit on a clean sample restores hasModified=false, activeSampleId, and restoredPrunedArt
  let sampleState: WorkbenchState = {
    ...makeInitialState(),
    restoredPrunedArt: true,
  };
  sampleState = workbenchReducer(sampleState, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, content: { ...prev.content, title: 'Temp Edit' } }),
    coalesceKey: 'inline:title',
    now: 500,
  });
  assert.equal(sampleState.hasModified, true);
  assert.equal(sampleState.activeSampleId, null);
  assert.equal(sampleState.restoredPrunedArt, false);

  sampleState = workbenchReducer(sampleState, {
    type: 'CANCEL_INLINE_EDIT',
    coalesceKey: 'inline:title',
    snapshot: { title: SAMPLE_CARDS[0].card.content.title },
  });
  assert.equal(sampleState.hasModified, false);
  assert.equal(sampleState.activeSampleId, SAMPLE_CARDS[0].id);
  assert.equal(sampleState.restoredPrunedArt, true);

  // CANCEL_COALESCED_EDIT uses fallbackUpdater when coalesceKey matches and past stack is empty
  const fallbackState = workbenchReducer(
    { ...sampleState, past: [], lastCoalesceKey: 'inline:style:accentColor' },
    {
      type: 'CANCEL_COALESCED_EDIT',
      coalesceKey: 'inline:style:accentColor',
      fallbackUpdater: (prev) => ({
        ...prev,
        style: { ...prev.style, accentColor: '#123456' },
      }),
    }
  );
  assert.equal(fallbackState.card.style.accentColor, '#123456');
  assert.equal(fallbackState.lastCoalesceKey, null);
});

test('v0.18 reducer preserves sampleId across UNDO/REDO, allows negative clock skew coalescing, pops zero-diff inline commits, and restores preEditMeta on customSize cancel', () => {
  // Sample ID restored across UNDO and cleared again on REDO
  let state = makeInitialState();
  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, style: { ...prev.style, accentColor: '#ABCDEF' } }),
    coalesceKey: 'inline:style:accentColor',
    now: 5000,
  });
  assert.equal(state.activeSampleId, null);

  // Negative clock skew (now < lastCommitAt) still coalesces matching inline:* edit
  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, style: { ...prev.style, accentColor: '#112233' } }),
    coalesceKey: 'inline:style:accentColor',
    now: 100,
  });
  assert.equal(state.past.length, 1);

  state = workbenchReducer(state, { type: 'UNDO' });
  assert.equal(state.activeSampleId, SAMPLE_CARDS[0].id);
  assert.match(state.lastUndoRedoLabel ?? '', /Undid:/);

  state = workbenchReducer(state, { type: 'REDO' });
  assert.equal(state.activeSampleId, null);
  assert.equal(state.card.style.accentColor, '#112233');

  // Zero-diff inline edit pops redundant snapshot on COMMIT_INLINE_EDIT
  const baseTitle = SAMPLE_CARDS[0].card.content.title;
  let zeroDiff = makeInitialState();
  zeroDiff = workbenchReducer(zeroDiff, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, content: { ...prev.content, title: 'Temp' } }),
    coalesceKey: 'inline:title',
    now: 1000,
  });
  zeroDiff = workbenchReducer(zeroDiff, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, content: { ...prev.content, title: baseTitle } }),
    coalesceKey: 'inline:title',
    now: 1100,
  });
  zeroDiff = workbenchReducer(zeroDiff, { type: 'COMMIT_INLINE_EDIT' });
  assert.equal(zeroDiff.past.length, 0);

  // Disabled customFrame large payload pruned when exceeding budget without raising artPruned,
  // while rescue-overrun isolation still protects an older small asset.
  const newestFrameUrl = 'data:image/png;base64,' + 'N'.repeat(25_000_000);
  const olderFrameUrl = 'data:image/png;base64,' + 'O'.repeat(3_000_000);
  const olderSmallFrameUrl = 'data:image/png;base64,' + 'S'.repeat(500_000);
  const smallOlder = cloneCardState(SAMPLE_CARDS[0].card);
  smallOlder.customFrame = {
    ...smallOlder.customFrame,
    enabled: true,
    dataUrl: olderSmallFrameUrl,
    fileName: 'small-older.png',
  };
  const olderDisabled = cloneCardState(SAMPLE_CARDS[0].card);
  olderDisabled.customFrame = {
    ...olderDisabled.customFrame,
    enabled: false,
    dataUrl: olderFrameUrl,
    fileName: 'old-disabled.png',
  };
  const disabledFrame = cloneCardState(SAMPLE_CARDS[0].card);
  disabledFrame.customFrame = {
    ...disabledFrame.customFrame,
    enabled: false,
    dataUrl: newestFrameUrl,
    fileName: 'disabled.png',
  };
  const prunedFrame = pruneHistoryImageMemory(
    [
      { card: smallOlder, label: 'Small Older' },
      { card: olderDisabled, label: 'Old Disabled' },
      { card: disabledFrame, label: 'New Disabled' },
    ],
    cloneCardState(SAMPLE_CARDS[0].card)
  );
  assert.equal(prunedFrame[0].card.customFrame.dataUrl, olderSmallFrameUrl);
  assert.equal(prunedFrame[1].card.customFrame.dataUrl, null);
  assert.equal(Boolean(prunedFrame[1].artPruned), false);
  assert.equal(prunedFrame[2].card.customFrame.dataUrl, newestFrameUrl);

  // CustomSize inline edit cancel restores clean preEditMeta
  let customSizeState = makeInitialState();
  customSizeState = workbenchReducer(customSizeState, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({
      ...prev,
      customSize: { ...prev.customSize, widthMm: 90 },
    }),
    coalesceKey: 'inline:customSize:w',
    now: 2000,
  });
  customSizeState = workbenchReducer(customSizeState, {
    type: 'CANCEL_INLINE_EDIT',
    coalesceKey: 'inline:customSize:w',
    snapshot: {},
  });
  assert.equal(customSizeState.hasModified, false);
  assert.equal(customSizeState.activeSampleId, SAMPLE_CARDS[0].id);
});

test('v0.19 reducer preserves 32 custom icons across UNDO/REDO, pops zero-diff binary cards cleanly, and formats labels', () => {
  // Build MAX_CUSTOM_ICONS (32) icons on live card
  const allIcons = Array.from({ length: MAX_CUSTOM_ICONS }, (_, i) => ({
    key: `ICO_${String(i + 1).padStart(2, '0')}`,
    label: `Icon ${i + 1}`,
    dataUrl: `data:image/png;base64,${String(i + 1).repeat(16)}`,
  }));
  const liveCard = cloneCardState(SAMPLE_CARDS[0].card);
  liveCard.customIcons = allIcons;
  const pastCard = cloneCardState(SAMPLE_CARDS[0].card);
  pastCard.customIcons = allIcons.slice(0, 12);

  let iconState: WorkbenchState = {
    card: liveCard,
    activeSampleId: null,
    past: [{ card: pastCard, label: 'Edit Title', iconsPruned: true }],
    future: [],
    lastCommitAt: 0,
    lastCoalesceKey: null,
    hasModified: true,
    restoredWithoutLargeArt: false,
    restoredPrunedArt: false,
    lastUndoRedoLabel: null,
    lastUndoRedoTick: 0,
  };

  iconState = workbenchReducer(iconState, { type: 'UNDO' });
  assert.equal(iconState.card.customIcons.length, MAX_CUSTOM_ICONS);
  iconState = workbenchReducer(iconState, { type: 'REDO' });
  assert.equal(iconState.card.customIcons.length, MAX_CUSTOM_ICONS);

  // Zero-diff inline edit with large overlay/custom artwork uses structural equality without serializing to JSON
  const binCard = cloneCardState(SAMPLE_CARDS[0].card);
  binCard.artwork = {
    ...binCard.artwork,
    mode: 'custom',
    customDataUrl: 'data:image/png;base64,' + 'Z'.repeat(5000),
    customFileName: 'big.png',
  };
  let binState: WorkbenchState = {
    card: binCard,
    activeSampleId: null,
    past: [],
    future: [],
    lastCommitAt: 0,
    lastCoalesceKey: null,
    hasModified: false,
    restoredWithoutLargeArt: false,
    restoredPrunedArt: false,
    lastUndoRedoLabel: null,
    lastUndoRedoTick: 0,
  };
  const origTitle = binCard.content.title;
  binState = workbenchReducer(binState, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, content: { ...prev.content, title: 'Temp Title' } }),
    coalesceKey: 'inline:title',
    now: 5000,
  });
  binState = workbenchReducer(binState, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, content: { ...prev.content, title: origTitle } }),
    coalesceKey: 'inline:title',
    now: 5100,
  });
  binState = workbenchReducer(binState, { type: 'COMMIT_INLINE_EDIT' });
  assert.equal(binState.past.length, 0);

  // Clean undo/redo action labels
  assert.equal(describeActionLabel('content:description:1'), 'Description');
  assert.equal(describeActionLabel('inline:art:rotation'), 'Artwork Rotation');
  assert.equal(describeActionLabel('inline:overlay:rotation'), 'Composite Rotation');
  assert.equal(describeActionLabel('layout:size:artBox'), 'Resize Art Box');
});

test('v1.0 reducer supports areCardStatesEqual options, continuous session zero-diff pop, isBootDraft HYDRATE_ASSETS, and foil inline labels', () => {
  const a = cloneCardState(SAMPLE_CARDS[0].card);
  const b = cloneCardState(SAMPLE_CARDS[0].card);
  b.layout.offsets.title = { x: 0, y: 0 };
  b.layout.sizeDeltas = { ...(b.layout.sizeDeltas ?? {}), body: { dw: 0, dh: 0 } };
  b.content.description = 'Different description text';
  assert.equal(areCardStatesEqual(a, b), false);
  assert.equal(areCardStatesEqual(a, b, { ignoreDescription: true }), true);

  assert.equal(describeActionLabel('inline:style:foil:holo:opacity'), 'Foil Stack & Colors');

  // Continuous coalesce key saves preEditFuture and pops zero-diff entry on COMMIT_INLINE_EDIT
  let st = makeInitialState();
  st = workbenchReducer(st, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, style: { ...prev.style, borderWidth: 6 } }),
    coalesceKey: null,
    now: 100,
  });
  st = workbenchReducer(st, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, style: { ...prev.style, borderWidth: 10 } }),
    coalesceKey: null,
    now: 200,
  });
  st = workbenchReducer(st, { type: 'UNDO' });
  assert.equal(st.future.length, 1);

  st = workbenchReducer(st, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, style: { ...prev.style, borderWidth: 12 } }),
    coalesceKey: 'style:borderWidth',
    now: 300,
  });
  st = workbenchReducer(st, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, style: { ...prev.style, borderWidth: 6 } }),
    coalesceKey: 'style:borderWidth',
    now: 350,
  });
  st = workbenchReducer(st, { type: 'COMMIT_INLINE_EDIT' });
  assert.equal(st.card.style.borderWidth, 6);
  assert.equal(st.past.length, 1);
  assert.equal(st.future.length, 1);

  // HYDRATE_ASSETS passes ctx with isActive & isBootDraft semantics per snapshot
  st = { ...st, isBootDraft: true, hasModified: true };
  const seenContexts: Array<{ isActive?: boolean; isBootDraft?: boolean }> = [];
  st = workbenchReducer(st, {
    type: 'HYDRATE_ASSETS',
    updater: (prev, ctx) => {
      seenContexts.push({ isActive: ctx?.isActive, isBootDraft: ctx?.isBootDraft });
      return { ...prev };
    },
  });
  assert.equal(seenContexts[0]?.isActive, true);
  assert.equal(seenContexts[0]?.isBootDraft, true);
  assert.equal(seenContexts[1]?.isActive, false);
  assert.equal(st.isBootDraft, true);
  assert.equal(st.hasModified, true);
});

test('v1.0.1 reducer UPDATE_CARD noTimeout preserves coalescing and preEditFuture past 1200ms during continuous drags', () => {
  let st = makeInitialState();
  st = workbenchReducer(st, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, artwork: { ...prev.artwork, panX: 10 } }),
    coalesceKey: null,
    now: 100,
  });
  st = workbenchReducer(st, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, artwork: { ...prev.artwork, panX: 20 } }),
    coalesceKey: null,
    now: 200,
  });
  st = workbenchReducer(st, { type: 'UNDO' });
  assert.equal(st.future.length, 1);

  st = workbenchReducer(st, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, artwork: { ...prev.artwork, panX: 30 } }),
    coalesceKey: 'artwork:panX,panY',
    now: 300,
    noTimeout: true,
  });
  // >1200ms later with same coalesceKey and noTimeout: still one undo entry and preEditFuture stays intact
  st = workbenchReducer(st, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, artwork: { ...prev.artwork, panX: 50 } }),
    coalesceKey: 'artwork:panX,panY',
    now: 5000,
    noTimeout: true,
  });
  assert.equal(st.past.length, 2);
  assert.ok(st.preEditFuture && st.preEditFuture.length === 1);

  st = workbenchReducer(st, {
    type: 'CANCEL_COALESCED_EDIT',
    coalesceKey: 'artwork:panX,panY',
  });
  assert.equal(st.card.artwork.panX, 10);
  assert.equal(st.future.length, 1);
});

test('v1.1 reducer areLayoutsEqual & areCardStatesEqual compare RGBA styles, artwork/overlay scales, and customFonts accurately', () => {
  const a = cloneCardState(SAMPLE_CARDS[0].card);
  const b = cloneCardState(SAMPLE_CARDS[0].card);
  assert.equal(areLayoutsEqual(a.layout, b.layout), true);
  assert.equal(areCardStatesEqual(a, b), true);

  // Explicit default backgroundOpacity: 100 equals omitted
  b.style.backgroundOpacity = 100;
  assert.equal(areCardStatesEqual(a, b), true);
  b.style.backgroundOpacity = 75;
  assert.equal(areCardStatesEqual(a, b), false);
  b.style.backgroundOpacity = undefined;

  // Decoupled elementStyles difference detected
  b.style.elementStyles = { title: { bgColor: '#111111', bgOpacity: 40 } };
  assert.equal(areCardStatesEqual(a, b), false);
  a.style.elementStyles = { title: { bgColor: '#111111', bgOpacity: 40 } };
  assert.equal(areCardStatesEqual(a, b), true);

  // Artwork non-proportional scale & opacity difference detected
  b.artwork.scaleX = 150;
  assert.equal(areCardStatesEqual(a, b), false);
  b.artwork.scaleX = undefined;
  b.artwork.opacity = 60;
  assert.equal(areCardStatesEqual(a, b), false);
  b.artwork.opacity = undefined;

  // Custom fonts difference detected
  b.customFonts = [
    {
      id: 'f1',
      name: 'Test',
      familyName: 'DeckSlabCustom_f1',
      dataUrl: 'data:font/ttf;base64,AAAA',
      format: 'truetype',
    },
  ];
  assert.equal(areCardStatesEqual(a, b), false);
});

test('v1.2 workbenchReducer tracks bleedPreset, textEffect, and elementStyles fontId diffs and coalesces style:textEffect', () => {
  const base = cloneCardState(SAMPLE_CARDS[0].card);
  const b2 = cloneCardState(base);
  assert.equal(areCardStatesEqual(base, b2), true);

  b2.bleedPreset = 'mpc';
  assert.equal(areCardStatesEqual(base, b2), false);

  const b3 = cloneCardState(base);
  b3.style.textEffect = { strokeWidth: 2, strokeColor: '#000000' };
  assert.equal(areCardStatesEqual(base, b3), false);

  const b4 = cloneCardState(base);
  b4.style.elementStyles = { title: { fontId: 'space-mono' } };
  assert.equal(areCardStatesEqual(base, b4), false);

  // Coalescing continuous style:textEffect drags inside 1200ms keeps 1 undo entry
  let state = makeInitialState();
  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({
      ...prev,
      style: { ...prev.style, textEffect: { strokeWidth: 1, strokeColor: '#000000' } },
    }),
    coalesceKey: 'style:textEffect',
    now: 1000,
  });
  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({
      ...prev,
      style: { ...prev.style, textEffect: { strokeWidth: 3, strokeColor: '#000000' } },
    }),
    coalesceKey: 'style:textEffect',
    now: 1250,
  });
  assert.equal(state.past.length, 1);
  assert.equal(state.card.style.textEffect?.strokeWidth, 3);
});

test('v1.3.1 H2/H6/M5: artwork:scale coalesces, areCardStylesEqual checks customFontId, and large customFonts prune in history', () => {
  const base = cloneCardState(SAMPLE_CARDS[0].card);
  const styleChanged = cloneCardState(base);
  styleChanged.style.customFontId = 'custom-font-xyz';
  assert.equal(areCardStylesEqual(base.style, styleChanged.style), false);
  styleChanged.style.customFontId = base.style.customFontId;
  assert.equal(areCardStylesEqual(base.style, styleChanged.style), true);

  let state = makeInitialState();
  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, artwork: { ...prev.artwork, zoom: 115 } }),
    coalesceKey: 'artwork:scale',
    now: 1000,
  });
  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({ ...prev, artwork: { ...prev.artwork, zoom: 135 } }),
    coalesceKey: 'artwork:scale',
    now: 1300,
  });
  assert.equal(state.past.length, 1);
  assert.equal(state.card.artwork.zoom, 135);

  const smallFontUrl = `data:font/woff2;base64,${'A'.repeat(LARGE_IMAGE_CHAR_THRESHOLD + 50)}`;
  const smallFontCard = cloneCardState(base);
  smallFontCard.customFonts = [
    {
      id: 'small-font',
      name: 'Small Font',
      familyName: 'DeckSlabCustom_small',
      format: 'woff2',
      dataUrl: smallFontUrl,
    },
  ];
  assert.ok(estimateCardEmbeddedChars(smallFontCard) >= smallFontUrl.length);

  const mkFontCard = (id: string, fillChar: string) => {
    const c = cloneCardState(base);
    c.customFonts = [
      {
        id,
        name: `Font ${id}`,
        familyName: `DeckSlabCustom_${id}`,
        format: 'woff2',
        dataUrl: `data:font/woff2;base64,${fillChar.repeat(13_000_000)}`,
      },
    ];
    return c;
  };
  const olderFontEntry = { card: mkFontCard('older', 'A'), label: 'Older Font' };
  const newerFontEntry = { card: mkFontCard('newer', 'B'), label: 'Newer Font' };
  const recentBlankEntry = { card: cloneCardState(base), label: 'Recent Edit' };
  const pruned = pruneHistoryImageMemory(
    [olderFontEntry, newerFontEntry, recentBlankEntry],
    cloneCardState(base)
  );
  assert.equal(pruned[1].card.customFonts?.length, 1);
  assert.equal(pruned[0].card.customFonts?.length, 0);
  assert.equal(pruned[0].artPruned, true);
});

test('v1.3.4 M18: coalesces per-target style:textEffect:* sliders and describes transform/effect labels cleanly', () => {
  let state = makeInitialState();
  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({
      ...prev,
      style: {
        ...prev.style,
        elementStyles: {
          ...prev.style.elementStyles,
          title: {
            ...prev.style.elementStyles?.title,
            textEffect: { strokeWidth: 2, strokeColor: '#000000', shadowOpacity: 0, shadowColor: '#000000', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0 },
          },
        },
      },
    }),
    coalesceKey: 'style:textEffect:title',
    now: 1000,
  });
  state = workbenchReducer(state, {
    type: 'UPDATE_CARD',
    updater: (prev) => ({
      ...prev,
      style: {
        ...prev.style,
        elementStyles: {
          ...prev.style.elementStyles,
          title: {
            ...prev.style.elementStyles?.title,
            textEffect: { strokeWidth: 4, strokeColor: '#000000', shadowOpacity: 0, shadowColor: '#000000', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0 },
          },
        },
      },
    }),
    coalesceKey: 'style:textEffect:title',
    now: 1800, // > 500ms normal window, < 1200ms continuous coalesce window
  });
  assert.equal(state.past.length, 1);
  assert.equal(state.past[0].label, 'Text Effect');
  assert.equal(describeActionLabel('artwork:scaleX'), 'Artwork Scale X');
  assert.equal(describeActionLabel('overlay:scale'), 'Composite Scale');
  assert.equal(describeActionLabel('overlay:scaleX:ov1'), 'Scale Composite Image');
  assert.equal(describeActionLabel('style:textEffect:body'), 'Text Effect');
});
