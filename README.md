# DeckSlab (Mini / Core)

Offline single-file HTML card & deck workbench (Mini/Core, MIT). 300 DPI PNG + POD bleed, 3D foil preview, zero telemetry.

This repository publishes the standalone **DeckSlab Mini (Core)** source code under the [MIT License](LICENSE). Optional Pro/Full batch production modules are maintained privately and available as a compiled build on [itch.io](https://minh27ten.itch.io/deckslab).

## Highlights

- 100% offline single-file HTML build (file:///, zero external requests, zero telemetry)
- WYSIWYG card editor with snap guides, inline text editing, custom sizes (25-220 mm), and POD bleed presets
- Rich card markup (**bold**, *italic*, [color], built-in & up to 32 custom {TOKEN} icons) and up to 8 custom fonts
- Interactive 3D Foil Preview with 600 DPI Foil Snapshot PNG and 3.6s looping WebM turntable export
- 300 DPI PNG export with pHYs metadata, WebP, fail-closed SVG sanitizer, and 24 local workspace slots/presets

## Links

- **Live Browser App & Downloads:** https://minh27ten.itch.io/deckslab
- **GitHub Releases (Offline HTML & ZIP):** https://github.com/minh27ten/deckslab/releases
- **Launch Demo Video:** https://www.youtube.com/watch?v=In6ka91CdMc
- **Repository:** https://github.com/minh27ten/deckslab
- **Creator Hub:** https://minh27ten.itch.io/tools
- **Support (Async):** `minh27ten@gmail.com`

## Quick Start

Requires Node.js:

```bash
npm install
npm run dev
```

## Commands

| Command | Purpose |
| :--- | :--- |
| `npm run dev` | Start Vite dev server on port 3000. |
| `npm run lint` | Run TypeScript type-check (`tsc --noEmit`). |
| `npm test` | Run unit tests under `src/`. |
| `npm run build` | Build offline single-file HTML (`dist/DeckSlab-Mini.html`). |
| `npm run clean` | Remove `dist/`. |

## Offline & Security Architecture

- Builds to a single self-contained offline HTML file via `vite-plugin-singlefile` with bundled `.woff2` fonts.
- Zero external CDN requests, zero accounts, zero telemetry, and isolated client-side browser storage (`localStorage` / `IndexedDB`).

## Samples

Reference fixtures for supported import/upload slots live in `samples/` (`README_SAMPLES.txt`).

## License

[MIT](LICENSE) — Copyright (c) 2026 minh27ten. Optional Full/Pro batch production modules remain private and are distributed as compiled builds on [itch.io](https://minh27ten.itch.io/deckslab).

[![As seen on Open Source Alternatives](https://www.opensourcealternatives.to/badge-osa.svg)](https://www.opensourcealternatives.to)

<!-- slug: deckslab | edition: mini | version: v1.3.6 -->
