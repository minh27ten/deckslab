import test from 'node:test';
import assert from 'node:assert/strict';
import { INLINE_ICON_KEYS } from './iconLibrary';
import {
  layoutRichText,
  parseMarkup,
  wrapSelectionWithColorMarkup,
  wrapSelectionWithMarkup,
  type TextMeasurer,
} from './markupParser';

const fixedMeasurer: TextMeasurer = {
  measureText: (text, fontSize, bold) => {
    const charWidth = fontSize * (bold ? 0.62 : 0.56);
    return text.length * charWidth;
  },
};

test('parseMarkup tokenizes bold, italic, and inline icons across paragraphs', () => {
  const input = 'Deal 6 {DMG} and **Burn 2** {FIRE}.\n\nDraw *1 card* {DRAW}.';
  const paragraphs = parseMarkup(input);

  assert.equal(paragraphs.length, 3);
  assert.equal(paragraphs[1].tokens.length, 0);

  const p0 = paragraphs[0].tokens;
  assert.ok(p0.some((t) => t.kind === 'icon' && t.icon === 'DMG'));
  assert.ok(p0.some((t) => t.kind === 'icon' && t.icon === 'FIRE'));
  assert.ok(p0.some((t) => t.kind === 'text' && t.text === 'Burn' && t.bold === true));

  const p2 = paragraphs[2].tokens;
  assert.ok(p2.some((t) => t.kind === 'text' && t.text === '1' && t.italic === true));
  assert.ok(p2.some((t) => t.kind === 'icon' && t.icon === 'DRAW'));
});

test('parseMarkup handles bold-italic, nested styles, operators, degenerate stars, and icons', () => {
  const paragraphs = parseMarkup(
    '***Critical*** **Bold *inner* end** **Bold *italic*** 2 ** 3 ** 4 **** ****** {dmg} {unknown}'
  );
  const tokens = paragraphs[0].tokens;

  assert.ok(tokens.some((t) => t.kind === 'text' && t.text === 'Critical' && t.bold && t.italic));
  assert.ok(tokens.some((t) => t.kind === 'text' && t.text === 'Bold' && t.bold && !t.italic));
  assert.ok(tokens.some((t) => t.kind === 'text' && t.text === 'inner' && t.bold && t.italic));
  assert.ok(tokens.some((t) => t.kind === 'text' && t.text === 'end' && t.bold && !t.italic));
  assert.ok(tokens.some((t) => t.kind === 'text' && t.text === 'italic' && t.bold && t.italic));
  assert.ok(tokens.some((t) => t.kind === 'text' && t.text === '**' && !t.bold));
  assert.ok(tokens.some((t) => t.kind === 'text' && t.text === '****' && !t.bold));
  assert.ok(tokens.some((t) => t.kind === 'text' && t.text === '******' && !t.bold));
  assert.ok(tokens.some((t) => t.kind === 'icon' && t.icon === 'DMG'));
  assert.ok(tokens.some((t) => t.kind === 'text' && t.text === '{unknown}'));
});

test('parseMarkup normalizes whitespace-only paragraphs into blank spacers consistently', () => {
  const pEmpty = parseMarkup('Line1\n\nLine2');
  const pSpaces = parseMarkup('Line1\n   \nLine2');
  assert.equal(pEmpty[1].tokens.length, 0);
  assert.equal(pSpaces[1].tokens.length, 0);

  const l1 = layoutRichText(pEmpty, 240, 200, 24, 12, fixedMeasurer);
  const l2 = layoutRichText(pSpaces, 240, 200, 24, 12, fixedMeasurer);
  assert.equal(l1.totalHeight, l2.totalHeight);
  assert.equal(l1.paragraphs[1][0].isSpacer, true);
});

test('layoutRichText keeps short quantifiers and trailing punctuation attached to inline icons', () => {
  const paragraphs = parseMarkup('If Solar, gain 1 {MANA} and draw 1 {DRAW}.');
  const layout = layoutRichText(paragraphs, 240, 140, 20, 12, fixedMeasurer);
  const lines = layout.paragraphs[0];

  for (const line of lines) {
    const first = line.tokens[0];
    assert.ok(first, 'Line should not be empty');
    if (first.kind === 'text') {
      assert.notEqual(first.text, '.');
    }
  }
});

test('layoutRichText wraps consecutive icons and mixed-style words without exceeding maxWidth', () => {
  const icons = Array(20).fill('{DMG}').join('');
  const maxWidth = 180;
  const iconLayout = layoutRichText(parseMarkup(icons), maxWidth, 160, 22, 12, fixedMeasurer);
  const iconLines = iconLayout.paragraphs[0];

  assert.ok(iconLines.length >= 2, 'Consecutive icons should wrap across lines');
  for (const line of iconLines) {
    assert.ok(line.width <= maxWidth + 0.01, `Icon line width ${line.width} > ${maxWidth}`);
  }

  const mixed = 'word1**word2**word3**word4**word5**word6**word7**word8';
  const mixedLayout = layoutRichText(parseMarkup(mixed), maxWidth, 160, 22, 12, fixedMeasurer);
  assert.ok(mixedLayout.paragraphs[0].length >= 2);
  for (const line of mixedLayout.paragraphs[0]) {
    assert.ok(line.width <= maxWidth + 0.01, `Mixed line width ${line.width} > ${maxWidth}`);
  }
});

test('layoutRichText splits long unbroken words and reports horizontal or vertical overflow', () => {
  const paragraphs = parseMarkup(
    'SUPERULTRAHYPERMEGACALIFRAGILISTICEXPIALIDOCIOUS1234567890'
  );
  const maxWidth = 180;
  const layout = layoutRichText(paragraphs, maxWidth, 160, 22, 12, fixedMeasurer);
  const lines = layout.paragraphs[0];

  assert.ok(lines.length >= 2, 'Long unbroken word should split into multiple lines');
  for (const line of lines) {
    assert.ok(
      line.width <= maxWidth + 0.01,
      `Line width ${line.width} exceeded maxWidth ${maxWidth}`
    );
  }

  const extremeText = Array(30).fill('Deal 6 {DMG} and apply **Burn 2** {FIRE}.').join(' ');
  const extremeLayout = layoutRichText(parseMarkup(extremeText), 300, 140, 24, 12, fixedMeasurer);
  assert.equal(extremeLayout.overflowed, true);
});

test('parseMarkup preserves math/dice formulas with intraword * and supports backslash escapes', () => {
  const mathTokens = parseMarkup('Deal 2*3 + 4*5 {DMG} and 2*LVL + 1*STR.')[0].tokens;
  const textJoined = mathTokens
    .filter((t) => t.kind === 'text')
    .map((t) => (t.kind === 'text' ? `${t.italic ? 'I:' : ''}${t.text}` : ''))
    .join(' ');
  assert.equal(textJoined, 'Deal 2*3 + 4*5 and 2*LVL + 1*STR.');

  const escapedTokens = parseMarkup('\\*not italic\\* and \\{DMG\\} and *italic \\*kept\\* end*')[0]
    .tokens;
  assert.ok(escapedTokens.some((t) => t.kind === 'text' && t.text === '*not' && !t.italic));
  assert.ok(escapedTokens.some((t) => t.kind === 'text' && t.text === 'italic*' && !t.italic));
  assert.ok(escapedTokens.some((t) => t.kind === 'text' && t.text === '{DMG}' && !t.italic));
  assert.ok(escapedTokens.some((t) => t.kind === 'text' && t.text === '*kept*' && t.italic));

  const exponentTokens = parseMarkup('Deal 2**3 + 4**5 {DMG} and **2** bold.')[0].tokens;
  assert.ok(exponentTokens.some((t) => t.kind === 'text' && t.text === '2**3' && !t.bold));
  assert.ok(exponentTokens.some((t) => t.kind === 'text' && t.text === '4**5' && !t.bold));
  assert.ok(exponentTokens.some((t) => t.kind === 'text' && t.text === '2' && t.bold));
});

test('layoutRichText splits long grapheme clusters (ZWJ emoji) without breaking mid-cluster', () => {
  const emojiChain = '👨‍👩‍👧‍👦'.repeat(12);
  const layout = layoutRichText(parseMarkup(emojiChain), 80, 200, 16, 12, fixedMeasurer);
  const reassembled = layout.paragraphs[0]
    .flatMap((line) => line.tokens)
    .map((t) => (t.kind === 'text' ? t.text : ''))
    .join('');
  assert.equal(reassembled, emojiChain);
  for (const line of layout.paragraphs[0]) {
    for (const tok of line.tokens) {
      if (tok.kind === 'text') {
        assert.equal(tok.text.includes('\u200d') && tok.text.startsWith('\u200d'), false);
      }
    }
  }
});

test('parseMarkup handles nested bold/italic boundaries starting at the same position', () => {
  const boldInsideItalic = parseMarkup('***a** b*')[0].tokens;
  assert.ok(
    boldInsideItalic.some((t) => t.kind === 'text' && t.text === 'a' && t.bold && t.italic)
  );
  assert.ok(
    boldInsideItalic.some((t) => t.kind === 'text' && t.text === 'b' && !t.bold && t.italic)
  );

  const italicInsideBold = parseMarkup('***a* b**')[0].tokens;
  assert.ok(
    italicInsideBold.some((t) => t.kind === 'text' && t.text === 'a' && t.bold && t.italic)
  );
  assert.ok(
    italicInsideBold.some((t) => t.kind === 'text' && t.text === 'b' && t.bold && !t.italic)
  );
});

test('parseMarkup supports divider rules, bullets, non-greedy adjacent italics, quantifier binding, and CJK punctuation', () => {
  const multi = parseMarkup('Effect line\n---\n- Deal 1000 {DMG}\n• Draw *one* card');
  assert.equal(multi[1].isDivider, true);
  assert.equal(multi[2].isBullet, true);
  assert.equal(multi[3].isBullet, true);

  const adjacentItalic = parseMarkup('*italic*text*more*')[0].tokens;
  assert.equal(
    adjacentItalic.filter((t) => t.kind === 'text' && t.italic).map((t) => (t.kind === 'text' ? t.text : '')).join(''),
    'italic'
  );
  assert.ok(
    adjacentItalic.some((t) => t.kind === 'text' && t.text === 'text*more*' && !t.italic)
  );

  const qLayout = layoutRichText(
    parseMarkup('Apply 1000 {DMG} to {FIRE}'),
    145,
    200,
    20,
    12,
    fixedMeasurer
  );
  const lineTexts = qLayout.paragraphs[0].map((l) =>
    l.tokens.map((t) => (t.kind === 'text' ? t.text : t.kind === 'icon' ? `{${t.icon}}` : ' ')).join('')
  );
  assert.ok(lineTexts.some((txt) => txt.includes('1000 {DMG}')));

  const cjk = layoutRichText(
    parseMarkup('あいうえおかきくけこ。'),
    85,
    200,
    16,
    12,
    fixedMeasurer
  );
  for (const line of cjk.paragraphs[0]) {
    const first = line.tokens[0];
    if (first && first.kind === 'text') {
      assert.equal(first.text.startsWith('。'), false);
    }
  }
});

test('parseMarkup supports all 20 built-in icons and user-registered custom icon keys', () => {
  assert.equal(INLINE_ICON_KEYS.length, 20);
  const allTokens = parseMarkup(INLINE_ICON_KEYS.map((k) => `{${k}}`).join(' '))[0].tokens;
  const parsedIcons = allTokens.filter((t) => t.kind === 'icon');
  assert.equal(parsedIcons.length, 20);
  for (const key of INLINE_ICON_KEYS) {
    assert.ok(parsedIcons.some((t) => t.kind === 'icon' && t.icon === key && !t.isCustom));
  }

  const customSet = new Set(['WIND', 'BOSS']);
  const mixed = parseMarkup('Gain {WIND} or {BOSS}, ignore {UNKNOWN}', customSet)[0].tokens;
  assert.ok(mixed.some((t) => t.kind === 'icon' && t.icon === 'WIND' && t.isCustom === true));
  assert.ok(mixed.some((t) => t.kind === 'icon' && t.icon === 'BOSS' && t.isCustom === true));
  assert.ok(mixed.some((t) => t.kind === 'text' && t.text === '{UNKNOWN}'));
});

test('parseMarkup handles exponents, adjacent italic+bold, CJK italics, NBSP, CR newlines, and hyphen wrapping', () => {
  // 5**2 + 2*x must remain literal math tokens
  const formula = parseMarkup('Roll 5**2 + 2*x dmg')[0].tokens;
  assert.equal(
    formula.map((t) => (t.kind === 'text' ? t.text : t.kind === 'space' ? ' ' : '')).join(''),
    'Roll 5**2 + 2*x dmg'
  );
  assert.ok(formula.every((t) => (t.kind === 'space' || (t.kind === 'text' && !t.bold && !t.italic))));

  // *italic***bold** cleanly separates italic and bold
  const adjacent = parseMarkup('*hi***there**')[0].tokens;
  assert.ok(adjacent.some((t) => t.kind === 'text' && t.text === 'hi' && t.italic && !t.bold));
  assert.ok(adjacent.some((t) => t.kind === 'text' && t.text === 'there' && t.bold && !t.italic));

  // Italic inside CJK text works without requiring ASCII spaces
  const cjkItalic = parseMarkup('攻撃*力*+2')[0].tokens;
  assert.ok(cjkItalic.some((t) => t.kind === 'text' && t.text === '力' && t.italic));

  // Standalone \r and * bullets normalize properly, NBSP preserved inside single line
  const crNormalized = parseMarkup('Title\r* First\u00A0Strike');
  assert.equal(crNormalized.length, 2);
  assert.equal(crNormalized[1].isBullet, true);
  assert.ok(
    crNormalized[1].tokens.some((t) => t.kind === 'text' && t.text.includes('First\u00A0Strike'))
  );

  // Slash/hyphen soft break allows wrapping long hyphenated expressions without overflow
  const hyphenWrapped = layoutRichText(
    parseMarkup('fire-water/earth-wind'),
    95,
    120,
    16,
    12,
    fixedMeasurer
  );
  assert.ok(hyphenWrapped.paragraphs[0].length >= 2);
  assert.equal(hyphenWrapped.overflowed, false);
});

test('parseMarkup protects card-game multiplication after icons/parens/Unicode and handles nested *** inside *italic*', () => {
  const iconMath = parseMarkup('Deal {ATK}*2 + {DEF}*3 and (2+1)*3 + (4+1)*5')[0].tokens;
  const textConcat = iconMath
    .map((t) => (t.kind === 'text' ? (t.italic ? `I(${t.text})` : t.text) : t.kind === 'icon' ? `{${t.icon}}` : ' '))
    .join('');
  assert.equal(textConcat, 'Deal {ATK}*2 + {DEF}*3 and (2+1)*3 + (4+1)*5');

  const uniMath = parseMarkup('Sứ*2 + Thử*3 và 攻撃*2 + 防御*3')[0].tokens;
  const uniText = uniMath
    .map((t) => (t.kind === 'text' ? (t.italic ? `I(${t.text})` : t.text) : ' '))
    .join('');
  assert.equal(uniText, 'Sứ*2 + Thử*3 và 攻撃*2 + 防御*3');

  // CJK italic must still work cleanly
  const cjkItalicStillWorks = parseMarkup('これは*強調*です')[0].tokens;
  assert.ok(cjkItalicStillWorks.some((t) => t.kind === 'text' && t.text === '強調' && t.italic));

  // Nested ***bold*** inside *italic* must preserve outer italic across the full span
  const nested = parseMarkup('*italic ***bold*** end*')[0].tokens;
  assert.ok(nested.some((t) => t.kind === 'text' && t.text === 'italic' && t.italic && !t.bold));
  assert.ok(nested.some((t) => t.kind === 'text' && t.text === 'bold' && t.italic && t.bold));
  assert.ok(nested.some((t) => t.kind === 'text' && t.text === 'end' && t.italic && !t.bold));

  // Inner {ATK}*2 inside *italic* stays literal while enclosing italic still closes cleanly
  const italicWithMult = parseMarkup('*Deal {ATK}*2 dmg*')[0].tokens;
  assert.ok(italicWithMult.some((t) => t.kind === 'icon' && t.icon === 'ATK'));
  assert.ok(italicWithMult.some((t) => t.kind === 'text' && t.text === '*2' && t.italic));
  assert.ok(italicWithMult.some((t) => t.kind === 'text' && t.text === 'dmg' && t.italic));
});

test('v0.12 markupParser protects 2*{ATK}/2*(X+1)/2*[Bonus], unclosed ** in *italic*, ASCII closing punct after CJK, and narrow box layout', () => {
  const mathTokens = parseMarkup('2*{ATK} + 2*(X+1) + 2*[Bonus]')[0].tokens;
  const concat = mathTokens
    .map((t) => (t.kind === 'text' ? (t.italic ? `I(${t.text})` : t.text) : t.kind === 'icon' ? `{${t.icon}}` : ' '))
    .join('');
  assert.equal(concat, '2*{ATK} + 2*(X+1) + 2*[Bonus]');

  const nestedUnclosed = parseMarkup('*italic **bold***')[0].tokens;
  assert.ok(nestedUnclosed.some((t) => t.kind === 'text' && t.text === 'italic' && t.italic && !t.bold));
  assert.ok(nestedUnclosed.some((t) => t.kind === 'text' && t.text === 'bold' && t.italic && t.bold));

  // CJK text followed by ASCII closing parenthesis should wrap cleanly without orphan ')'
  const cjkLayout = layoutRichText(parseMarkup('テスト攻撃力)次の行'), 78, 120, 14, 10, fixedMeasurer);
  assert.ok(cjkLayout.paragraphs[0].length >= 1);
  const secondLineFirst = cjkLayout.paragraphs[0][1]?.tokens[0];
  assert.notEqual(secondLineFirst?.kind === 'text' ? secondLineFirst.text : '', ')');

  // Narrow box down to 8px must still terminate cleanly with finite metrics
  const tiny = layoutRichText(parseMarkup('AB'), 8, 40, 12, 6, fixedMeasurer);
  assert.ok(tiny.paragraphs[0].length >= 1);
  assert.ok(Number.isFinite(tiny.totalHeight));
});

test('v0.13 markupParser protects {ATK}*{DEF}, {ATK}*X, (X+1)*(Y+2), a*(b+c), and backslash bullet/divider escapes', () => {
  const serialize = (input: string) =>
    parseMarkup(input)
      .map((p) =>
        p.isDivider
          ? '---DIV---'
          : (p.isBullet ? '• ' : '') +
            p.tokens
              .map((t) =>
                t.kind === 'text' ? (t.italic ? `I(${t.text})` : t.text) : t.kind === 'icon' ? `{${t.icon}}` : ' '
              )
              .join('')
      )
      .join('\n');

  assert.equal(serialize('{ATK}*{DEF} + {ATK}*X'), '{ATK}*{DEF} + {ATK}*X');
  assert.equal(serialize('(X+1)*(Y+2) + a*(b+c)'), '(X+1)*(Y+2) + a*(b+c)');
  assert.equal(serialize('\\---'), '---');
  assert.equal(serialize('\\- literal hyphen'), '- literal hyphen');
  assert.equal(serialize('*keep \\- dash inside italic*'), 'I(keep) I(-) I(dash) I(inside) I(italic)');
});

test('v0.14 markupParser runs in linear time on unclosed delimiters and handles ****, 2**3, nested ***/**, and CJK/icon wraps', () => {
  const serialize = (input: string) =>
    parseMarkup(input)
      .map((p) =>
        p.isDivider
          ? '---DIV---'
          : (p.isBullet ? '• ' : '') +
            p.tokens
              .map((t) =>
                t.kind === 'text'
                  ? t.bold && t.italic
                    ? `BI(${t.text})`
                    : t.bold
                      ? `B(${t.text})`
                      : t.italic
                        ? `I(${t.text})`
                        : t.text
                  : t.kind === 'icon'
                    ? `{${t.icon}}`
                    : ' '
              )
              .join('')
      )
      .join('\n');

  // Linear-time resilience on 2000+ unclosed emphasis runs (prevents O(N^3) CPU freeze)
  const t0 = Date.now();
  const stress = '** '.repeat(2000) + '* '.repeat(2000) + 'end';
  const parsedStress = parseMarkup(stress);
  assert.ok(parsedStress.length === 1);
  assert.ok(Date.now() - t0 < 250, 'parseMarkup should avoid catastrophic rescanning on unclosed * runs');

  // Quad/long star runs, exponents, and escaped stars stay literal
  assert.equal(serialize('**** divider?'), '**** divider?');
  assert.equal(serialize('2**3 vs 2**LVL'), '2**3 vs 2**LVL');
  assert.equal(serialize('\\**not bold**'), '**not bold**');

  // Nested *** inside **...** and *...*
  assert.equal(serialize('**a ***b*** c**'), 'B(a) BI(b) B(c)');
  assert.equal(serialize('***a** b*'), 'BI(a) I(b)');
  assert.equal(serialize('*Hello (***world***)!*'), 'I(Hello) I(()BI(world)I()!)');
  assert.equal(serialize('*Fire*{FIRE}'), 'I(Fire){FIRE}');
  assert.equal(serialize('2*ATK'), '2*ATK');

  // CJK + inline icon wrapping in narrow bullet boxes does not produce Infinity/NaN or overflow crash
  const cjkLayout = layoutRichText(parseMarkup('- 効果{ATK}発動！テスト'), 64, 120, 12, 8, fixedMeasurer);
  assert.ok(Number.isFinite(cjkLayout.totalHeight));
  assert.ok(cjkLayout.paragraphs[0].length >= 1);
});

test('v0.15 wrapSelectionWithMarkup trims boundary whitespace and enforces maxLength cleanly', () => {
  const res = wrapSelectionWithMarkup('Deal  heavy  damage', 4, 13, '**', 4000);
  assert.equal(res.truncated, false);
  assert.equal(res.text, 'Deal  **heavy**  damage');
  assert.equal(res.text.slice(res.selectionStart, res.selectionEnd), 'heavy');

  const collapsed = wrapSelectionWithMarkup('Deal ', 5, 5, '*', 4000);
  assert.equal(collapsed.truncated, false);
  assert.equal(collapsed.text, 'Deal *text*');
  assert.equal(collapsed.text.slice(collapsed.selectionStart, collapsed.selectionEnd), 'text');

  const blocked = wrapSelectionWithMarkup('12345678', 0, 8, '**', 10);
  assert.equal(blocked.truncated, true);
  assert.equal(blocked.text, '12345678');
});

test('v0.16 markupParser handles **bold***italic*, literal math, CJK brackets, multi-line & toggle wrap', () => {
  const adj = parseMarkup('**bold***italic*')[0].tokens;
  assert.ok(adj.some((t) => t.kind === 'text' && t.text === 'bold' && t.bold && !t.italic));
  assert.ok(adj.some((t) => t.kind === 'text' && t.text === 'italic' && !t.bold && t.italic));

  // Unbalanced quantifier does not freeze (ReDoS guard)
  const t0 = Date.now();
  const stressQuant = '{ATK} ' + 'x'.repeat(2500) + '+';
  const layoutQuant = layoutRichText(parseMarkup(stressQuant), 120, 400, 14, 10, fixedMeasurer);
  assert.ok(layoutQuant.paragraphs[0].length >= 1);
  assert.ok(Date.now() - t0 < 250);

  // Double-click unwrap toggle removes surrounding ** or *
  const unwrapped = wrapSelectionWithMarkup('**bold**', 2, 6, '**', 4000);
  assert.equal(unwrapped.text, 'bold');

  // Multi-line selection wraps each non-empty line independently
  const multiline = wrapSelectionWithMarkup('line1\nline2', 0, 11, '**', 4000);
  assert.equal(multiline.text, '**line1**\n**line2**');
});

test('v0.17 markupParser fixes unclosed ***, CJK/plural icon italic closing, kinsoku wrap, and multi-line/bullet wrapSelection', () => {
  // Unclosed *** must stay literal '***' rather than leaking '**' bold
  const unclosedTriple = parseMarkup('***foo')[0].tokens;
  assert.equal(
    unclosedTriple.map((t) => (t.kind === 'text' ? (t.bold ? `B(${t.text})` : t.italic ? `I(${t.text})` : t.text) : '')).join(''),
    '***foo'
  );

  // *Hot {FIRE}*ダメージ and *{FIRE}*s close italic, while {ATK}*{DEF} and {ATK}*2 stay literal math
  const cjkAfterIcon = parseMarkup('*Hot {FIRE}*ダメージ')[0].tokens;
  assert.equal(cjkAfterIcon.some((t) => t.kind === 'text' && t.text === 'Hot' && t.italic), true);
  assert.equal(cjkAfterIcon.some((t) => t.kind === 'icon' && t.icon === 'FIRE'), true);
  assert.equal(cjkAfterIcon.some((t) => t.kind === 'text' && t.text === 'ダメージ' && !t.italic), true);
  assert.equal(cjkAfterIcon.some((t) => t.kind === 'text' && t.text.includes('*')), false);

  const pluralAfterIcon = parseMarkup('*{FIRE}*s')[0].tokens;
  assert.equal(pluralAfterIcon.some((t) => t.kind === 'icon' && t.icon === 'FIRE'), true);
  assert.equal(pluralAfterIcon.some((t) => t.kind === 'text' && t.text === 's' && !t.italic), true);
  assert.equal(pluralAfterIcon.some((t) => t.kind === 'text' && t.text.includes('*')), false);

  const multIcon = parseMarkup('{ATK}*{DEF} + {ATK}*2')[0].tokens;
  assert.equal(multIcon.some((t) => t.kind === 'text' && t.italic), false);

  // CJK kinsoku keeps closing quote attached to bold run, and repeated '(' wraps quickly
  const quoteLayout = layoutRichText(parseMarkup('テスト「**炎**」次'), 95, 120, 14, 10, fixedMeasurer);
  assert.ok(quoteLayout.paragraphs[0].length >= 1);
  for (let i = 1; i < quoteLayout.paragraphs[0].length; i++) {
    const firstTok = quoteLayout.paragraphs[0][i].tokens[0];
    if (firstTok?.kind === 'text') {
      assert.notEqual(firstTok.text.charAt(0), '」');
    }
  }

  const t0 = Date.now();
  const parensLayout = layoutRichText(parseMarkup('('.repeat(80) + 'X'), 90, 200, 14, 10, fixedMeasurer);
  assert.ok(parensLayout.paragraphs[0].length >= 1);
  assert.ok(Date.now() - t0 < 100);

  // Multi-line toggle-off, bullet/divider preservation, and marker-inclusive single-line unwrap
  const multiToggleOff = wrapSelectionWithMarkup('**line1**\n**line2**', 0, 19, '**', 4000);
  assert.equal(multiToggleOff.text, 'line1\nline2');

  const withBulletAndRule = wrapSelectionWithMarkup('- bullet item\n---\nplain', 0, 23, '**', 4000);
  assert.equal(withBulletAndRule.text, '- **bullet item**\n---\n**plain**');

  const inclusiveUnwrap = wrapSelectionWithMarkup('**bold**', 0, 8, '**', 4000);
  assert.equal(inclusiveUnwrap.text, 'bold');
});

test('v0.18 markupParser leaves single-line --- untouched, preserves single-line bullet prefix, and guards **** star runs', () => {
  const singleRule = wrapSelectionWithMarkup('---', 0, 3, '**', 4000);
  assert.equal(singleRule.text, '---');

  const singleBullet = wrapSelectionWithMarkup('- hit target', 0, 12, '**', 4000);
  assert.equal(singleBullet.text, '- **hit target**');
  assert.equal(singleBullet.text.slice(singleBullet.selectionStart, singleBullet.selectionEnd), 'hit target');

  const fourStars = wrapSelectionWithMarkup('****bold****', 4, 8, '**', 4000);
  assert.equal(fourStars.text, '******bold******');

  const tripleStars = wrapSelectionWithMarkup('***bold***', 3, 7, '**', 4000);
  assert.equal(tripleStars.text, '*bold*');
});

test('v0.19 markupParser avoids corrupting ***a*** and ***b*** and ignores escaped leading *', () => {
  // Two separate bold-italic spans must not be treated as one italic-wrapped span
  const twoTriple = wrapSelectionWithMarkup('***a*** and ***b***', 0, 19, '*', 4000);
  assert.notEqual(twoTriple.text, '**a*** and ***b**');
  assert.equal(twoTriple.text, '***a** and **b***');

  // Escaped leading \* must not unwrap to bare \foo
  const escapedStar = wrapSelectionWithMarkup('\\*foo*', 2, 5, '*', 4000);
  assert.notEqual(escapedStar.text, '\\foo');
  assert.equal(escapedStar.text, '\\**foo**');

  // Single bold-italic span ***hello*** still cleanly unwraps outer * to **hello**
  const unwrapTripleItalic = wrapSelectionWithMarkup('***hello***', 0, 11, '*', 4000);
  assert.equal(unwrapTripleItalic.text, '**hello**');
});

test('v1.0 markupParser handles *** + *italic*, arithmetic 2*3, **** bold guard, bullets, and bracket wrap units', () => {
  // Skipping ***bold*** must not suppress genuine closing * on a later italic span
  const mixed = parseMarkup('***bold*** and *italics*')[0].tokens.filter((t) => t.kind === 'text');
  assert.equal(mixed.find((t) => t.text === 'bold')?.bold, true);
  assert.equal(mixed.find((t) => t.text === 'bold')?.italic, true);
  assert.equal(mixed.find((t) => t.text === 'italics')?.italic, true);

  // Arithmetic 2*3 must not be stolen as a closing italic delimiter
  const mult = parseMarkup('*note* 2*3')[0].tokens.filter((t) => t.kind === 'text');
  assert.equal(mult.find((t) => t.text === 'note')?.italic, true);
  assert.ok(mult.some((t) => t.text === '2*3' && !t.italic));

  // wrapSelectionWithMarkup preserves **** quadruple stars and requires line-start/end on bullets/rules
  const fourStar = wrapSelectionWithMarkup('****hi****', 0, 10, '*', 4000);
  assert.equal(fourStar.text, '*****hi*****');

  const inlineHyphen = wrapSelectionWithMarkup('foo --- bar', 0, 11, '**', 4000);
  assert.equal(inlineHyphen.text, '**foo --- bar**');

  // Kinsoku opening bracket stays attached to following long word/token instead of stranding at line end
  const laid = layoutRichText(
    parseMarkup('Start 【LONGTOKEN】'),
    70,
    200,
    12,
    10,
    fixedMeasurer
  );
  assert.ok(laid.paragraphs[0].length >= 1);
  for (const line of laid.paragraphs[0]) {
    const firstNonWs = line.tokens.find((t) => t.kind === 'text' && t.text.trim() !== '');
    if (firstNonWs?.kind === 'text') {
      assert.notEqual(firstNonWs.text.trim(), '】');
    }
  }
});

test('v1.0.2 markupParser runs linearly on pathological *** runs and ignores literal multiplication in wrapSelectionWithMarkup', () => {
  const t0 = Date.now();
  const parsed = parseMarkup('***a '.repeat(400));
  assert.ok(parsed.length === 1);
  assert.ok(Date.now() - t0 < 150);

  // Toggling italic around text containing multiplication 2*3 must wrap instead of deleting 2*3's *
  const multWrap = wrapSelectionWithMarkup('Deal 2*3 damage', 5, 15, '*', 4000);
  assert.equal(multWrap.text, 'Deal *2*3 damage*');

  // Bullet-prefixed line keeps bullet outside wrapped *italic* span rather than corrupting outer *
  const bulleted = wrapSelectionWithMarkup('- *buffed* ally', 0, 15, '*', 4000);
  assert.equal(bulleted.text, '- *buffed ally*');
});

test('v1.2 markupParser supports inline [#RGB], [#RRGGBB], [color=#HEX], named color tags, nested bold/italic, escapes, and wrapSelectionWithColorMarkup', () => {
  const shortHex = parseMarkup('[#F0A]**Burn**[/] and [color=#2563EB]*Frost*[/color]')[0].tokens.filter(
    (t) => t.kind === 'text'
  );
  assert.equal(shortHex.find((t) => t.text === 'Burn')?.color, '#FF00AA');
  assert.equal(shortHex.find((t) => t.text === 'Burn')?.bold, true);
  assert.equal(shortHex.find((t) => t.text === 'Frost')?.color, '#2563EB');
  assert.equal(shortHex.find((t) => t.text === 'Frost')?.italic, true);
  assert.equal(shortHex.find((t) => t.text === 'and')?.color, undefined);

  const named = parseMarkup('[red]3 DMG[/red] then [accent]Heal[/]')[0].tokens.filter(
    (t) => t.kind === 'text'
  );
  assert.equal(named.find((t) => t.text === 'DMG')?.color, '#DC2626');
  assert.equal(named.find((t) => t.text === 'Heal')?.color, 'accent');

  // Escaped \[#FF0000] renders literally instead of opening a color tag
  const escaped = parseMarkup('Cost \\[#FF0000] here')[0].tokens.filter((t) => t.kind === 'text');
  assert.equal(escaped.some((t) => t.color), false);
  assert.ok(escaped.some((t) => t.text === '[#FF0000]'));

  // Unclosed tag recovers literally
  const unclosed = parseMarkup('Unclosed [#FF0000 tag')[0].tokens.filter((t) => t.kind === 'text');
  assert.equal(unclosed.some((t) => t.color), false);

  const wrapped = wrapSelectionWithColorMarkup('Deal 3 damage', 5, 6, '#FF2E93', 4000);
  assert.equal(wrapped.text, 'Deal [#FF2E93]3[/] damage');
  assert.equal(wrapped.text.slice(wrapped.selectionStart, wrapped.selectionEnd), '3');

  const inserted = wrapSelectionWithColorMarkup('Hello', 5, 5, 'accent', 4000);
  assert.equal(inserted.text, 'Hello[accent]text[/]');
});

test('v1.3.2 H6/H7: unclosed color tag preserves subsequent spans in O(N) & selection wrappers protect multi-span/named close tags', () => {
  // H6: unclosed [red] must not poison subsequent [blue]b[/]
  const parsed = parseMarkup('[red]a [blue]b[/]')[0].tokens.filter((t) => t.kind === 'text');
  assert.equal(parsed.some((t) => t.text === 'b' && t.color === '#2563EB'), true);
  assert.equal(parsed.some((t) => t.text.includes('[red]') && !t.color), true);

  // H6: O(N) runtime on pathological unclosed tags
  const t0 = Date.now();
  const stress = parseMarkup('[red]'.repeat(2000) + 'end[/]');
  assert.ok(stress.length === 1);
  assert.ok(Date.now() - t0 < 150);

  // H5/H7: multi-span ** merges cleanly without literal **** & [red] selections do not strip outer delimiters
  const multiBold = wrapSelectionWithMarkup('**foo** and **bar**', 2, 17, '**', 4000);
  assert.equal(multiBold.text, '**foo and bar**');

  const multiColor = wrapSelectionWithColorMarkup('[red]foo[/] and [red]bar[/]', 5, 24, 'red', 4000);
  assert.equal(multiColor.text, '[red][red]foo[/] and [red]bar[/][/]');

  // H7: named close tag [/red] & escaped backslash before leading whitespace
  const namedUnwrap = wrapSelectionWithColorMarkup('[red]hello[/red]', 0, 16, 'red', 4000);
  assert.equal(namedUnwrap.text, 'hello');

  const escapedSpaceUnwrap = wrapSelectionWithColorMarkup('\\ [red]foo[/]', 1, 13, 'red', 4000);
  assert.equal(escapedSpaceUnwrap.text, '\\ foo');
});

test('v1.3.3 H5: wrapSelectionWithMarkup merges multi-span bold/italic without literal **** corruption', () => {
  const mergedBold = wrapSelectionWithMarkup('**Hello** **World**', 0, 19, '**', 4000);
  assert.equal(mergedBold.text, '**Hello World**');
  const boldParagraphTokens = parseMarkup(mergedBold.text)[0].tokens;
  const boldTokens = boldParagraphTokens.filter((t) => t.kind === 'text');
  assert.equal(boldTokens.every((t) => t.bold), true);
  assert.deepEqual(
    boldTokens.map((t) => t.text),
    ['Hello', 'World']
  );
  assert.equal(boldParagraphTokens.some((t) => t.kind === 'space'), true);

  const mergedItalic = wrapSelectionWithMarkup('*Hello* *World*', 0, 15, '*', 4000);
  assert.equal(mergedItalic.text, '*Hello World*');
  const italicParagraphTokens = parseMarkup(mergedItalic.text)[0].tokens;
  const italicTokens = italicParagraphTokens.filter((t) => t.kind === 'text');
  assert.equal(italicTokens.every((t) => t.italic && !t.bold), true);
  assert.deepEqual(
    italicTokens.map((t) => t.text),
    ['Hello', 'World']
  );

  const partialBold = wrapSelectionWithMarkup('Hello **World**', 0, 15, '**', 4000);
  assert.equal(partialBold.text, '**Hello World**');
});

test('v1.3.4 Batch 2 markupParser: fixes selection hygiene, O(N) unclosed tokens, mixed *** closes, and carried-prefix splitLongTextToken width', () => {
  // H6/M15: multi-line bold strips internal markers; bullet empty-after-strip falls back; [color=...] tag normalizes
  const multiMixed = wrapSelectionWithMarkup('foo **bar**\nbaz', 0, 15, '**', 4000);
  assert.equal(multiMixed.text, '**foo bar**\n**baz**');

  const bulletOnlyMarker = wrapSelectionWithMarkup('- ****', 0, 6, '**', 4000);
  assert.ok(bulletOnlyMarker.text.length > 0);

  const normalizedColorAttr = wrapSelectionWithColorMarkup('DMG', 0, 3, ' [color=#f0a] ', 4000);
  assert.equal(normalizedColorAttr.text, '[#FF00AA]DMG[/]');

  const unwrapWithFiveStars = wrapSelectionWithMarkup('*hello ***** world*', 0, 19, '*', 4000);
  assert.equal(unwrapWithFiveStars.text, 'hello ***** world');

  // M9: O(N) runtime on pathological unclosed '{' and '[' sequences & deeply nested color tags
  const t0 = Date.now();
  const nastyUnclosed = parseMarkup('{'.repeat(3000) + '['.repeat(3000) + '[red]'.repeat(50) + 'end' + '[/]'.repeat(50));
  assert.equal(nastyUnclosed.length, 1);
  assert.ok(Date.now() - t0 < 200);

  // H8/L6: escaped \* inside *italic* and nested **bold *italic*** collision resolution
  const escapedStarInItalic = parseMarkup('*a \\*b*')[0].tokens.filter((t) => t.kind === 'text');
  assert.ok(escapedStarInItalic.every((t) => t.italic && !t.bold));
  assert.ok(escapedStarInItalic.some((t) => t.text === '*b'));

  const boldWithNestedItalic = parseMarkup('**bold *italic***')[0].tokens.filter((t) => t.kind === 'text');
  assert.equal(boldWithNestedItalic.find((t) => t.text === 'bold')?.italic, false);
  assert.equal(boldWithNestedItalic.find((t) => t.text === 'italic')?.bold, true);
  assert.equal(boldWithNestedItalic.find((t) => t.text === 'italic')?.italic, true);

  // L7: carried CJK prefix only narrows first chunk of splitLongTextToken, leaving subsequent chunks full maxWidth
  const tightMeasurer = { measureText: (text: string, fontSize: number) => text.length * fontSize * 0.6 };
  const laid = layoutRichText(parseMarkup('「' + 'A'.repeat(25)), 120, 400, 14, 14, tightMeasurer);
  assert.ok(laid.paragraphs[0].length >= 2);
  const firstW = laid.paragraphs[0][0].width;
  const secondW = laid.paragraphs[0][1].width;
  assert.ok(secondW <= 120 + 0.5 && firstW <= 120 + 0.5);
});
