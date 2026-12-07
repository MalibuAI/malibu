// Pure-JS deterministic ISO-18004 QR Code SVG generator (Byte mode, ECC Level L,
// Versions 1-6) for Base USDC deposit addresses (#2709) with zero external deps.

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const msg = [...data, ...new Array(ecCount).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const coef = msg[i];
    if (coef === 0) continue;
    for (let j = 0; j < gen.length; j++) {
      msg[i + j] ^= gfMul(gen[j], coef);
    }
  }
  return msg.slice(data.length);
}

// Single-block ECC-L specs for Versions 1..5 cover payloads up to 106 bytes cleanly.
const VERSIONS = [
  { version: 1, size: 21, dataBytes: 19, ecBytes: 7, align: [] },
  { version: 2, size: 25, dataBytes: 34, ecBytes: 10, align: [6, 18] },
  { version: 3, size: 29, dataBytes: 55, ecBytes: 15, align: [6, 22] },
  { version: 4, size: 33, dataBytes: 80, ecBytes: 20, align: [6, 26] },
  { version: 5, size: 37, dataBytes: 108, ecBytes: 26, align: [6, 30] },
];

function selectVersion(byteLen) {
  for (const v of VERSIONS) {
    if (byteLen <= v.dataBytes - 2) return v;
  }
  throw new Error('QR payload exceeds supported length');
}

function encodeCodewords(bytes, dataBytes, ecBytes) {
  const bits = [];
  const pushBits = (val, width) => {
    for (let i = width - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);

  const maxBits = dataBytes * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const data = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    data.push(v);
  }
  let padToggle = 0;
  while (data.length < dataBytes) {
    data.push(padToggle % 2 === 0 ? 0xec : 0x11);
    padToggle++;
  }
  return [...data, ...rsRemainder(data, ecBytes)];
}

function buildMatrix(spec, codewords, maskId) {
  const n = spec.size;
  const mod = Array.from({ length: n }, () => new Uint8Array(n));
  const res = Array.from({ length: n }, () => new Uint8Array(n));

  const set = (r, c, v, isFunc = true) => {
    if (r < 0 || r >= n || c < 0 || c >= n) return;
    mod[r][c] = v ? 1 : 0;
    if (isFunc) res[r][c] = 1;
  };

  const placeFinder = (r0, c0) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = r0 + r;
        const cc = c0 + c;
        if (rr < 0 || rr >= n || cc < 0 || cc >= n) continue;
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6 && (r === 0 || r === 6 || c === 0 || c === 6);
        const inInner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        set(rr, cc, inOuter || inInner ? 1 : 0);
      }
    }
  };
  placeFinder(0, 0);
  placeFinder(0, n - 7);
  placeFinder(n - 7, 0);

  if (spec.align.length >= 2) {
    const coords = spec.align;
    for (const r0 of coords) {
      for (const c0 of coords) {
        if (res[r0][c0]) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const on = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
            set(r0 + dr, c0 + dc, on ? 1 : 0);
          }
        }
      }
    }
  }

  for (let i = 8; i < n - 8; i++) {
    set(6, i, i % 2 === 0 ? 1 : 0);
    set(i, 6, i % 2 === 0 ? 1 : 0);
  }
  set(n - 8, 8, 1);

  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      res[8][i] = 1;
      res[i][8] = 1;
    }
    if (i < 8) {
      res[8][n - 1 - i] = 1;
      if (n - 1 - i !== n - 8) res[n - 1 - i][8] = 1;
    }
  }

  const totalBits = codewords.length * 8;
  let bitIdx = 0;
  let up = true;
  for (let col = n - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < n; step++) {
      const r = up ? n - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (res[r][c]) continue;
        let bit = 0;
        if (bitIdx < totalBits) {
          bit = (codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
          bitIdx++;
        }
        const masked =
          (maskId === 0 && (r + c) % 2 === 0) ||
          (maskId === 1 && r % 2 === 0) ||
          (maskId === 2 && c % 3 === 0) ||
          (maskId === 3 && (r + c) % 3 === 0) ||
          (maskId === 4 && (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0) ||
          (maskId === 5 && ((r * c) % 2) + ((r * c) % 3) === 0) ||
          (maskId === 6 && (((r * c) % 2) + ((r * c) % 3)) % 2 === 0) ||
          (maskId === 7 && (((r + c) % 2) + ((r * c) % 3)) % 2 === 0);
        mod[r][c] = bit ^ (masked ? 1 : 0);
      }
    }
    up = !up;
  }

  // Format bits for ECC Level L (01) + 3-bit maskId, BCH(15,5), masked with 0x5412.
  const rawFmt = (0b01 << 3) | maskId;
  let rem = rawFmt << 10;
  for (let i = 4; i >= 0; i--) {
    if ((rem >> (i + 10)) & 1) rem ^= 0x537 << i;
  }
  const fmt = ((rawFmt << 10) | rem) ^ 0x5412;
  for (let i = 0; i < 15; i++) {
    const bit = (fmt >> i) & 1;
    if (i < 6) mod[8][i] = bit;
    else if (i < 8) mod[8][i + 1] = bit;
    else mod[14 - i][8] = bit;

    if (i < 8) mod[n - 1 - i][8] = bit;
    else mod[8][n - 15 + i] = bit;
  }

  return mod;
}

function penaltyScore(mod) {
  const n = mod.length;
  let score = 0;
  let dark = 0;
  for (let r = 0; r < n; r++) {
    let runR = 1;
    let runC = 1;
    for (let c = 0; c < n; c++) {
      if (mod[r][c]) dark++;
      if (c > 0) {
        runR = mod[r][c] === mod[r][c - 1] ? runR + 1 : (score += runR >= 5 ? runR - 2 : 0, 1);
        runC = mod[c][r] === mod[c - 1][r] ? runC + 1 : (score += runC >= 5 ? runC - 2 : 0, 1);
      }
      if (r < n - 1 && c < n - 1) {
        const b = mod[r][c];
        if (b === mod[r + 1][c] && b === mod[r][c + 1] && b === mod[r + 1][c + 1]) score += 3;
      }
    }
    if (runR >= 5) score += runR - 2;
    if (runC >= 5) score += runC - 2;
  }
  const pct = (dark * 100) / (n * n);
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return score;
}

export function encodeQRMatrix(text) {
  const bytes = new TextEncoder().encode(String(text || ''));
  const spec = selectVersion(bytes.length);
  const cw = encodeCodewords(bytes, spec.dataBytes, spec.ecBytes);
  let best = null;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const m = buildMatrix(spec, cw, mask);
    const sc = penaltyScore(m);
    if (sc < bestScore) {
      bestScore = sc;
      best = m;
    }
  }
  return best;
}

export function renderQRSvg(text, { size = 176, quiet = 4, dark = '#101D29', light = '#FAFBFF', label = 'QR code' } = {}) {
  const matrix = encodeQRMatrix(text);
  const n = matrix.length;
  const total = n + quiet * 2;
  const paths = [];
  for (let r = 0; r < n; r++) {
    let runStart = -1;
    for (let c = 0; c <= n; c++) {
      const active = c < n && matrix[r][c] === 1;
      if (active && runStart < 0) runStart = c;
      else if (!active && runStart >= 0) {
        paths.push(`M${runStart + quiet},${r + quiet}h${c - runStart}v1h-${c - runStart}z`);
        runStart = -1;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${size}" height="${size}" role="img" aria-label="${String(label).replace(/"/g, '&quot;')}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" rx="2" fill="${light}"/><path d="${paths.join('')}" fill="${dark}"/></svg>`;
}
