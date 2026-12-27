import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { THEME_COLOR, THEME_STORAGE_KEY, readStoredTheme } from '../console/theme.mjs';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

function relLum(hex) {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(h.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a, b) {
  const la = relLum(a);
  const lb = relLum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function parseTokens(block) {
  const out = {};
  for (const m of block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    out[m[1]] = m[2].trim();
  }
  const resolve = (val, seen = new Set()) => {
    const ref = val?.match(/^var\((--[a-z0-9-]+)\)$/i);
    if (!ref || seen.has(ref[1])) return val;
    seen.add(ref[1]);
    return resolve(out[ref[1]] || val, seen);
  };
  for (const k of Object.keys(out)) out[k] = resolve(out[k]);
  return out;
}

test('console/tokens.css defines Direction A dark and light ramps with Geist + system mono and WCAG AA contrast', async () => {
  const css = await read('console/tokens.css');
  assert.match(css, /@import "@fontsource-variable\/geist";/);
  const darkMatch = css.match(/:root\s*\{([\s\S]*?)\n\}/);
  const lightMatch = css.match(/:root\[data-theme="light"\]\s*\{([\s\S]*?)\n\}/);
  assert.ok(darkMatch && lightMatch, 'missing dark or light token block');

  const dark = parseTokens(darkMatch[1]);
  const light = { ...dark, ...parseTokens(lightMatch[1]) };

  assert.equal(dark['--color-canvas'], '#0b1117');
  assert.equal(dark['--color-surface'], '#111922');
  assert.equal(dark['--color-line'], '#22303e');
  assert.equal(light['--color-canvas'], '#f6f9fb');
  assert.equal(light['--color-surface'], '#ffffff');
  assert.equal(light['--color-line'], '#d6e0e8');
  assert.match(dark['--font-sans'], /"Geist Variable"/);
  assert.match(dark['--font-mono'], /^ui-monospace/);

  for (const [mode, t] of [['dark', dark], ['light', light]]) {
    for (const fg of ['--color-ink', '--color-ink-2', '--color-ink-3', '--color-accent', '--color-positive', '--color-warning', '--color-info']) {
      const onCanvas = contrastRatio(t[fg], t['--color-canvas']);
      const onSurface = contrastRatio(t[fg], t['--color-surface']);
      assert.ok(onCanvas >= 4.5, `${mode} ${fg} on canvas failed AA (${onCanvas.toFixed(2)})`);
      assert.ok(onSurface >= 4.5, `${mode} ${fg} on surface failed AA (${onSurface.toFixed(2)})`);
    }
    const ctaRatio = contrastRatio(t['--color-on-accent'], t['--color-accent']);
    assert.ok(ctaRatio >= 4.5, `${mode} on-accent on accent failed AA (${ctaRatio.toFixed(2)})`);
  }
});

test('Console surfaces retire #143A45/#0C3A45 teal cards and #FFC629 text links', async () => {
  const [css, html, callback, earn] = await Promise.all([
    read('console/console.css'),
    read('console/index.html'),
    read('console/auth/callback.html'),
    read('console/views/earn.js'),
  ]);
  const earnStyle = earn.match(/style\.textContent = `([\s\S]*?)`;/)[1];
  const htmlStyle = html.match(/<style>([\s\S]*?)<\/style>/)[1];

  for (const [name, src] of [
    ['console/console.css', css],
    ['console/index.html <style>', htmlStyle],
    ['console/auth/callback.html', callback],
    ['console/views/earn.js CSS', earnStyle],
  ]) {
    const clean = src.replace(/\/\*[\s\S]*?\*\//g, '');
    assert.equal(/#(?:143a45|0c3a45|0a2f38|103a45)/i.test(clean), false, `${name} still contains retired teal hex`);
  }
  assert.doesNotMatch(css, /\ba\s*\{[^}]*(?:#ffc629|--color-warning)/i);
  assert.doesNotMatch(css, /\.linkish\s*\{[^}]*(?:#ffc629|--color-warning)/i);
  assert.doesNotMatch(htmlStyle, /\.provider-link\s*\{[^}]*(?:#ffc629|--color-warning)/i);
  assert.doesNotMatch(htmlStyle, /\.receipt-link\s*\{[^}]*(?:#ffc629|--color-warning)/i);
});

test('Console theme-init script and theme.mjs default to dark and swap #0B1117 / #F6F9FB', async () => {
  assert.equal(THEME_STORAGE_KEY, 'malibu-console-theme');
  assert.deepEqual(THEME_COLOR, { dark: '#0B1117', light: '#F6F9FB' });
  assert.equal(readStoredTheme(null), 'dark');
  assert.equal(readStoredTheme({ getItem: () => null }), 'dark');
  assert.equal(readStoredTheme({ getItem: () => 'light' }), 'light');
  assert.equal(readStoredTheme({ getItem: () => 'dark' }), 'dark');

  const init = await read('public/console-theme-init.js');
  assert.match(init, /malibu-console-theme/);
  assert.match(init, /#F6F9FB/);
  assert.match(init, /#0B1117/);

  const html = await read('console/index.html');
  assert.match(html, /<script src="\/console-theme-init\.js"><\/script>/);
  assert.match(html, /class="brand-mark-dark" src="\/logo-mark-white\.png"/);
  assert.match(html, /class="brand-mark-light" src="\/logo-mark\.png"/);
  assert.match(html, /data-theme-toggle/);
  assert.match(html, /mountThemeToggles\(document\)/);
});

test('public src/brand.css preserves coastal brand primitives for marketing pages', async () => {
  const brand = await read('src/brand.css');
  assert.match(brand, /--ocean-night:\s*#143A45;/);
  assert.match(brand, /--radius-pill:\s*9999px;/);
});

test('QR deposit frame stays white across dark and light modes', async () => {
  const [tokens, css] = await Promise.all([read('console/tokens.css'), read('console/console.css')]);
  const lightBlock = tokens.match(/:root\[data-theme="light"\]\s*\{([\s\S]*?)\n\}/)?.[1] || '';
  assert.match(tokens, /--color-qr-surface:\s*#ffffff;/i);
  assert.doesNotMatch(lightBlock, /--color-qr-surface:/);
  assert.match(css, /\.qr-frame\s*\{[^}]*background:\s*var\(--color-qr-surface\);/s);
});

test('theme-swapped tokens are not paired with fixed fills', async () => {
  const [css, html] = await Promise.all([
    read('console/console.css'),
    read('console/index.html'),
  ]);
  const htmlStyle = html.match(/<style>([\s\S]*?)<\/style>/)[1];
  const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...strip(`${css}\n${htmlStyle}`).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map(([, selector, body]) => ({ selector: selector.trim(), body }));

  for (const { selector, body } of rules) {
    // --color-on-accent is white in light mode, so it is unreadable on a fixed light fill.
    if (/(?:^|[;\s])color:\s*var\(--color-on-accent\)/.test(body)) {
      assert.doesNotMatch(body, /background(?:-color)?:\s*#/, `${selector} puts --color-on-accent on a fixed fill`);
    }
  }

  const google = rules.filter(({ selector }) => /\.btn\.google(?::hover)?$/.test(selector));
  assert.equal(google.length, 2);
  for (const { selector, body } of google) {
    const bg = body.match(/background:\s*(#[0-9a-f]{6})/i)[1];
    const fg = body.match(/(?:^|[;\s])color:\s*(#[0-9a-f]{6})/i)[1];
    assert.ok(contrastRatio(fg, bg) >= 4.5, `${selector} label fails AA`);
  }
});
