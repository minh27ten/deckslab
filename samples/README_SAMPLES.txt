DECKSLAB v1.3.4 — OFFICIAL SAMPLE DATA & ASSET PACK
====================================================================
EN: Reference pack to inspect and prepare valid data structures & assets
    for every "Upload" / "Import" slot inside DeckSlab  (Mini Edition).
VI: Bo file mau chinh thuc giup ban doi chieu va chuan bi dung cau truc
    du lieu / tai nguyen cho moi muc "Upload" / "Import" trong App.

--------------------------------------------------------------------
FOLDER MAP -> APP UPLOAD / IMPORT BUTTON
--------------------------------------------------------------------
[01] 01-card-json/sample-card-solar-flare.deckslab.json
     -> Mini & Full: TopBar > "LOAD .JSON" (or Drag & Drop onto canvas)
     -> Single card JSON schema (content, style, layout, artwork, foil).

[02] 02-custom-preset/sample-custom-preset-cyber-gold.json
     -> Mini & Full: Left Sidebar > "MY PRESETS" > "IMPORT"
     -> Reusable custom visual theme preset (.json).

[03] 03-custom-icon-token/sample-icon-rune.svg
     -> Mini & Full: Right Inspector > Content > CUSTOM ICONS > "+ UPLOAD ICON"
     -> Safe 64x64 SVG icon ready to use inside card text as {SAMPLE_ICON_RUNE}
        (or set TOKEN (e.g. WIND) to RUNE before upload to insert as {RUNE}).

[04] 04-artwork-frame-overlays/
     - sample-artwork-reactor.svg       -> Inspector > Artwork > MAIN ARTWORK > Upload
     - sample-custom-frame-brutal.svg   -> Inspector > Artwork > CUSTOM FRAME OVERLAY > UPLOAD (750x1050 transparent cutout)
     - sample-overlay-crest-ember.svg   -> Inspector > Artwork > ADD OVERLAYS / COMPOSITE IMAGES > + MULTI-UPLOAD
     - sample-overlay-crest-frost.svg   -> Inspector > Artwork > ADD OVERLAYS / COMPOSITE IMAGES > + MULTI-UPLOAD
     * NOTE: DeckSlab enforces a fail-closed SVG sanitizer (no <script>,
       no external http:// href/url(), no event handlers).

--------------------------------------------------------------------
SUPPORT: minh27ten@gmail.com | PAGE: https://minh27ten.itch.io/deckslab
