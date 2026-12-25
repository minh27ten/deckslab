import assert from 'node:assert/strict';
import test from 'node:test';
import {
  detectFullscreenActive,
  hasDomFullscreenElement,
  resolveFullscreenToggleAction,
  toggleDocumentFullscreen,
} from './fullscreen.ts';

test('resolveFullscreenToggleAction handles exit, browser-native, unavailable, and request branches', () => {
  assert.equal(
    resolveFullscreenToggleAction({
      hasDomFullscreenElement: true,
      isDisplayModeFullscreen: false,
      canRequestFullscreen: true,
      canExitFullscreen: true,
    }),
    'exit-dom'
  );
  assert.equal(
    resolveFullscreenToggleAction({
      hasDomFullscreenElement: true,
      isDisplayModeFullscreen: false,
      canRequestFullscreen: false,
      canExitFullscreen: false,
    }),
    'unavailable'
  );
  assert.equal(
    resolveFullscreenToggleAction({
      hasDomFullscreenElement: false,
      isDisplayModeFullscreen: true,
      canRequestFullscreen: true,
      canExitFullscreen: true,
    }),
    'browser-native-hint'
  );
  assert.equal(
    resolveFullscreenToggleAction({
      hasDomFullscreenElement: false,
      isDisplayModeFullscreen: false,
      canRequestFullscreen: false,
      canExitFullscreen: true,
    }),
    'unavailable'
  );
  assert.equal(
    resolveFullscreenToggleAction({
      hasDomFullscreenElement: false,
      isDisplayModeFullscreen: false,
      canRequestFullscreen: true,
      canExitFullscreen: true,
    }),
    'request-dom'
  );
});

test('fullscreen helpers are safe when DOM globals are absent', async () => {
  assert.equal(hasDomFullscreenElement(), false);
  assert.equal(detectFullscreenActive(), false);
  const res = await toggleDocumentFullscreen(null, null);
  assert.equal(res.ok, false);
  assert.equal(res.action, 'unavailable');
  assert.equal(res.isFullscreen, false);
  assert.ok(res.message);
});

test('toggleDocumentFullscreen enters and exits fullscreen via standard API', async () => {
  const rootEl = {
    async requestFullscreen() {
      mockDoc.fullscreenElement = rootEl;
    },
  };
  const mockDoc = {
    fullscreenEnabled: true,
    fullscreenElement: null as unknown,
    documentElement: rootEl,
    async exitFullscreen() {
      mockDoc.fullscreenElement = null;
    },
  };

  const enterRes = await toggleDocumentFullscreen(
    mockDoc as unknown as Document,
    null
  );
  assert.equal(enterRes.ok, true);
  assert.equal(enterRes.action, 'request-dom');
  assert.equal(enterRes.isFullscreen, true);

  const exitRes = await toggleDocumentFullscreen(
    mockDoc as unknown as Document,
    null
  );
  assert.equal(exitRes.ok, true);
  assert.equal(exitRes.action, 'exit-dom');
  assert.equal(exitRes.isFullscreen, false);
});

test('toggleDocumentFullscreen falls back to webkitRequestFullscreen', async () => {
  let called = false;
  const rootEl = {
    webkitRequestFullscreen() {
      called = true;
      mockDoc.webkitFullscreenElement = rootEl;
    },
  };
  const mockDoc = {
    webkitFullscreenEnabled: true,
    webkitFullscreenElement: null as unknown,
    documentElement: rootEl,
    webkitExitFullscreen() {
      mockDoc.webkitFullscreenElement = null;
    },
  };

  const res = await toggleDocumentFullscreen(
    mockDoc as unknown as Document,
    null
  );
  assert.equal(called, true);
  assert.equal(res.ok, true);
  assert.equal(res.isFullscreen, true);
});

test('toggleDocumentFullscreen skips requestFullscreen when blocked by iframe policy', async () => {
  let called = false;
  const mockDoc = {
    fullscreenEnabled: false,
    fullscreenElement: null as unknown,
    documentElement: {
      async requestFullscreen() {
        called = true;
      },
    },
    async exitFullscreen() {},
  };

  const res = await toggleDocumentFullscreen(
    mockDoc as unknown as Document,
    null
  );
  assert.equal(called, false);
  assert.equal(res.ok, false);
  assert.equal(res.action, 'unavailable');
  assert.match(res.message ?? '', /blocked|unavailable/i);
});

test('toggleDocumentFullscreen catches rejected requestFullscreen promises safely', async () => {
  const mockDoc = {
    fullscreenEnabled: true,
    fullscreenElement: null as unknown,
    documentElement: {
      async requestFullscreen() {
        throw new Error('Permissions check failed');
      },
    },
    async exitFullscreen() {},
  };

  const res = await toggleDocumentFullscreen(
    mockDoc as unknown as Document,
    null
  );
  assert.equal(res.ok, false);
  assert.equal(res.action, 'request-dom');
  assert.equal(res.isFullscreen, false);
  assert.match(res.message ?? '', /blocked/i);
});
