import test from 'node:test';
import assert from 'node:assert/strict';
import {
  diagnoseUnsafeSvgDataUrl,
  hasExternalSvgReferences,
  inspectSvgSafety,
  normalizeSvgDataUrlIfNeeded,
} from './svgUtils';

test('normalizeSvgDataUrlIfNeeded preserves viewBox aspect ratio when width/height are missing', () => {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect width="200" height="100"/></svg>';
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  const normalized = normalizeSvgDataUrlIfNeeded(url);
  const decoded = decodeURIComponent(normalized.split(',')[1]);

  assert.match(decoded, /\bwidth="1200"/);
  assert.match(decoded, /\bheight="600"/);
});

test('normalizeSvgDataUrlIfNeeded handles UTF-8 base64 SVG payloads cleanly', () => {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 300"><text>Tiếng Việt</text></svg>';
  const base64 = Buffer.from(svg, 'utf8').toString('base64');
  const url = `data:image/svg+xml;base64,${base64}`;
  const normalized = normalizeSvgDataUrlIfNeeded(url);
  const decoded = decodeURIComponent(normalized.split(',')[1]);

  assert.ok(decoded.includes('Tiếng Việt'));
  assert.match(decoded, /\bwidth="400"/);
  assert.match(decoded, /\bheight="1200"/);
});

test('normalizeSvgDataUrlIfNeeded normalizes relative %, small icons, missing xmlns, and leading comments', () => {
  const pctSvg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 400 100"><rect width="400" height="100"/></svg>';
  const pctOut = decodeURIComponent(
    normalizeSvgDataUrlIfNeeded(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(pctSvg)}`).split(',')[1]
  );
  assert.match(pctOut, /\bwidth="1200"/);
  assert.match(pctOut, /\bheight="300"/);
  assert.doesNotMatch(pctOut, /100%/);

  const tinySvg =
    '<svg viewBox="0 0 24 24" width="24" height="24"><circle cx="12" cy="12" r="10"/></svg>';
  const tinyOut = decodeURIComponent(
    normalizeSvgDataUrlIfNeeded(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(tinySvg)}`).split(',')[1]
  );
  assert.match(tinyOut, /\bxmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(tinyOut, /\bwidth="1200"/);
  assert.match(tinyOut, /\bheight="1200"/);

  const commentSvg =
    '<!-- <svg width="10" height="10"> --><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect/></svg>';
  const commentOut = decodeURIComponent(
    normalizeSvgDataUrlIfNeeded(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(commentSvg)}`).split(',')[1]
  );
  assert.match(commentOut, /<!-- <svg width="10" height="10"> -->/);
  assert.match(commentOut, /<svg[^>]*\bwidth="1200"[^>]*\bheight="600"/);

  const noVbSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="32"><rect/></svg>';
  const noVbOut = decodeURIComponent(
    normalizeSvgDataUrlIfNeeded(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(noVbSvg)}`).split(',')[1]
  );
  assert.match(noVbOut, /\bviewBox="0 0 64 32"/);
  assert.match(noVbOut, /\bwidth="1200"/);
  assert.match(noVbOut, /\bheight="600"/);
});

test('normalizeSvgDataUrlIfNeeded leaves high-res sized SVGs with xmlns and non-SVGs untouched', () => {
  const sized =
    'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%221200%22%20height%3D%221200%22%3E%3C/svg%3E';
  assert.equal(normalizeSvgDataUrlIfNeeded(sized), sized);

  const png = 'data:image/png;base64,AAAA';
  assert.equal(normalizeSvgDataUrlIfNeeded(png), png);
});

test('normalizeSvgDataUrlIfNeeded handles physical units (mm/in), internal DOCTYPE blocks, and external href detection', () => {
  const mmSvg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="63.5mm" height="88.9mm"><rect/></svg>';
  const mmOut = decodeURIComponent(
    normalizeSvgDataUrlIfNeeded(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(mmSvg)}`).split(',')[1]
  );
  assert.match(mmOut, /\bviewBox="0 0 240 336"/);
  assert.match(mmOut, /\bwidth="857"/);
  assert.match(mmOut, /\bheight="1200"/);

  const doctypeSvg =
    '<!DOCTYPE svg [ <!ENTITY a "1"> ]><svg viewBox="0 0 200 100"><rect/></svg>';
  const doctypeOut = decodeURIComponent(
    normalizeSvgDataUrlIfNeeded(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(doctypeSvg)}`).split(',')[1]
  );
  assert.match(doctypeOut, /\bxmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(doctypeOut, /\bwidth="1200"/);
  assert.match(doctypeOut, /\bheight="600"/);

  const taintedSvg =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"><image href="https://example.com/a.png"/></svg>');
  assert.equal(hasExternalSvgReferences(taintedSvg), true);

  const protocolRelativeSvg =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"><image href="//cdn.example.com/a.png"/></svg>');
  assert.equal(hasExternalSvgReferences(protocolRelativeSvg), true);

  const cleanSvg =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>');
  assert.equal(hasExternalSvgReferences(cleanSvg), false);
});

test('normalizeSvgDataUrlIfNeeded handles uppercase URIs, aspect ratio preservation, large base64 SVGs, and foreignObject safety', () => {
  const upper =
    'DATA:IMAGE/SVG+XML;charset=utf-8,' +
    encodeURIComponent('<svg viewBox="0 0 100 50"><rect/></svg>');
  const normUpper = normalizeSvgDataUrlIfNeeded(upper);
  const decodedUpper = decodeURIComponent(normUpper.split(',')[1]);
  assert.match(decodedUpper, /\bwidth="1200"/);
  assert.match(decodedUpper, /\bheight="600"/);

  const explicitRatio =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 100 100"><rect/></svg>');
  const normRatio = decodeURIComponent(normalizeSvgDataUrlIfNeeded(explicitRatio).split(',')[1]);
  assert.match(normRatio, /\bwidth="1200"/);
  assert.match(normRatio, /\bheight="600"/);

  const widthOnly =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64"><rect/></svg>');
  const normWidthOnly = decodeURIComponent(normalizeSvgDataUrlIfNeeded(widthOnly).split(',')[1]);
  assert.match(normWidthOnly, /\bviewBox="0 0 64 64"/);
  assert.match(normWidthOnly, /\bwidth="1200"/);
  assert.match(normWidthOnly, /\bheight="1200"/);

  const largeSvg = `<svg viewBox="0 0 100 100"><path d="${'M0 0 L10 10 '.repeat(600)}"/></svg>`;
  const largeUrl = `data:image/svg+xml;base64,${Buffer.from(largeSvg, 'utf8').toString('base64')}`;
  const normLarge = normalizeSvgDataUrlIfNeeded(largeUrl);
  assert.ok(normLarge.startsWith('data:image/svg+xml;charset=utf-8;base64,'));
  const decodedLarge = Buffer.from(normLarge.split(',')[1], 'base64').toString('utf8');
  assert.match(decodedLarge, /\bwidth="1200"/);

  const foreignObj =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div>x</div></foreignObject></svg>');
  assert.equal(inspectSvgSafety(foreignObj).hasForeignObject, true);
});

test('inspectSvgSafety is fail-closed against XML entities, obfuscated CSS, and nested SVG payloads', () => {
  const isUnsafe = (url: string) => {
    const r = inspectSvgSafety(url);
    return r.hasExternalRefs || r.hasForeignObject;
  };

  const xxeSvg =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent('<!DOCTYPE svg [<!ENTITY ext SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg"><text>&ext;</text></svg>');
  assert.equal(isUnsafe(xxeSvg), true);

  const xmlStylesheet =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent('<?xml-stylesheet type="text/xsl" href="https://evil.test/x.xsl"?><svg xmlns="http://www.w3.org/2000/svg"/>');
  assert.equal(isUnsafe(xmlStylesheet), true);

  const entityJavascript =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"><a href="&#106;avascript:alert(1)"><rect/></a></svg>');
  assert.equal(isUnsafe(entityJavascript), true);

  const namespacedScript =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" xmlns:s="http://www.w3.org/2000/svg"><s:script>alert(1)</s:script></svg>');
  assert.equal(isUnsafe(namespacedScript), true);

  const cssObfuscated =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"><style>rect{fill:u/*x*/rl(https://evil.test/a.png)}</style><rect/></svg>');
  assert.equal(isUnsafe(cssObfuscated), true);

  const nestedSvgData =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/svg+xml;utf8,<svg><script>alert(1)</script></svg>"/></svg>');
  assert.equal(isUnsafe(nestedSvgData), true);

  // Stroke-width must not be misread as root width, literal % text must not throw, and maxSide=128 works for icons
  const strokeSvg =
    'data:image/svg+xml;charset=utf-8,' +
    '<svg viewBox="0 0 24 24" stroke-width="2"><path d="M2 2 L22 22"/><text>100% Crit</text></svg>';
  const normIcon = normalizeSvgDataUrlIfNeeded(strokeSvg, 128);
  const decodedIcon = decodeURIComponent(normIcon.split(',')[1]);
  assert.match(decodedIcon, /\bwidth="128"/);
  assert.match(decodedIcon, /\bheight="128"/);
  assert.match(decodedIcon, /stroke-width="2"/);
});

test('inspectSvgSafety blocks SMIL href, non-hex CSS escapes, image-set, and tab-split schemes while allowing valid W3C/Illustrator SVGs and svg:svg tags', () => {
  const isUnsafe = (url: string) => {
    const r = inspectSvgSafety(url);
    return r.hasExternalRefs || r.hasForeignObject;
  };
  const toSvgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  assert.equal(
    isUnsafe(
      toSvgUrl(
        '<svg xmlns="http://www.w3.org/2000/svg"><image width="10" height="10"><set attributeName="href" to="https://evil.test/x.png"/></image></svg>'
      )
    ),
    true
  );
  assert.equal(
    isUnsafe(
      toSvgUrl(
        '<svg xmlns="http://www.w3.org/2000/svg"><feImage><animate attributeName="xlink:href" values="https://evil.test/x.png"/></feImage></svg>'
      )
    ),
    true
  );
  assert.equal(
    isUnsafe(
      toSvgUrl(
        '<svg xmlns="http://www.w3.org/2000/svg"><style>@\\im\\port "https://evil.test/a.css"; rect{fill:\\u\\r\\l(https://evil.test/a.png)}</style><rect/></svg>'
      )
    ),
    true
  );
  assert.equal(
    isUnsafe(
      toSvgUrl(
        '<svg xmlns="http://www.w3.org/2000/svg"><style>rect{background-image:image-set("https://evil.test/a.png" 1x)}</style><rect/></svg>'
      )
    ),
    true
  );
  assert.equal(
    isUnsafe(
      toSvgUrl(
        '<svg xmlns="http://www.w3.org/2000/svg"><a href="data:text/html,<script>alert(1)</script>"><rect/></a></svg>'
      )
    ),
    true
  );
  assert.equal(
    isUnsafe(
      toSvgUrl(
        '<svg xmlns="http://www.w3.org/2000/svg"><a href="java&#x09;script:alert(1)"><rect/></a></svg>'
      )
    ),
    true
  );

  // Valid Adobe Illustrator / W3C SVG 1.1 DOCTYPE + benign text/comments must pass
  const illustratorSvg = toSvgUrl(
    '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd"><!-- Created via url(https://inkscape.org) --><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text x="5" y="20">Solar System: Online = Yes</text></svg>'
  );
  assert.equal(isUnsafe(illustratorSvg), false);

  // Namespace-prefixed <svg:svg> must preserve closing tag validity
  const nsSvg = toSvgUrl(
    '<svg:svg xmlns:svg="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><svg:rect width="24" height="24"/></svg:svg>'
  );
  const normNs = decodeURIComponent(normalizeSvgDataUrlIfNeeded(nsSvg).split(',')[1]);
  assert.match(normNs, /^<svg:svg\b/);
  assert.match(normNs, /<\/svg:svg>$/);

  // Percent-encoded base64 SVG data URLs should decode cleanly
  const rawSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect/></svg>';
  const pctBase64 = `data:image/svg+xml;base64,${encodeURIComponent(Buffer.from(rawSvg, 'utf8').toString('base64'))}`;
  const normPctBase64 = decodeURIComponent(normalizeSvgDataUrlIfNeeded(pctBase64).split(',')[1]);
  assert.match(normPctBase64, /\bwidth="1200"/);
  assert.match(normPctBase64, /\bheight="600"/);
});

test('v0.12 SVG scanner rejects non-UTF-8 payloads, XML-entity obfuscated URLs, whitespace </style > tags, and handles large attributes linearly', () => {
  // Non-UTF-8 charset and UTF-16 BOM / NUL byte payloads are rejected safely
  assert.equal(inspectSvgSafety('data:image/svg+xml;charset=utf-16,%3Csvg%3E%3C/svg%3E').hasExternalRefs, true);
  assert.equal(inspectSvgSafety('data:image/svg+xml,%FF%FE%3C%00s%00v%00g%00%3E').hasExternalRefs, true);

  // XML entity-encoded javascript: and CSS url(...) in href/filter/fill are detected
  assert.equal(
    hasExternalSvgReferences(
      'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"><a href="&#106;avascript:alert(1)"><rect/></a></svg>'
    ),
    true
  );
  assert.equal(
    hasExternalSvgReferences(
      'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"><rect filter="url(&#39;https://evil.test/f.svg#x&#39;)"/></svg>'
    ),
    true
  );
  assert.equal(
    hasExternalSvgReferences(
      'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(https://evil.test/p.svg#g)"/></svg>'
    ),
    true
  );

  // Whitespace in closing </style > tags must not bypass style parsing
  assert.equal(
    hasExternalSvgReferences(
      'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"><style>@import url(https://evil.test/a.css);</style ><rect/></svg>'
    ),
    true
  );

  // SVG 1.1 Tiny / Basic DOCTYPE must pass without false positive
  assert.equal(
    hasExternalSvgReferences(
      'data:image/svg+xml,' +
        encodeURIComponent(
          '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1 Tiny//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11-tiny.dtd"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24"/></svg>'
        )
    ),
    false
  );

  // <svg:svg> with xmlns:xlink must keep valid namespace declarations on normalize
  const prefixed = normalizeSvgDataUrlIfNeeded(
    'data:image/svg+xml,' +
      encodeURIComponent(
        '<svg:svg xmlns:svg="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 24 24"><svg:rect/></svg:svg>'
      )
  );
  const decodedPrefixed = decodeURIComponent(prefixed.split(',')[1]);
  assert.equal((decodedPrefixed.match(/\bxmlns=/g) ?? []).length, 0);
  assert.match(decodedPrefixed, /^<svg:svg\b/);

  // Linear-time scaling on 4,000+ attribute fragments (regression test for quadratic regex backtracking)
  const manyAttrs = Array.from({ length: 4000 }, (_, i) => `data-a${i}="${i}"`).join(' ');
  const bigSvg = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" ${manyAttrs} viewBox="0 0 100 100"><rect/></svg>`)}`;
  const t0 = Date.now();
  assert.equal(hasExternalSvgReferences(bigSvg), false);
  assert.ok(Date.now() - t0 < 500, 'SVG attribute scan should finish in linear time');
});

test('v0.13 SVG scanner blocks escaped-quote CSS url()/image-set() bypasses, invalid UTF-8 bytes, and keeps spaceless SVG attrs', () => {
  const toSvgUrl = (svg: string) =>
    `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  // Escaped quote + whitespace inside CSS url(...) and image-set(...) must still be caught
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg"><style>rect{fill:url("https://evil.com/a\\" b")}</style></svg>')
    ),
    true
  );
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg"><rect style="fill:url(\'https://evil.com/a\\\' b\')"/></svg>')
    ),
    true
  );
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg"><rect style=\'background:image-set("https://evil.com/x\\" y" 1x)\'/></svg>')
    ),
    true
  );

  // Invalid UTF-8 byte sequence in base64 payload must fail closed under fatal TextDecoder
  const invalidUtf8Base64 = Buffer.from([0xff, 0x3c, 0x73, 0x76, 0x67, 0x3e]).toString('base64');
  assert.equal(inspectSvgSafety(`data:image/svg+xml;base64,${invalidUtf8Base64}`).hasExternalRefs, true);

  // Attributes packed without whitespace after closing quotes must preserve non-size attrs and read viewBox
  const packed = toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg"width="10"height="20"fill="red"viewBox="0 0 100 50"><rect/></svg>');
  const normPacked = decodeURIComponent(normalizeSvgDataUrlIfNeeded(packed).split(',')[1]);
  assert.match(normPacked, /\bfill="red"/);
  assert.match(normPacked, /\bviewBox="0 0 100 50"/);
  assert.match(normPacked, /\bwidth="600"/);
  assert.match(normPacked, /\bheight="1200"/);
});

test('v0.14 SVG scanner hardens CSS comment/string stripping, ATTLIST, xml:base/srcset/XHTML embeds, SMIL values, and fractional inch units', () => {
  const toSvgUrl = (svg: string) =>
    `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  // CSS string containing '/*' must NOT swallow subsequent url(https://...)
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg"><style>rect{content:"/*";background:url("https://evil.test/x.png")}</style></svg>')
    ),
    true
  );

  // <!ATTLIST>, xml:base, srcset, and XHTML <iframe/<embed/<object must be flagged
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl('<!DOCTYPE svg [ <!ATTLIST rect onload CDATA "1"> ]><svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>')
    ),
    true
  );
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg" xml:base="https://evil.test/"><rect/></svg>')
    ),
    true
  );
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg"><html:img xmlns:html="http://www.w3.org/1999/xhtml" srcset="https://evil.test/a.png 2x"/></svg>')
    ),
    true
  );
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg"><xhtml:iframe xmlns:xhtml="http://www.w3.org/1999/xhtml" src="data:text/html,hi"/></svg>')
    ),
    true
  );

  // image-set with safe type("image/svg+xml") passes while external candidate inside image-set fails
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg"><rect style=\'fill:image-set(url("#local") 1x type("image/svg+xml"))\'/></svg>')
    ),
    false
  );
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg"><rect style=\'fill:image-set("https://evil.test/a.svg" 1x type("image/svg+xml"))\'/></svg>')
    ),
    true
  );

  // SMIL values splitting must not break href values on the same animate element
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg"><animate href="https://evil.test/x" values="#foo;#bar"/></svg>')
    ),
    true
  );

  // Fractional inch units (.5in) and duplicate viewBox/xmlns cleanup on root <svg>
  const fracIn = toSvgUrl('<svg width=".5in" height=".5in" viewBox="0 0 100 100"><rect/></svg>');
  const normFrac = decodeURIComponent(normalizeSvgDataUrlIfNeeded(fracIn).split(',')[1]);
  assert.match(normFrac, /\bwidth="1200"/);
  assert.match(normFrac, /\bheight="1200"/);
  assert.equal((normFrac.match(/\bxmlns=/g) ?? []).length, 1);
});

test('v0.15 diagnoseUnsafeSvgDataUrl explains specific rejection causes and returns null on safe assets', () => {
  const toSvgUrl = (svg: string) =>
    `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  assert.equal(diagnoseUnsafeSvgDataUrl('data:image/png;base64,AAAA'), null);
  assert.equal(
    diagnoseUnsafeSvgDataUrl(toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg"><circle cx="10" cy="10" r="5"/></svg>')),
    null
  );
  assert.match(
    diagnoseUnsafeSvgDataUrl(toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')) ?? '',
    /<script>/
  );
  assert.match(
    diagnoseUnsafeSvgDataUrl(toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div>hi</div></foreignObject></svg>')) ?? '',
    /<foreignObject>/
  );
  assert.match(
    diagnoseUnsafeSvgDataUrl(toSvgUrl('<!DOCTYPE svg [<!ENTITY x "1">]><svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>')) ?? '',
    /DOCTYPE/
  );
  assert.match(
    diagnoseUnsafeSvgDataUrl(toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg"><style>@import "https://evil.test/x.css";</style></svg>')) ?? '',
    /@import/
  );
});

test('v0.16 SVG scanner hardens header whitespace, style child tags, escaped quotes outside strings, and keeps >1200..4096px SVGs', () => {
  const toSvgUrl = (svg: string) =>
    `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  // Whitespace in header scheme still recognized and checked
  assert.equal(
    hasExternalSvgReferences('  data: image/svg+xml ; charset=utf-8 , <svg><script>alert(1)</script></svg>'),
    true
  );

  // Child tags inside <style> fail closed
  assert.equal(
    hasExternalSvgReferences(toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg"><style><rect onload="alert(1)"/></style></svg>')),
    true
  );

  // Escaped quote OUTSIDE string must NOT break CSS string tracking to hide url()
  assert.equal(
    hasExternalSvgReferences(toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg"><style>\\" "url(https://evil.test/a.png)" background:url(https://evil.test/b.png)</style></svg>')),
    true
  );

  // Explicit 2000x2000 SVG (<=4096) keeps explicit size without forced downscale to 1200
  const hiRes = toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="2000" viewBox="0 0 2000 2000"><rect width="2000" height="2000"/></svg>');
  const norm = decodeURIComponent(normalizeSvgDataUrlIfNeeded(hiRes).split(',')[1]);
  assert.match(norm, /\bwidth="2000"/);
});

test('v0.17 SVG scanner fails closed on invalid UTF-8 percent runs, CRLF/unquoted CSS bypasses, O(N) image-set, SMIL ;base64, and extreme aspect normalization', () => {
  const toSvgUrl = (svg: string) =>
    `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  // Invalid UTF-8 %FF / %FF%FE fails closed, while literal '%' in width="100%" passes
  assert.equal(hasExternalSvgReferences('data:image/svg+xml,%FF'), true);
  assert.equal(hasExternalSvgReferences('data:image/svg+xml,%FF%FE%3Csvg%3E'), true);
  assert.equal(
    hasExternalSvgReferences('data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="100%"><rect/></svg>'),
    false
  );

  // CRLF-split CSS escape comment and unquoted url(#a/*b) must not bypass detection
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg"><style>rect{background:\\\r\n/* comment */ url(https://evil.test/crlf.png)}</style></svg>')
    ),
    true
  );
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg"><style>rect{fill:url(#a/*b);background:url(https://evil.test/unquoted.png)}</style></svg>')
    ),
    true
  );

  // O(N) performance on 400 image-set(url(#...)) fragments
  const manyImageSets = Array.from({ length: 400 }, (_, i) => `url(#g${i}) 1x`).join(', ');
  const t0 = Date.now();
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl(`<svg xmlns="http://www.w3.org/2000/svg"><rect style="background:image-set(${manyImageSets})"/></svg>`)
    ),
    false
  );
  assert.ok(Date.now() - t0 < 100);

  // SMIL values must split on ';' only (not comma inside data:image/png;base64,...)
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg"><animate attributeName="href" values="#a;data:image/png;base64,AAAA"/></svg>')
    ),
    true
  );

  // Ultra-thin, tiny, and 1e306 dimensions must remain positive and finite after normalization
  const thin = decodeURIComponent(
    normalizeSvgDataUrlIfNeeded(toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg" width="10000" height="1"><rect/></svg>'), 1200).split(',')[1]
  );
  assert.doesNotMatch(thin, /\bheight="0"/);
  assert.doesNotMatch(thin, /viewBox="0 0 0 0"/);

  const huge = decodeURIComponent(
    normalizeSvgDataUrlIfNeeded(toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg" width="1e306" height="1e306"><rect/></svg>'), 1200).split(',')[1]
  );
  assert.doesNotMatch(huge, /Infinity|NaN/);

  // diagnoseUnsafeSvgDataUrl handles whitespace in header consistently with inspectSvgSafety
  const wsUnsafe = '  data: image/svg+xml ; charset=utf-8 , <svg><script>alert(1)</script></svg>';
  assert.equal(hasExternalSvgReferences(wsUnsafe), true);
  assert.ok(diagnoseUnsafeSvgDataUrl(wsUnsafe));
});

test('v0.18 SVG scanner tracks quoted CSS parens, backslash escapes, stray attribute slashes, and leading whitespace normalization', () => {
  const toSvgUrl = (svg: string) =>
    `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  // Quoted parenthesis inside image-set() must not prematurely close call
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg"><rect style="background:image-set(\'a)b\' 1x, url(https://evil.test/x.png))"/></svg>')
    ),
    true
  );

  // Stray slash inside attribute list fails closed instead of terminating tag parsing early
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg"><rect / onload="alert(1)"/></svg>')
    ),
    true
  );

  // Leading whitespace in SVG data header normalizes cleanly
  const wsSvg = '  data: image/svg+xml , <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100"/></svg>';
  const norm = normalizeSvgDataUrlIfNeeded(wsSvg);
  assert.ok(norm.startsWith('data:image/svg+xml;charset=utf-8,'));
});

test('v0.19 SVG scanner blocks escaped-quote + hex-escaped url()/image-set() while allowing benign escaped quotes', () => {
  const toSvgUrl = (svg: string) =>
    `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  // Escaped quote before hex-escaped \75rl(...) must not flip quote parity and mask url()
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl(
        '<svg xmlns="http://www.w3.org/2000/svg"><style>a{content:"\\"";background:\\75rl(https://evil.test/x.png);content:"\\";}</style></svg>'
      )
    ),
    true
  );

  // Odd escaped backslash before closing quote with hex-escaped \75rl(...)
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl(
        '<svg xmlns="http://www.w3.org/2000/svg"><style>a{content:"\\\\";background:\\75rl(https://evil.test/x.png);}</style></svg>'
      )
    ),
    true
  );

  // Hex-escaped \22 quote paired with hex-escaped \69mage-set(...)
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl(
        '<svg xmlns="http://www.w3.org/2000/svg"><style>a{content:"\\22";background:\\69mage-set("https://evil.test/a.png" 1x);content:"\\22";}</style></svg>'
      )
    ),
    true
  );

  // Benign CSS string containing odd escaped quote without external URLs stays safe
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl(
        '<svg xmlns="http://www.w3.org/2000/svg"><style>text::after{content:"say \\"hi\\"";}</style><rect width="10" height="10"/></svg>'
      )
    ),
    false
  );

  // Linear runtime on many backslash escapes
  const t0 = Date.now();
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl(
        `<svg xmlns="http://www.w3.org/2000/svg"><style>${'\\61'.repeat(6000)}</style></svg>`
      )
    ),
    false
  );
  assert.ok(Date.now() - t0 < 200);
});

test('v1.0 SVG scanner hardens CSS bad-string newlines, quote-aware type(), linear comment stripping, data-URI srcset, and header whitespace', () => {
  const toSvgUrl = (svg: string) =>
    `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  // Unescaped newline ends CSS string (<bad-string-token>) so following url() cannot hide inside a string
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl(
        '<svg xmlns="http://www.w3.org/2000/svg"><style>a{content:"unclosed\n;background:url(https://evil.test/x.png);}</style></svg>'
      )
    ),
    true
  );

  // Quote-aware stripCssTypeFunctions keeps external URL outside type("...") detectable
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl(
        '<svg xmlns="http://www.w3.org/2000/svg"><style>a{background:image-set("https://evil.test/x.png" 1x type("image/png)"));}</style></svg>'
      )
    ),
    true
  );

  // Data-URI srcset with internal commas is parsed cleanly without mis-splitting the data URI, while flagging later external candidates
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl(
        '<svg xmlns="http://www.w3.org/2000/svg"><html:img xmlns:html="http://www.w3.org/1999/xhtml" srcset="data:image/svg+xml;utf8,%3Csvg%3E%3C/svg%3E 1x, https://evil.test/y.png 2x"/></svg>'
      )
    ),
    true
  );
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl(
        '<svg xmlns="http://www.w3.org/2000/svg"><html:img xmlns:html="http://www.w3.org/1999/xhtml" srcset="data:image/png;base64,AAAA 1x"/></svg>'
      )
    ),
    false
  );

  // Comma-less data:image/svg+xml header with whitespace stays rejected cleanly by diagnoseUnsafeSvgDataUrl
  assert.ok(
    diagnoseUnsafeSvgDataUrl('data:image/svg+xml ;charset=utf-8 <svg></svg>') !== null
  );

  // Linear runtime on many CSS comments (no quadratic ConsString slicing)
  const c0 = Date.now();
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl(
        `<svg xmlns="http://www.w3.org/2000/svg"><style>${'/*comment*/rect{}'.repeat(2000)}</style></svg>`
      )
    ),
    false
  );
  assert.ok(Date.now() - c0 < 200);
});

test('v1.0.1 SVG scanner catches CSS hex newline/CR/FF escape smuggling while allowing valid colon fragment IDs', () => {
  const toSvgUrl = (svg: string) =>
    `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  // CSS \a / \d / \c escapes inside quotes must stay escaped so they cannot break out of a string literal
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl(
        '<svg xmlns="http://www.w3.org/2000/svg"><style>a{content:"safe\\a url(https://evil.test/x.png)";}</style></svg>'
      )
    ),
    false
  );
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl(
        '<svg xmlns="http://www.w3.org/2000/svg"><style>a{content:"ok";background:url(\\68ttps://evil.test/x.png);}</style></svg>'
      )
    ),
    true
  );

  // Fragment reference with colons inside same document stays valid
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl(
        '<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g:1"><stop offset="0%" stop-color="#000"/></linearGradient></defs><rect fill="url(#g:1)"/></svg>'
      )
    ),
    false
  );
});

test('v1.0.2 SVG scanner blocks DOCTYPE internal-subset xml-stylesheet / PI ]> smuggling, non-ASCII WS URLs, and non-finite maxSide', () => {
  const toSvgUrl = (svg: string) =>
    `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  // <?xml-stylesheet?> inside DOCTYPE internal subset must still fail closed
  const piStylesheetUrl = toSvgUrl(
    '<!DOCTYPE svg [<?xml-stylesheet href="https://evil.test/x.xsl"?>]><svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>'
  );
  assert.equal(hasExternalSvgReferences(piStylesheetUrl), true);
  assert.ok(diagnoseUnsafeSvgDataUrl(piStylesheetUrl) !== null);

  // PI containing "]>" inside DOCTYPE internal subset must not terminate DOCTYPE scan early
  const piCloseSmuggleUrl = toSvgUrl(
    '<!DOCTYPE svg [<?pi a="]>"?><!ENTITY evil SYSTEM "https://evil.test/e">]><svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>'
  );
  assert.equal(hasExternalSvgReferences(piCloseSmuggleUrl), true);
  assert.deepEqual(inspectSvgSafety(piCloseSmuggleUrl), {
    hasExternalRefs: true,
    hasForeignObject: false,
  });

  // Non-ASCII whitespace (NBSP) in data:image/svg+xml header must fail closed
  const nbspHeader = 'data:\u00A0image/svg+xml;charset=utf-8,<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
  assert.equal(hasExternalSvgReferences(nbspHeader), true);
  assert.ok(diagnoseUnsafeSvgDataUrl(nbspHeader) !== null);

  // Non-finite maxSide in normalizeSvgDataUrlIfNeeded degrades safely to a valid SVG URL
  const validSvg = toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="40" height="20"/></svg>');
  const normalizedNaN = normalizeSvgDataUrlIfNeeded(validSvg, Number.NaN);
  const normalizedInf = normalizeSvgDataUrlIfNeeded(validSvg, Number.POSITIVE_INFINITY);
  assert.equal(diagnoseUnsafeSvgDataUrl(normalizedNaN), null);
  assert.equal(diagnoseUnsafeSvgDataUrl(normalizedInf), null);
  assert.match(decodeURIComponent(normalizedNaN.split(',')[1]), /\bwidth="1200"/);
});

test('v1.3.2 C1/H1: SVG scanner blocks CSS hex-escape newline desync, ISO-2022-JP XML prolog, C0 ESC bytes, and normalizes base64 charset', () => {
  const toSvgUrl = (svg: string) =>
    `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  const toB64SvgUrl = (svg: string) =>
    `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;

  // C1: CSS hex escape + newline inside string must not desync comment stripping in <style> or style=""
  const cssHexDesyncStyle = toSvgUrl(
    '<svg xmlns="http://www.w3.org/2000/svg"><style>a{content:"\\41\n/*";}rect{fill:url(https://evil.test/pwn.svg#x);}/* */</style><rect width="10" height="10"/></svg>'
  );
  assert.equal(hasExternalSvgReferences(cssHexDesyncStyle), true);

  const cssHexDesyncInline = toSvgUrl(
    '<svg xmlns="http://www.w3.org/2000/svg"><rect style="content:&quot;\\41&#10;/*&quot;;fill:url(https://evil.test/pwn.svg#x);/* */" width="10" height="10"/></svg>'
  );
  assert.equal(hasExternalSvgReferences(cssHexDesyncInline), true);

  // H1: Non-UTF-8 <?xml encoding="ISO-2022-JP"?> & XML-1.0-illegal C0 ESC (0x1B) must fail closed
  const iso2022Payload =
    '<?xml version="1.0" encoding="ISO-2022-JP"?><svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
  assert.equal(hasExternalSvgReferences(toB64SvgUrl(iso2022Payload)), true);

  const escSmugglePayload =
    '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg">\x1b$B<!--\x1b(B<script>alert(1)</script>--></svg>';
  assert.equal(hasExternalSvgReferences(toB64SvgUrl(escSmugglePayload)), true);
  assert.equal(hasExternalSvgReferences(toSvgUrl(escSmugglePayload)), true);

  // H1: High-res base64 SVG normalized to include explicit charset=utf-8
  const hiResBase64 = toB64SvgUrl(
    '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 100 100"><rect width="100" height="100"/></svg>'
  );
  const normHiRes = normalizeSvgDataUrlIfNeeded(hiResBase64);
  assert.ok(normHiRes.startsWith('data:image/svg+xml;charset=utf-8;base64,'));
});

test('v1.3.3 C1/C2: SVG scanner blocks newline unquoted url() comment desync and var()/env() inside image-set()', () => {
  const toSvgUrl = (svg: string) =>
    `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  // C1: leading and embedded newlines in unquoted url(...) must not trigger /* comment stripping
  const leadingNlUrl = toSvgUrl(
    '<svg xmlns="http://www.w3.org/2000/svg"><style>.a{fill:url(\n#a/*);}.b{filter:url("https://evil.example/taint.svg#f");}.c{content:"*/)" /*"*/;}</style><rect class="b" width="10" height="10"/></svg>'
  );
  assert.equal(hasExternalSvgReferences(leadingNlUrl), true);

  const embeddedNlUrl = toSvgUrl(
    '<svg xmlns="http://www.w3.org/2000/svg"><style>.a{fill:url(#a\n/*);}.b{background:url("https://evil.example/exfil.png");}.c{content:"*/)" /*"*/;}</style><rect class="b" width="10" height="10"/></svg>'
  );
  assert.equal(hasExternalSvgReferences(embeddedNlUrl), true);

  // C2: var(...) and env(...) inside image-set() / -webkit-image-set() must fail closed
  const varImageSet = toSvgUrl(
    '<svg xmlns="http://www.w3.org/2000/svg"><style>svg{--u:"https://evil.example/taint.png";background-image:image-set(var(--u) 1x);}</style><rect width="10" height="10"/></svg>'
  );
  assert.equal(hasExternalSvgReferences(varImageSet), true);

  const envImageSet = toSvgUrl(
    '<svg xmlns="http://www.w3.org/2000/svg"><rect style="background-image:-webkit-image-set(env(--u) 1x)" width="10" height="10"/></svg>'
  );
  assert.equal(hasExternalSvgReferences(envImageSet), true);
});

test('v1.3.4 C1/M3/M4: SVG scanner blocks comment-wrapped nested URLs, background attr refs, SMIL srcset/on*, and preserves MAX_DATA_URL_CHARS cap', () => {
  const toSvgUrl = (svg: string) =>
    `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  // C1: /* ... */ inside CSS string/url tokens is literal data, not a CSS comment
  const nestedUrlInComment = toSvgUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><style><![CDATA[rect{fill:url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'>/*<rect style='fill:url\\(https://evil.com/x.png\\)'/>*/</svg>");}]]></style><rect width="100" height="100"/></svg>`
  );
  assert.equal(hasExternalSvgReferences(nestedUrlInComment), true);
  assert.ok(diagnoseUnsafeSvgDataUrl(nestedUrlInComment) !== null);

  const nestedImageSetInComment = toSvgUrl(
    `<svg xmlns="http://www.w3.org/2000/svg"><rect style="fill:image-set('data:image/svg+xml,<svg xmlns=\\'http://www.w3.org/2000/svg\\'>/*<script>alert\\(1\\)</script>*/</svg>' 1x)"/></svg>`
  );
  assert.equal(hasExternalSvgReferences(nestedImageSetInComment), true);

  // C1: single left-to-right CSS escape decoder must not double-unescape \\75 -> \u
  const doubleUnescapeAttempt = toSvgUrl(
    `<svg xmlns="http://www.w3.org/2000/svg"><style>rect{fill:url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'>/*<rect style='fill:\\5c url\\(https://evil.com/z.png\\)'/>*/</svg>");}</style></svg>`
  );
  assert.equal(hasExternalSvgReferences(doubleUnescapeAttempt), true);

  // M3: background attribute must reject javascript:/file:/ftp:/blob:/relative URLs while allowing safe colors
  for (const unsafeBg of [
    'javascript:alert(1)',
    'file:///etc/passwd',
    'ftp://evil.com/a.png',
    'blob:https://evil.com/1',
    'relative/track.png',
  ]) {
    assert.equal(
      hasExternalSvgReferences(
        toSvgUrl(`<svg xmlns="http://www.w3.org/2000/svg"><body xmlns="http://www.w3.org/1999/xhtml" background="${unsafeBg}"/></svg>`)
      ),
      true,
      `Expected background="${unsafeBg}" to be rejected`
    );
  }
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg"><rect background="#FFF6B3" width="10" height="10"/></svg>')
    ),
    false
  );

  // M3: SMIL animations targeting srcset or on* event handlers must fail closed
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg"><set attributeName="srcset" to="https://evil.com/p.png 1x"/></svg>')
    ),
    true
  );
  assert.equal(
    hasExternalSvgReferences(
      toSvgUrl('<svg xmlns="http://www.w3.org/2000/svg"><set attributeName="onload" to="alert(1)"/></svg>')
    ),
    true
  );

  // M4: normalizeSvgDataUrlIfNeeded must never inflate a <= 17.5M URL past MAX_DATA_URL_CHARS
  const rawPad = 'a'.repeat(13_199_900);
  const largeUnencodedSvg = `data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><!--${rawPad}--></svg>`;
  assert.ok(largeUnencodedSvg.length <= 17_500_000);
  const normalizedLarge = normalizeSvgDataUrlIfNeeded(largeUnencodedSvg);
  assert.ok(normalizedLarge.length <= 17_500_000);
});
