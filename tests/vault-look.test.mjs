/**
 * Legacy Vault's own look, held from the stylesheets themselves
 * (`app/globals.css`, "Legacy Vault's own look", and `app/tokens.css`), with
 * no browser and no network.
 *
 * This store app ships its own `tokens.css`: the quiet room. Tellop replaces
 * that file whole when a person changes the look, so the page's own rules must
 * read well in any look, not only in the one the app starts with.
 *
 * Held here:
 *  - `tokens.css` keeps the kit's names in the kit's order, in both halves,
 *    each colour as six digits; the light half is the one the app starts in;
 *  - every place where the page's own rules put words on a ground reads at
 *    4.5 to 1 or better, and the dial's arc and its two marks can be seen
 *    (3 to 1 or better): in the app's light look, in its dark half, and in a
 *    look whose main colour takes dark words;
 *  - the page's words come in two sizes, and a fact's value is never left
 *    alone on a second line;
 *  - no rule of the page writes words in the main colour or in a mark's
 *    colour, or sets words on a mixed colour: words sit only on a pair the
 *    look promises;
 *  - the look has no shadow, and still gives the kit's focus rings a real
 *    layer to draw with;
 *  - the dial moves once and stops for a person who asks for less motion, and
 *    nothing on the page loops or is drawn in capitals.
 *
 * `color-mix(in oklab, ...)` is worked out here as a browser does it: both
 * colours taken to OKLab, mixed there by the share given, and brought back.
 */

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

const sheet = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
const tokens = readFileSync(new URL('../app/tokens.css', import.meta.url), 'utf8');

/* ------------------------------------------------------------------------ */
/* Reading the stylesheets                                                  */
/* ------------------------------------------------------------------------ */

/** What one top-level rule of `tokens.css` sets: each name with its value, in the order written. */
function ruleOf(css, selector) {
  const literal = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const found = new RegExp(`(?:^|\\n)${literal} \\{\\n([^}]*)\\}`).exec(css);
  assert.notEqual(found, null, `the stylesheet has no rule for ${selector}`);
  const values = new Map();
  for (const [, name, value] of found[1].matchAll(/^\s*([\w-]+):\s*([^;]+);/gm)) values.set(name, value.trim());
  return values;
}

/** The page's own rules: everything from "Legacy Vault's own look" to the end of the sheet, without its notes. */
const OWN_FROM = sheet.indexOf('Legacy Vault\'s own look');
assert.ok(OWN_FROM > 0, 'the page’s own rules were not found');
const ownSheet = sheet.slice(OWN_FROM).replace(/^[^]*?\*\//, '').replace(/\/\*[^]*?\*\//g, '');

/**
 * Every rule of the page's own, whatever it is wrapped in: each selector with
 * what is set for it, a later rule for the same selector adding to an earlier.
 */
const OWN = new Map();
for (const [, selectors, body] of ownSheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  for (const selector of selectors.split(',').map((part) => part.trim())) {
    const values = OWN.get(selector) ?? new Map();
    for (const [, name, value] of body.matchAll(/^\s*([\w-]+):\s*([^;]+);/gm)) values.set(name, value.trim());
    OWN.set(selector, values);
  }
}

/** What the page's own rules set for one selector and one property. */
function declared(selector, property) {
  const value = OWN.get(selector)?.get(property);
  assert.notEqual(value, undefined, `${selector} sets no ${property}`);
  return value;
}

/* ------------------------------------------------------------------------ */
/* Colours                                                                  */
/* ------------------------------------------------------------------------ */

const toLinear = (part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4);

function hexToLinear(hex) {
  const found = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  assert.notEqual(found, null, `${hex} is not a six-digit colour`);
  return found.slice(1).map((pair) => toLinear(Number.parseInt(pair, 16) / 255));
}

function linearToOklab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToLinear([lightness, a, b]) {
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((part) => Math.min(1, Math.max(0, part)));
}

/** The parts of `text` between its top-level commas. */
function partsOf(text) {
  const parts = [];
  let depth = 0;
  let from = 0;
  for (let at = 0; at < text.length; at += 1) {
    if (text[at] === '(') depth += 1;
    if (text[at] === ')') depth -= 1;
    if (text[at] === ',' && depth === 0) {
      parts.push(text.slice(from, at).trim());
      from = at + 1;
    }
  }
  parts.push(text.slice(from).trim());
  return parts;
}

/**
 * A colour as the stylesheet writes it, worked out in linear light: a
 * six-digit colour, a name (`var(--card)`), or a mix of two of these.
 * `names` is every name in reach: the look's values and the page's own mixes.
 */
function colourOf(text, names) {
  const value = text.trim();
  if (value.startsWith('#')) return hexToLinear(value);
  const name = /^var\((--[\w-]+)\)$/.exec(value);
  if (name !== null) {
    assert.ok(names.has(name[1]), `${name[1]} has no value`);
    return colourOf(names.get(name[1]), names);
  }
  const mix = /^color-mix\((.*)\)$/s.exec(value);
  assert.notEqual(mix, null, `${value} is not a colour this file can work out`);
  const [space, first, second] = partsOf(mix[1]);
  assert.equal(space, 'in oklab');
  const share = /^(.*\S)\s+([0-9.]+)%$/s.exec(first);
  assert.notEqual(share, null, `${first} gives no share`);
  const part = Number(share[2]) / 100;
  const one = linearToOklab(colourOf(share[1], names));
  const other = linearToOklab(colourOf(second, names));
  return oklabToLinear(one.map((axis, at) => axis * part + other[at] * (1 - part)));
}

const brightness = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** How well `words` read on `surface`, as the usual ratio from 1 (not at all) to 21. */
function contrast(words, surface) {
  const [lighter, darker] = [brightness(words), brightness(surface)].sort((one, other) => other - one);
  return (lighter + 0.05) / (darker + 0.05);
}

/* ------------------------------------------------------------------------ */
/* The looks, and the pairs                                                 */
/* ------------------------------------------------------------------------ */

const LIGHT = ruleOf(tokens, ':root');
const DARK = new Map([...LIGHT, ...ruleOf(tokens, '.dark')]);
/** A look as a person may choose it: a main colour that takes dark words. */
const DARK_WORDS_ON_MAIN = new Map([...LIGHT, ['--primary', '#a8720a'], ['--primary-foreground', '#111111'], ['--ring', '#a8720a']]);

const LOOKS = [
  ['the app’s light look', LIGHT],
  ['the app’s dark half', DARK],
  ['a look whose main colour takes dark words', DARK_WORDS_ON_MAIN],
];

/** Every name in reach on the vault's page: the look's values, then the page's own. */
const namesIn = (look) => new Map([...look, ...OWN.get('.vault-page')]);

/** Each place where the page's own rules put words on a ground: what it is, the words' colour, the ground's colour. */
const WORDS = [
  ['the page’s words', declared('.vault-page', 'color'), declared('.vault-page', 'background')],
  ['the quiet line of the masthead', declared('.vault-about', 'color'), declared('.vault-page', 'background')],
  ['what it shows about Stellar', declared('.vault-how-lead', 'color'), declared('.vault-page', 'background')],
  ['a step’s number', declared('.vault-steps li::before', 'color'), declared('.vault-page', 'background')],
  ['a card’s words', 'var(--card-foreground)', 'var(--card)'],
  ['a quiet note on a card', declared('.vault-note', 'color'), 'var(--card)'],
  ['the dial’s unit', declared('.vault-dial-unit', 'color'), 'var(--card)'],
  ['the name of what the vault holds', declared('.vault-balance-label', 'color'), 'var(--card)'],
  ['the unit beside what the vault holds', declared('.vault-balance-unit', 'color'), 'var(--card)'],
  ['the unit beside a field', declared('.vault-change-unit', 'color'), 'var(--card)'],
  ['a fact’s name', declared('.vault-facts dt', 'color'), 'var(--card)'],
  ['a refusal on a card', declared('.vault-line-alert', 'color'), 'var(--card)'],
  ['an address in full', declared('.vault-address', 'color'), declared('.vault-address', 'background')],
  ['words on the filled button', 'var(--primary-foreground)', 'var(--primary)'],
];

/** Each shape of the page's own that a person must see: what it is, its colour, the ground's colour. */
const SHAPES = [
  ['the dial’s arc', declared('.vault-dial-passed', 'stroke'), 'var(--card)'],
  ['the amber dot on the dial', declared('.vault-dial-here', 'fill'), 'var(--card)'],
  ['the amber dot beside its fact', declared('.vault-mark-here', 'background'), 'var(--card)'],
  ['the heir’s mark on the dial', declared('.vault-dial-heir', 'stroke'), declared('.vault-dial-heir', 'fill')],
  ['the heir’s mark on the dial, filled', declared('.vault-dial-heir-come', 'fill'), 'var(--card)'],
  ['the heir’s mark beside its fact', declared('.vault-mark-heir', 'border').replace(/^2px solid /, ''), 'var(--card)'],
  ['the heir’s mark beside its fact, filled', declared('.vault-mark-heir-come', 'background'), 'var(--card)'],
  ['the ring around the dot on “I am here”', declared('.vault-press-here::before', 'outline').replace(/^2px solid /, ''), 'var(--primary)'],
  ['the done mark', declared('.vault-line-done svg', 'color'), 'var(--card)'],
  ['the mark in a still dial', declared('.vault-page .vault-dial-icon', 'color'), 'var(--card)'],
  ['the badge’s dot', declared('.vault-opening-badge::before', 'background'), declared('.vault-page', 'background')],
];

/** The least that words need to read well, and the least a shape needs to be seen. */
const WORDS_NEED = 4.5;
const SHAPES_NEED = 3;

const rounded = (ratio) => Math.round(ratio * 10) / 10;

test('mixing in OKLab gives what a browser gives, and the ratio is the usual one', () => {
  const names = new Map([['--ink', '#000000'], ['--paper', '#ffffff']]);
  assert.equal(rounded(contrast(colourOf('var(--ink)', names), colourOf('var(--paper)', names))), 21);
  assert.equal(rounded(contrast(colourOf('#777777', names), colourOf('#ffffff', names))), 4.5);
  // All of one colour, or none of it, is that colour or the other.
  assert.deepEqual(colourOf('color-mix(in oklab, var(--ink) 100%, var(--paper))', names).map(rounded), [0, 0, 0]);
  assert.deepEqual(colourOf('color-mix(in oklab, var(--ink) 0%, var(--paper))', names).map(rounded), [1, 1, 1]);
  // Half black and half white in OKLab is the middle grey a browser draws as #636363.
  const middle = colourOf('color-mix(in oklab, var(--ink) 50%, color-mix(in oklab, var(--paper) 100%, var(--ink)))', names);
  assert.deepEqual(middle.map((part) => Math.round(part * 1000) / 1000), hexToLinear('#636363').map((part) => Math.round(part * 1000) / 1000));
});

for (const [name, look] of LOOKS) {
  test(`${name}: the page’s words read on their grounds, and the dial’s arc and its amber dot can be seen`, () => {
    const names = namesIn(look);
    for (const [what, words, ground] of WORDS) {
      const ratio = contrast(colourOf(words, names), colourOf(ground, names));
      assert.ok(ratio >= WORDS_NEED, `${what}: ${rounded(ratio)} to 1 is below ${WORDS_NEED}`);
    }
    for (const [what, shape, ground] of SHAPES) {
      const ratio = contrast(colourOf(shape, names), colourOf(ground, names));
      assert.ok(ratio >= SHAPES_NEED, `${what}: ${rounded(ratio)} to 1 is below ${SHAPES_NEED}`);
    }
    // The dial's track is a quiet line, and still at least as plain as a hairline on a card.
    const track = contrast(colourOf(declared('.vault-dial-track', 'stroke'), names), colourOf('var(--card)', names));
    assert.ok(track >= contrast(colourOf('var(--border)', names), colourOf('var(--card)', names)), `the track: ${rounded(track)} to 1`);
  });
}

test('words sit only on a pair the look promises: never in the main colour, never in a mark’s colour, never on a mix', () => {
  /** The colours the page's own rules may write words in: the ink, the quiet ink, a refusal, and the address block's own. */
  const FOR_WORDS = new Set(['var(--foreground)', 'var(--muted-foreground)', 'var(--destructive)', 'var(--secondary-foreground)']);
  /** The colours kept for shapes: the main colour and the marks. */
  const FOR_SHAPES = /^var\(--(?:primary|chart-[1-5])\)$/;
  /** Where a shape's colour may be written: a mark drawn by the stylesheet, an icon, a part of the dial, a line. */
  const SHAPE_PLACES = /(?:::before|::after| svg|-icon|-mark-\w+|\.vault-dial-\w+)$/;
  let seen = 0;
  for (const [selector, values] of OWN) {
    const words = values.get('color');
    const ground = values.get('background') ?? values.get('background-color');
    if (words !== undefined) {
      seen += 1;
      if (!FOR_WORDS.has(words)) {
        assert.match(words, FOR_SHAPES, `${selector} writes words in ${words}`);
        assert.match(selector, SHAPE_PLACES, `${selector} is not a shape, and is drawn in ${words}`);
      }
    }
    if (ground !== undefined) {
      // A ground is one of the look's own names, never a mix that nobody checked words on.
      assert.match(ground, /^var\(--[a-z0-9-]+\)$/, `${selector} has the ground ${ground}`);
      if (words !== undefined) {
        const partner = ground === 'var(--background)' ? 'var(--foreground)' : ground.replace(/\)$/, '-foreground)');
        assert.equal(words, partner, `${selector} puts ${words} on ${ground}`);
      }
    }
    for (const [property, value] of values) {
      // The page's own mixes and lines are lines only.
      if (/--vault-(?:track|line)/.test(value) && !property.startsWith('--')) {
        assert.match(property, /^(?:stroke|border(?:-top|-bottom|-color)?|text-decoration-color)$/, `${selector} uses ${value} for ${property}`);
      }
      // Fills and strokes are shapes, in one of the look's names.
      if (property === 'fill' || property === 'stroke') assert.match(value, /^(?:none|var\(--[a-z0-9-]+\))$/, `${selector} ${property}`);
    }
  }
  assert.ok(seen > 10, `only ${seen} rules that set words were found, so the search is broken`);
  // The one mix is the dial's track, and it is made of the look's own names.
  const mixes = [...OWN.get('.vault-page')].filter(([, value]) => value.includes('color-mix'));
  assert.deepEqual(mixes.map(([name]) => name), ['--vault-track']);
  assert.doesNotMatch(mixes[0][1], /--primary|#/);
  // No colour, corner or font family is written here by hand.
  assert.doesNotMatch(ownSheet, /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/i);
  for (const [selector, values] of OWN) {
    for (const [property, value] of values) {
      if (property === 'border-radius') assert.match(value, /^var\(--radius(?:-[a-z0-9]+)?\)$/, selector);
      if (property === 'font-family') assert.match(value, /^var\(--font-(?:display|body)\)$/, selector);
      if (property === 'box-shadow') assert.equal(value, 'none', selector);
    }
  }
});

test('the page’s words come in two sizes: the page’s own, and one small size with a name', () => {
  // A size written in rem is a heading's or a figure's, well above the size of words; the one exception is the page's own size.
  const SMALL = 'var(--vault-small)';
  const small = Number.parseFloat(declared('.vault-page', '--vault-small'));
  const words = Number.parseFloat(declared('.vault-page', 'font-size'));
  assert.ok(small < words && small >= 0.875, `the small size is ${small}rem beside ${words}rem`);
  let named = 0;
  for (const [selector, values] of OWN) {
    const size = values.get('font-size');
    if (size === undefined || selector === '.vault-page') continue;
    if (size === SMALL) {
      named += 1;
      continue;
    }
    // The page's own size comes by itself or is asked for by name; a size that follows the screen is the name's, the lede's or the amount's.
    if (size === 'inherit' || size.startsWith('clamp(')) continue;
    // The unit beside the amount is a share of the figure it stands beside.
    if (selector === '.vault-balance-unit') {
      assert.match(size, /^0\.\d+em$/, selector);
      continue;
    }
    const rem = /^([0-9.]+)rem$/.exec(size);
    assert.notEqual(rem, null, `${selector} sets the size ${size}`);
    assert.ok(Number(rem[1]) >= 1.2, `${selector} sets words at ${size}: a third size of words`);
  }
  assert.ok(named >= 8, `only ${named} rules use the small size, so the search is broken`);
});

test('a fact’s value stays whole beside its name, and a day and a time stand under their name', () => {
  const row = OWN.get('.vault-facts > div');
  // The row never wraps, so a value cannot drop alone under a long name: the name wraps, and at least 1rem stays between them.
  assert.equal(row.has('flex-wrap'), false);
  assert.match(declared('.vault-facts > div', 'gap'), /^\S+ 1rem$/);
  assert.equal(declared('.vault-facts dd', 'flex'), 'none');
  assert.equal(declared('.vault-facts dt', 'min-width'), '0');
  // A moment is too long to stand beside its name on a phone: it stands under the name's own words, read from the left.
  assert.equal(declared('.vault-facts > .vault-fact-moment', 'flex-direction'), 'column');
  assert.equal(declared('.vault-fact-moment dd', 'text-align'), 'start');
  assert.equal(declared('.vault-fact-moment dd', 'padding-inline-start'), 'var(--vault-mark)');
  assert.match(declared('.vault-mark', 'margin-inline-end'), /^calc\(var\(--vault-mark\) - /);
});

/** The names `tokens.css` must give, in the kit's own order. */
const NAMES = [
  '--background', '--foreground', '--card', '--card-foreground', '--popover', '--popover-foreground', '--primary', '--primary-foreground',
  '--secondary', '--secondary-foreground', '--muted', '--muted-foreground', '--accent', '--accent-foreground', '--destructive',
  '--destructive-foreground', '--border', '--input', '--ring', '--chart-1', '--chart-2', '--chart-3', '--chart-4', '--chart-5', '--sidebar',
  '--sidebar-foreground', '--sidebar-primary', '--sidebar-primary-foreground', '--sidebar-accent', '--sidebar-accent-foreground',
  '--sidebar-border', '--sidebar-ring', '--radius', '--shadow',
];

test('the look’s values keep the kit’s names in the kit’s order, in both halves, each colour as six digits', () => {
  const light = ruleOf(tokens, ':root');
  const dark = ruleOf(tokens, '.dark');
  assert.deepEqual([...light.keys()], ['color-scheme', ...NAMES]);
  assert.deepEqual([...dark.keys()], NAMES);
  // The app starts light, and nothing in the file turns the dark half on.
  assert.equal(light.get('color-scheme'), 'light');
  assert.doesNotMatch(tokens, /prefers-color-scheme/);
  for (const [half, values] of [['light', light], ['dark', dark]]) {
    for (const name of NAMES.slice(0, -2)) assert.match(values.get(name), /^#[0-9a-f]{6}$/, `${half} ${name}`);
  }
  // The two halves are two palettes, not one written twice.
  assert.notEqual(dark.get('--background'), light.get('--background'));
  assert.notEqual(dark.get('--primary'), light.get('--primary'));
});

test('the look has no shadow and one corner, and the kit’s focus rings still have a layer to draw with', () => {
  for (const half of [':root', '.dark']) {
    const values = ruleOf(tokens, half);
    assert.equal(values.get('--radius'), '8px', half);
    // "none" here would undo every focus ring the kit draws beside a shadow: the shadow is a real layer that shows nothing.
    assert.equal(values.get('--shadow'), '0 0 0 0 rgba(0, 0, 0, 0)', half);
  }
  assert.equal(declared('.vault-page .vault-card', 'box-shadow'), 'none');
  assert.equal(declared('.vault-page .vault-card', 'border-radius'), 'var(--radius)');
});

test('the dial moves once and stops for a person who asks for less motion; nothing loops, and no word is set in capitals', () => {
  assert.match(declared('.vault-dial-passed', 'animation'), /^none$/, 'the last word on the arc’s motion is the reduced-motion rule');
  const calm = /@media \(prefers-reduced-motion: reduce\) \{\s*\.vault-dial-passed \{\s*animation: none;\s*transition: none;\s*\}\s*\}/;
  assert.match(ownSheet, calm);
  assert.doesNotMatch(ownSheet, /infinite/);
  assert.equal([...ownSheet.matchAll(/@keyframes/g)].length, 1);
  // The arc is drawn from the reading through the ring's own attributes: no rule fixes how much of it shows.
  assert.equal(OWN.get('.vault-dial-passed').has('stroke-dasharray'), false);
  // The ring is open, so it is drawn as a line with two ends and never turned by a rule or by an attribute.
  const dial = readFileSync(new URL('../app/vault-dial.tsx', import.meta.url), 'utf8');
  assert.match(dial, /<path className="vault-dial-track" d=\{WAY\} \/>/);
  assert.match(dial, /<path className="vault-dial-passed" d=\{WAY\} pathLength=\{100\} strokeDasharray=/);
  assert.doesNotMatch(dial, /transform=/);
  // Turkish letters break under a stylesheet's capitals.
  assert.doesNotMatch(ownSheet, /text-transform|font-variant(?:-caps)?:\s*(?:all-)?small-caps/);
  const pieces = readdirSync(new URL('../app/', import.meta.url)).filter((name) => /\.tsx$/.test(name));
  assert.ok(pieces.includes('vault-dial.tsx') && pieces.includes('page.tsx'));
  for (const name of pieces) {
    const source = readFileSync(new URL(`../app/${name}`, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /\buppercase\b|\bstyle=/, `${name} sets capitals or writes styling as the page draws`);
  }
});
