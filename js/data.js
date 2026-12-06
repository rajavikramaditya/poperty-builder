import { rng } from './textures.js';

/* Inventory model.
 * Tower local axes: +z faces the marina (and the default camera), +x faces the
 * sunset over the open sea, -z faces the city skyline, -x faces the open Gulf. */

export const FLOORS = 24;
export const FLOOR_H = 3.4;
export const BASE_Y = 7.6;
export const floorY = (L) => BASE_Y + (L - 1) * FLOOR_H;

export const PRICE_PER_M2 = 31500;       // AED, launch price, level 1, city view
export const FLOOR_PREMIUM = 0.012;      // +1.2 % per level
export const SERVICE_CHARGE = 22;        // AED per sq ft per year
const SQFT = 10.7639;

export const VIEWS = {
  marina: { label: 'Marina & yachts', premium: 1.06, dir: [0, 1] },
  sunset: { label: 'Sunset over the sea', premium: 1.12, dir: [1, 0] },
  city: { label: 'City skyline', premium: 1.0, dir: [0, -1] },
  gulf: { label: 'Open Gulf', premium: 1.08, dir: [-1, 0] },
};

const TYPES = {
  A: { view: 'marina', beds: 2, baths: 2.5, internal: 158, terrace: 24 },
  B: { view: 'sunset', beds: 3, baths: 3.5, internal: 236, terrace: 38 },
  C: { view: 'city', beds: 1, baths: 1.5, internal: 98, terrace: 16 },
  D: { view: 'gulf', beds: 2, baths: 2.5, internal: 152, terrace: 22 },
  V1: { view: 'sunset', beds: 4, baths: 5, internal: 420, terrace: 92, label: 'Sky villa' },
  V2: { view: 'gulf', beds: 4, baths: 5, internal: 405, terrace: 86, label: 'Sky villa' },
  PH: { view: 'sunset', beds: 5, baths: 6, internal: 780, terrace: 260, label: 'Penthouse', span: 'full' },
};

function bedLabel(b) { return b === 1 ? 'One bedroom' : b === 2 ? 'Two bedroom' : b === 3 ? 'Three bedroom' : `${b} bedroom`; }

function priceOf(L, t) {
  const v = VIEWS[t.view];
  const area = t.internal + t.terrace * 0.5;
  let p = area * PRICE_PER_M2 * (1 + FLOOR_PREMIUM * (L - 1)) * v.premium;
  if (t.label === 'Penthouse') p *= 1.25;
  return Math.round(p / 10000) * 10000;
}

export const units = [];
export const byId = {};
for (let L = 1; L <= FLOORS; L++) {
  const codes = L === FLOORS ? ['PH'] : L >= FLOORS - 2 ? ['V1', 'V2'] : ['A', 'B', 'C', 'D'];
  codes.forEach((code, i) => {
    const t = TYPES[code];
    const r = rng(L * 97 + i * 13)();
    // higher floors and better views sell first
    const soldBias = 0.2 + (L / FLOORS) * 0.25 + (VIEWS[t.view].premium - 1) * 1.5;
    const status = r < soldBias ? 'sold' : r < soldBias + 0.12 ? 'reserved' : 'available';
    const id = code.length === 1 ? `${L}${code}` : `${L}-${code}`;
    const u = {
      id, level: L, code, ...t,
      type: t.label || bedLabel(t.beds),
      viewLabel: VIEWS[t.view].label,
      dir: VIEWS[t.view].dir,
      price: priceOf(L, t),
      status,
    };
    u.total = u.internal + u.terrace;
    u.ppsf = Math.round(u.price / (u.total * SQFT));
    u.service = Math.round(u.internal * SQFT * SERVICE_CHARGE);
    units.push(u);
    byId[id] = u;
  });
}
export const unitsOn = (L) => units.filter((u) => u.level === L);

export function floorSummary(L) {
  const list = unitsOn(L);
  const avail = list.filter((u) => u.status === 'available');
  return {
    total: list.length,
    available: avail.length,
    from: avail.length ? Math.min(...avail.map((u) => u.price)) : null,
  };
}

/* ---- Filters ---- */
export const filters = { beds: 'any', views: new Set(Object.keys(VIEWS)), maxPrice: Infinity, availableOnly: true };
export function matches(u) {
  if (filters.availableOnly && u.status !== 'available') return false;
  if (filters.beds !== 'any') {
    const b = Number(filters.beds);
    if (b >= 4 ? u.beds < 4 : u.beds !== b) return false;
  }
  if (!filters.views.has(u.view)) return false;
  return u.price <= filters.maxPrice;
}
export const maxListPrice = Math.max(...units.map((u) => u.price));
export const minListPrice = Math.min(...units.map((u) => u.price));

/* ---- Money ---- */
export const CURRENCIES = {
  AED: { rate: 1, symbol: 'AED ', locale: 'en-AE' },
  USD: { rate: 0.2723, symbol: '$', locale: 'en-US' },
  INR: { rate: 22.9, symbol: '₹', locale: 'en-IN' },
};
export const money = { cur: localStorage.getItem('aurelia-cur') || 'AED' };

export function fmt(aed, { short = false } = {}) {
  const c = CURRENCIES[money.cur];
  const v = aed * c.rate;
  if (short) {
    if (money.cur === 'INR') {
      if (v >= 1e7) return `${c.symbol}${(v / 1e7).toFixed(v >= 1e8 ? 0 : 1)} Cr`;
      return `${c.symbol}${(v / 1e5).toFixed(0)} L`;
    }
    if (v >= 1e6) return `${c.symbol}${(v / 1e6).toFixed(v >= 1e7 ? 1 : 2)}M`;
    return `${c.symbol}${Math.round(v / 1e3)}K`;
  }
  return `${c.symbol}${Math.round(v).toLocaleString(c.locale)}`;
}

/* Payment plan: 20 % within 60 days of booking, 40 % during construction, 40 % on handover */
export function paymentPlan(u) {
  return [
    { label: 'On booking', when: 'Today', pct: 10 },
    { label: 'Within 60 days', when: 'Q1 2027', pct: 10 },
    { label: 'Construction 30 %', when: 'Q4 2027', pct: 10 },
    { label: 'Construction 60 %', when: 'Q3 2028', pct: 15 },
    { label: 'Construction 90 %', when: 'Q1 2029', pct: 15 },
    { label: 'On handover', when: 'Q3 2029', pct: 40 },
  ].map((s) => ({ ...s, amount: Math.round((u.price * s.pct) / 100) }));
}

export function emi(principal, annualRate, years) {
  const r = annualRate / 12 / 100;
  const n = years * 12;
  if (r === 0) return principal / n;
  return (principal * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
}

/* ---- Shortlist ---- */
export const shortlist = new Set(JSON.parse(localStorage.getItem('aurelia-shortlist') || '[]').filter((id) => byId[id]));
export function toggleShortlist(id) {
  if (shortlist.has(id)) shortlist.delete(id); else shortlist.add(id);
  localStorage.setItem('aurelia-shortlist', JSON.stringify([...shortlist]));
}
