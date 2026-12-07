import * as THREE from 'three';

/* Procedural, tileable PBR-ish textures generated on a canvas at load time.
 * Value-noise with a wrap period keeps every texture seamless when repeated. */

export function rng(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeNoise(seed = 1) {
  const SIZE = 256;
  const r = rng(seed);
  const table = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < table.length; i++) table[i] = r();
  const h = (x, y) => table[((y & 255) << 8) | (x & 255)];
  const mod = (a, p) => ((a % p) + p) % p;
  // tileable value noise, period p (integer)
  function vnoise(x, y, px = 256, py = px) {
    const ix = Math.floor(x), iy = Math.floor(y);
    let fx = x - ix, fy = y - iy;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const x0 = mod(ix, px), x1 = mod(ix + 1, px), y0 = mod(iy, py), y1 = mod(iy + 1, py);
    const a = h(x0, y0), b = h(x1, y0), c = h(x0, y1), d = h(x1, y1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  }
  function fbm(x, y, px, py = px, oct = 5) {
    let s = 0, amp = 0.5, f = 1, norm = 0;
    for (let i = 0; i < oct; i++) {
      s += amp * vnoise(x * f, y * f, px * f, py * f);
      norm += amp; amp *= 0.5; f *= 2;
    }
    return s / norm;
  }
  return { vnoise, fbm };
}

const N = makeNoise(11);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

function fromPixels(size, fn, { srgb = true, w = size, h = size } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const out = [0, 0, 0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      fn(x / w, y / h, out);
      const i = (y * w + x) * 4;
      d[i] = out[0]; d[i + 1] = out[1]; d[i + 2] = out[2]; d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return finish(c, srgb);
}

export function canvasTex(w, h, draw, { srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  return finish(c, srgb);
}

function finish(canvas, srgb) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

/* Each generator returns { map, bump } where bump is a linear grayscale texture.
 * `meters` is the real-world size one texture tile represents (used for UVs). */

export function walnut(size = 1024) {
  const plank = 6;
  const tint = Array.from({ length: plank }, (_, i) => 0.85 + rng(i + 3)() * 0.3);
  const lum = new Float32Array(size * size);
  const map = fromPixels(size, (u, v, o) => {
    const p = Math.floor(u * plank);
    const uu = u * plank - p;
    const warp = N.fbm(uu * 2 + p * 7.3, v * 3, 64, 3) * 5.0;
    const rings = Math.sin((uu * 7 + warp + p * 3.1) * Math.PI * 2) * 0.5 + 0.5;
    const fine = N.vnoise(u * 900, v * 14, 900, 14);
    const pores = N.vnoise(u * 400, v * 120, 400, 120);
    let t = Math.pow(rings, 2.2) * 0.55 + fine * 0.25 + pores * 0.1 + N.fbm(u * 3, v * 2, 3, 2, 3) * 0.2;
    t *= tint[p];
    const edge = smooth(0, 0.004, uu) * smooth(1, 0.996, uu);
    t *= mix(0.45, 1, edge);
    lum[Math.floor(v * size) * size + Math.floor(u * size)] = t;
    o[0] = mix(46, 150, t); o[1] = mix(26, 92, t); o[2] = mix(14, 52, t);
  });
  const bump = fromPixels(size, (u, v, o) => {
    const t = lum[Math.floor(v * size) * size + Math.floor(u * size)];
    o[0] = o[1] = o[2] = t * 255;
  }, { srgb: false });
  return { map, bump, meters: 1.6 };
}

export function oakSlat(size = 512) {
  return {
    map: fromPixels(size, (u, v, o) => {
      const warp = N.fbm(u * 2, v * 4, 2, 4) * 4;
      const g = Math.sin((v * 22 + warp) * Math.PI * 2) * 0.5 + 0.5;
      const f = N.vnoise(u * 40, v * 500, 40, 500);
      const t = 0.55 + g * 0.25 + f * 0.2;
      o[0] = 175 * t; o[1] = 118 * t; o[2] = 70 * t;
    }),
    meters: 1.2,
  };
}

function marbleCore(u, v, warpAmt, freq) {
  const turb = N.fbm(u * 4, v * 4, 4, 4, 6);
  const vein = Math.abs(Math.sin((u * 1.2 + v * 0.8) * Math.PI * 2 * freq + turb * warpAmt));
  const fine = Math.abs(Math.sin((u * 2.0 - v * 1.3) * Math.PI * 2 * freq * 2 + N.fbm(u * 8, v * 8, 8, 8) * warpAmt * 1.4));
  return { turb, vein, fine };
}

export function travertineTiles(size = 1024) {
  // 2 x 2 large-format tiles of warm honed stone, 0.9 m each
  return {
    map: fromPixels(size, (u, v, o) => {
      const tu = (u * 2) % 1, tv = (v * 2) % 1;
      const tile = Math.floor(u * 2) + Math.floor(v * 2) * 2;
      const { turb, vein } = marbleCore(u + tile * 0.37, v, 9, 1);
      const band = N.fbm(u * 2, v * 30, 2, 30, 4);
      let t = 0.82 + band * 0.12 + turb * 0.08 - (1 - smooth(0, 0.05, vein)) * 0.12;
      t += (rng(tile + 5)() - 0.5) * 0.05;
      const grout = Math.min(smooth(0, 0.0035, tu), smooth(1, 0.9965, tu), smooth(0, 0.0035, tv), smooth(1, 0.9965, tv));
      t = mix(0.62, t, grout);
      o[0] = 255 * t; o[1] = 232 * t; o[2] = 202 * t;
    }),
    meters: 1.8,
  };
}

export function calacatta(size = 1024) {
  const lum = new Float32Array(size * size);
  const map = fromPixels(size, (u, v, o) => {
    const { turb, vein, fine } = marbleCore(u, v, 7, 1);
    const big = 1 - smooth(0.0, 0.09, vein);
    const small = 1 - smooth(0.0, 0.03, fine);
    const cloud = turb * 0.1;
    const t = Math.min(1, big * 0.75 + small * 0.35);
    lum[Math.floor(v * size) * size + Math.floor(u * size)] = 1 - t;
    o[0] = mix(246 - cloud * 60, 150, t);
    o[1] = mix(242 - cloud * 60, 128, t);
    o[2] = mix(236 - cloud * 50, 102, t);
  });
  const bump = fromPixels(size, (u, v, o) => {
    o[0] = o[1] = o[2] = lum[Math.floor(v * size) * size + Math.floor(u * size)] * 255;
  }, { srgb: false });
  return { map, bump, meters: 2.2 };
}

export function warmOnyx(size = 1024) {
  // honey-coloured book-matched stone for the bath walls
  return {
    map: fromPixels(size, (u, v, o) => {
      const uu = u < 0.5 ? u : 1 - u;
      const { turb, vein } = marbleCore(uu, v, 10, 1.4);
      const veinD = 1 - smooth(0, 0.08, vein);
      const t = 0.78 + turb * 0.25 - veinD * 0.35;
      o[0] = 236 * t; o[1] = 188 * t; o[2] = 138 * t;
    }),
    meters: 2.4,
  };
}

export function fabric(size = 512) {
  return {
    bump: fromPixels(size, (u, v, o) => {
      const w = (Math.sin(u * Math.PI * 2 * 160) * Math.sin(v * Math.PI * 2 * 160)) * 0.5 + 0.5;
      const n = N.vnoise(u * 300, v * 300, 300, 300);
      o[0] = o[1] = o[2] = (w * 0.6 + n * 0.4) * 255;
    }, { srgb: false }),
    map: fromPixels(size, (u, v, o) => {
      const n = N.fbm(u * 16, v * 16, 16, 16, 4);
      const t = 0.88 + n * 0.12;
      o[0] = o[1] = o[2] = 255 * t;
    }),
    meters: 0.4,
  };
}

export function leather(size = 512) {
  return {
    bump: fromPixels(size, (u, v, o) => {
      const a = N.vnoise(u * 90, v * 90, 90, 90), b = N.vnoise(u * 200, v * 200, 200, 200);
      o[0] = o[1] = o[2] = (Math.pow(a, 0.6) * 0.7 + b * 0.3) * 255;
    }, { srgb: false }),
    meters: 0.5,
  };
}

export function plaster(size = 512) {
  return {
    map: fromPixels(size, (u, v, o) => {
      const t = 0.93 + N.fbm(u * 6, v * 6, 6, 6, 5) * 0.07;
      o[0] = 245 * t; o[1] = 238 * t; o[2] = 228 * t;
    }),
    meters: 2,
  };
}

export function rug(size = 1024) {
  return {
    map: fromPixels(size, (u, v, o) => {
      const dx = u - 0.5, dy = v - 0.5;
      const r = Math.sqrt(dx * dx * 1.4 + dy * dy) + N.fbm(u * 3, v * 3, 3, 3) * 0.12;
      const ring = Math.sin(r * 70) * 0.5 + 0.5;
      const pile = N.vnoise(u * 500, v * 500, 500, 500);
      const t = 0.55 + ring * 0.25 + pile * 0.2;
      o[0] = 120 * t; o[1] = 96 * t; o[2] = 78 * t;
    }),
    bump: fromPixels(size, (u, v, o) => { o[0] = o[1] = o[2] = N.vnoise(u * 500, v * 500, 500, 500) * 255; }, { srgb: false }),
  };
}

export function painting(w = 768, h = 960, seed = 3) {
  const n = makeNoise(seed);
  const pal = [[34, 52, 43], [82, 104, 70], [178, 128, 66], [20, 26, 24], [214, 196, 160], [120, 72, 46]];
  return fromPixels(w, (u, v, o) => {
    const a = n.fbm(u * 3, v * 3, 64, 64, 6), b = n.fbm(u * 6 + 4, v * 2, 64, 64, 5);
    const k = Math.floor((a * 1.7 + b * 0.6) * pal.length * 1.3) % pal.length;
    const c = pal[k];
    const stroke = n.vnoise(u * 160, v * 40, 160, 40) * 0.25 + 0.85;
    o[0] = c[0] * stroke; o[1] = c[1] * stroke; o[2] = c[2] * stroke;
  }, { w, h });
}

export function waterNormals(size = 512) {
  const n = makeNoise(29);
  const H = (u, v) => n.fbm(u * 8, v * 8, 8, 8, 5);
  const e = 1 / size;
  return fromPixels(size, (u, v, o) => {
    const dx = (H(u + e, v) - H(u - e, v)) * 30;
    const dy = (H(u, v + e) - H(u, v - e)) * 30;
    const l = Math.hypot(dx, dy, 1);
    o[0] = (-dx / l * 0.5 + 0.5) * 255; o[1] = (-dy / l * 0.5 + 0.5) * 255; o[2] = (1 / l * 0.5 + 0.5) * 255;
  }, { srgb: false });
}

export function grass(size = 512) {
  return fromPixels(size, (u, v, o) => {
    const a = N.fbm(u * 8, v * 8, 8, 8, 5), b = N.vnoise(u * 300, v * 300, 300, 300);
    const stripe = Math.sin(u * Math.PI * 2 * 5) > 0 ? 1.025 : 0.975;
    const t = (0.8 + a * 0.16 + b * 0.07) * stripe;
    o[0] = 108 * t; o[1] = 126 * t; o[2] = 82 * t;
  });
}

export function pavers(size = 512) {
  return fromPixels(size, (u, v, o) => {
    const rows = 8;
    const row = Math.floor(v * rows);
    const off = row % 2 ? 0.5 / 4 : 0;
    const cu = ((u + off) * 4) % 1, cv = (v * rows) % 1;
    const id = Math.floor((u + off) * 4) + row * 7;
    const t0 = 0.86 + rng(id + 1)() * 0.1 + N.vnoise(u * 200, v * 200, 200, 200) * 0.06;
    const joint = Math.min(smooth(0, 0.02, cu), smooth(1, 0.98, cu), smooth(0, 0.04, cv), smooth(1, 0.96, cv));
    const t = mix(0.55, t0, joint);
    o[0] = 226 * t; o[1] = 214 * t; o[2] = 194 * t;
  });
}

export function sand(size = 256) {
  return fromPixels(size, (u, v, o) => {
    const t = 0.88 + N.fbm(u * 10, v * 10, 10, 10, 4) * 0.12 + N.vnoise(u * 200, v * 200, 200, 200) * 0.05;
    o[0] = 228 * t; o[1] = 206 * t; o[2] = 168 * t;
  });
}

export function frond() {
  // palm frond: rib with drooping leaflets on transparent background
  return canvasTex(512, 128, (ctx, w, h) => {
    const r = rng(5);
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = '#6d6a36'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
    for (let i = 0; i < 70; i++) {
      const x = (i / 70) * w * 0.98;
      const len = (h / 2) * (0.95 - Math.pow(i / 70, 2) * 0.7) * (0.85 + r() * 0.2);
      for (const s of [-1, 1]) {
        const g = 70 + r() * 40;
        ctx.strokeStyle = `rgb(${46 + r() * 30},${g + 20},${30 + r() * 20})`;
        ctx.lineWidth = 3.2 - (i / 70) * 1.6;
        ctx.beginPath();
        ctx.moveTo(x, h / 2);
        ctx.quadraticCurveTo(x + 14, h / 2 + s * len * 0.6, x + 26 + r() * 6, h / 2 + s * len);
        ctx.stroke();
      }
    }
  });
}

export function leaf() {
  return canvasTex(256, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#2f5a26';
    ctx.beginPath();
    ctx.moveTo(w / 2, 6);
    ctx.bezierCurveTo(w * 0.98, h * 0.25, w * 0.9, h * 0.8, w / 2, h - 4);
    ctx.bezierCurveTo(w * 0.1, h * 0.8, w * 0.02, h * 0.25, w / 2, 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(160,190,120,0.55)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(w / 2, 10); ctx.lineTo(w / 2, h - 8); ctx.stroke();
    ctx.lineWidth = 1.5;
    for (let i = 1; i < 8; i++) {
      const y = h * (i / 9);
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(w / 2, y); ctx.quadraticCurveTo(w / 2 + s * 40, y + 6, w / 2 + s * 80, y + 28); ctx.stroke(); }
    }
  });
}

export function trunk() {
  return fromPixels(256, (u, v, o) => {
    const ring = Math.sin(v * Math.PI * 2 * 40 + N.vnoise(u * 8, v * 40, 8, 40) * 2) * 0.5 + 0.5;
    const t = 0.55 + ring * 0.3 + N.vnoise(u * 60, v * 200, 60, 200) * 0.15;
    o[0] = 168 * t; o[1] = 156 * t; o[2] = 138 * t;
  });
}

/* Tower curtain wall. `lit` is a 0..1 share of lit apartments on the floor. */
export function facade(seed, panes, lit) {
  const r = rng(seed);
  const W = 2048, H = 128;
  const litPane = Array.from({ length: panes }, () => r() < lit);
  const tint = canvasTex(W, H, (ctx) => {
    const pw = W / panes;
    for (let i = 0; i < panes; i++) {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      const k = 0.85 + r() * 0.25;
      g.addColorStop(0, `rgb(${120 * k},${140 * k},${150 * k})`);
      g.addColorStop(1, `rgb(${90 * k},${108 * k},${118 * k})`);
      ctx.fillStyle = g;
      ctx.fillRect(i * pw, 0, pw, H);
    }
    ctx.fillStyle = '#2b2e31';
    for (let i = 0; i < panes; i++) ctx.fillRect(i * pw, 0, 3, H);
    ctx.fillRect(0, 0, W, 10);
  });
  const glow = canvasTex(W, H, (ctx) => {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    const pw = W / panes;
    for (let i = 0; i < panes; i++) {
      if (!litPane[i]) {
        if (r() < 0.25) { ctx.fillStyle = 'rgba(40,30,20,1)'; ctx.fillRect(i * pw, 12, pw, H - 12); }
        continue;
      }
      const warm = 0.75 + r() * 0.25;
      const g = ctx.createLinearGradient(0, 10, 0, H);
      g.addColorStop(0, `rgb(${255 * warm},${196 * warm},${128 * warm})`);
      g.addColorStop(0.55, `rgb(${210 * warm},${140 * warm},${80 * warm})`);
      g.addColorStop(1, `rgb(${90 * warm},${55 * warm},${30 * warm})`);
      ctx.fillStyle = g;
      ctx.fillRect(i * pw, 10, pw, H - 10);
      // furniture silhouettes and half-drawn sheers
      ctx.fillStyle = 'rgba(25,15,8,0.75)';
      if (r() < 0.6) ctx.fillRect(i * pw + r() * pw * 0.5, H * (0.7 + r() * 0.1), pw * (0.3 + r() * 0.4), H * 0.3);
      if (r() < 0.4) { ctx.fillStyle = 'rgba(255,235,200,0.35)'; ctx.fillRect(i * pw, 10, pw * (0.2 + r() * 0.3), H); }
    }
  }, { srgb: true });
  return { tint, glow };
}

export function cityWindows() {
  return canvasTex(256, 512, (ctx, w, h) => {
    const r = rng(77);
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
    const cols = 10, rows = 40;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      if (r() < 0.42) {
        const k = 0.5 + r() * 0.5;
        ctx.fillStyle = r() < 0.8 ? `rgb(${255 * k},${200 * k},${140 * k})` : `rgb(${200 * k},${220 * k},${255 * k})`;
        ctx.fillRect(x * (w / cols) + 3, y * (h / rows) + 3, w / cols - 6, h / rows - 5);
      }
    }
  });
}

/* Curtain-wall glazing for the skyline towers: mullions over a slightly varied glass tint. */
export function cityGlass() {
  return canvasTex(256, 512, (ctx, w, h) => {
    const r = rng(91);
    const cols = 8, rows = 32;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const k = 0.82 + r() * 0.18;
      ctx.fillStyle = `rgb(${150 * k},${170 * k},${188 * k})`;
      ctx.fillRect(x * (w / cols), y * (h / rows), w / cols, h / rows);
    }
    ctx.fillStyle = 'rgba(235,238,240,0.9)';
    for (let x = 0; x <= cols; x++) ctx.fillRect(x * (w / cols) - 1, 0, 2, h);
    ctx.fillStyle = 'rgba(235,238,240,0.6)';
    for (let y = 0; y <= rows; y++) ctx.fillRect(0, y * (h / rows) - 1, w, 2);
  });
}
