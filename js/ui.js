import { unitsOn, byId, fmt, matches, paymentPlan, emi, shortlist, VIEWS, floorSummary, FLOORS } from './data.js';

export const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SQFT = 10.7639;
const STATUS_TEXT = { available: 'Available', reserved: 'Reserved', sold: 'Sold' };

export function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('on'), 2200);
}

export function show(id, on = true) { $(id).classList.toggle('hidden', !on); }

const ICON = {
  plan: '<svg viewBox="0 0 16 16"><rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><path d="M2.5 6h11M6 6v7.5"/></svg>',
  save: '<svg viewBox="0 0 16 16"><path d="M8 13.5S2.5 10.2 2.5 6.3A2.8 2.8 0 0 1 8 5a2.8 2.8 0 0 1 5.5 1.3C13.5 10.2 8 13.5 8 13.5z"/></svg>',
  saved: '<svg viewBox="0 0 16 16"><path fill="currentColor" d="M8 13.5S2.5 10.2 2.5 6.3A2.8 2.8 0 0 1 8 5a2.8 2.8 0 0 1 5.5 1.3C13.5 10.2 8 13.5 8 13.5z"/></svg>',
  share: '<svg viewBox="0 0 16 16"><path d="M6.5 9.5l3-3M7 4.5l1.3-1.3a2.5 2.5 0 0 1 3.5 3.5L10.5 8M9 11.5l-1.3 1.3a2.5 2.5 0 0 1-3.5-3.5L5.5 8"/></svg>',
  mail: '<svg viewBox="0 0 16 16"><rect x="2" y="3.5" width="12" height="9" rx="1.5"/><path d="M2.5 4.5L8 9l5.5-4.5"/></svg>',
};

/* ---------- floor plan (top view; marina at the bottom, as seen from the default camera) ---------- */
function poly(d, pts) {
  const t = [d[1], -d[0]];
  return pts.map(([a, b]) => `${110 + a * d[0] + b * t[0]},${110 + a * d[1] + b * t[1]}`).join(' ');
}
export function renderFloorPlan(svg, L, selId, filterOn, onPick) {
  const list = unitsOn(L);
  let h = '';
  list.forEach((u) => {
    let shape;
    if (u.span === 'full') {
      shape = `<path class="u" fill-rule="evenodd" d="M20 44 Q20 20 44 20 H176 Q200 20 200 44 V176 Q200 200 176 200 H44 Q20 200 20 176 Z M80 80 H140 V140 H80 Z"`;
    } else if (list.length === 2) {
      shape = `<polygon class="u" points="${poly(u.dir, [[0, -90], [72, -90], [90, -72], [90, 72], [72, 90], [0, 90], [0, 30], [30, 30], [30, -30], [0, -30]])}"`;
    } else {
      shape = `<polygon class="u" points="${poly(u.dir, [[90, -90], [90, 90], [30, 30], [30, -30]])}"`;
    }
    const cls = ` s-${u.status}${u.id === selId ? ' sel' : ''}${filterOn && !matches(u) ? ' dim' : ''}`;
    h += shape.replace('class="u"', `class="u${cls}"`) + ` data-id="${u.id}"><title>Residence ${esc(u.id)}</title></${u.span === 'full' ? 'path' : 'polygon'}>`;
    const k = u.span === 'full' ? 0 : list.length === 2 ? 58 : 62;
    const lx = 110 + u.dir[0] * k, ly = 110 + u.dir[1] * k + (u.span === 'full' ? 58 : 0);
    h += `<text class="${u.id === selId ? 'sel' : ''}" x="${lx}" y="${ly + 6}" text-anchor="middle">${esc(u.code)}</text>`;
  });
  h += `<rect class="core" x="84" y="84" width="52" height="52" rx="4"/>`;
  svg.innerHTML = h;
  svg.querySelectorAll('.u').forEach((el) => el.addEventListener('click', () => onPick(el.dataset.id)));
}

export function renderFloorSummary(L) {
  const s = floorSummary(L);
  $('levelNum').textContent = L === FLOORS ? `${L} · Penthouse` : L >= FLOORS - 2 ? `${L} · Sky villas` : L;
  $('floorSummary').innerHTML = s.available
    ? `${s.available} of ${s.total} available · from ${fmt(s.from, { short: true })}`
    : 'Sold out';
}

/* vertical floor rail (24 → 1) with a dot per home showing its status */
export function renderRail(onPick) {
  const el = $('railList');
  let h = '';
  for (let L = FLOORS; L >= 1; L--) {
    const avail = floorSummary(L).available;
    h += `<li><button class="rail__item${avail ? '' : ' out'}" data-level="${L}" type="button" title="Level ${L}: ${avail ? `${avail} available` : 'sold out'}">${L}</button></li>`;
  }
  el.innerHTML = h;
  el.querySelectorAll('[data-level]').forEach((b) => b.addEventListener('click', () => onPick(+b.dataset.level)));
}
export function updateRail(cur, matchLevels) {
  document.querySelectorAll('#railList .rail__item').forEach((b) => {
    const L = +b.dataset.level;
    b.classList.toggle('cur', L === cur);
    b.classList.toggle('match', !!(matchLevels && matchLevels[L]));
    if (L === cur) b.scrollIntoView({ block: 'nearest' });
  });
}

/* ---------- unit card ---------- */
const FACES = { city: 'east', sunset: 'west', marina: 'south', gulf: 'north' };
export function unitSpecsHTML(u) {
  const face = FACES[u.view];
  return `<div class="specline">${u.beds} bed<i></i>${u.internal} m²<i></i>${u.terrace} m² terrace<i></i>${face[0].toUpperCase() + face.slice(1)} facing</div>`;
}
export function renderUnitCard(el, u, h) {
  const listed = shortlist.has(u.id);
  el.innerHTML = `
    <div class="unit__row"><div class="unit__id">Residence ${esc(u.id)}</div><span class="status"><i class="dot ${u.status}"></i>${STATUS_TEXT[u.status]}</span></div>
    <div class="unit__type">${esc(u.type)} · ${esc(VIEWS[u.view].label)}</div>
    <div class="unit__price">${u.status === 'sold' ? '<span style="color:var(--muted)">Sold</span>' : fmt(u.price)}</div>
    ${unitSpecsHTML(u)}
    <button class="btn btn--cta" data-a="tour" type="button"><span>Explore the residence in 3D</span><span>→</span></button>
    <div class="unit__links">
      <button class="textbtn" data-a="plan" type="button" ${u.status === 'sold' ? 'disabled' : ''}>${ICON.plan}Payment plan</button>
      <button class="textbtn${listed ? ' on' : ''}" data-a="list" type="button">${listed ? ICON.saved : ICON.save}${listed ? 'Saved' : 'Save'}</button>
      <button class="textbtn" data-a="share" type="button">${ICON.share}Share</button>
      <button class="textbtn" data-a="enquire" type="button">${ICON.mail}${u.status === 'available' ? 'Enquire' : 'Waitlist'}</button>
    </div>`;
  el.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', () => h[b.dataset.a](u)));
}

/* ---------- filter list ---------- */
export function renderMatches(list, selId, onPick) {
  $('matchCount').textContent = list.length;
  $('matchList').innerHTML = list.slice(0, 60).map((u) => `
    <li data-id="${u.id}" class="${u.id === selId ? 'sel' : ''}">
      <span><b>${esc(u.id)}</b> <span class="mid">· ${u.beds} BR · ${esc(VIEWS[u.view].label)}</span></span>
      <span>${fmt(u.price, { short: true })}</span>
    </li>`).join('') + (list.length > 60 ? `<li class="mid">+ ${list.length - 60} more: narrow the filters</li>` : '');
  $('matchList').querySelectorAll('li[data-id]').forEach((li) => li.addEventListener('click', () => onPick(li.dataset.id)));
}

/* ---------- payment plan + mortgage calculator ---------- */
export function openPlan(u) {
  const plan = paymentPlan(u);
  $('planTitle').textContent = `Payment plan · Residence ${u.id}`;
  $('planBody').innerHTML = `
    <p class="modal__lead">${esc(u.type)} on level ${u.level}, ${esc(VIEWS[u.view].label.toLowerCase())}. Price <b>${fmt(u.price)}</b>. 60 % is paid before handover and 40 % on handover.</p>
    <table class="tbl">
      <thead><tr><th>Milestone</th><th>Expected</th><th class="num">%</th><th class="num">Amount</th></tr></thead>
      <tbody>${plan.map((s) => `<tr><td>${s.label}</td><td>${s.when}</td><td class="num">${s.pct}%</td><td class="num">${fmt(s.amount)}</td></tr>`).join('')}
      <tr><td>DLD registration fee</td><td>On booking</td><td class="num">4%</td><td class="num">${fmt(u.price * 0.04)}</td></tr></tbody>
    </table>
    <h3 class="sub">Finance the handover payment</h3>
    <div class="calc">
      <label>Down payment <output id="dpOut"></output><input id="dp" type="range" min="20" max="80" value="40" step="5" /></label>
      <label>Interest rate <output id="rtOut"></output><input id="rt" type="range" min="2.5" max="8" value="4.49" step="0.01" /></label>
      <label>Term <output id="yrOut"></output><input id="yr" type="range" min="5" max="25" value="20" step="1" /></label>
    </div>
    <div class="emi">
      <div><span>Loan amount</span><b id="loanOut"></b></div>
      <div><span>Monthly instalment</span><b id="emiOut"></b></div>
      <div><span>Total interest</span><b id="intOut"></b></div>
    </div>
    <p class="fine">Indicative only. Off-plan mortgages are typically available up to 50 % of the price at handover. Rates, fees and exchange rates are examples, not an offer.</p>`;
  const calc = () => {
    const dp = +$('dp').value, rt = +$('rt').value, yr = +$('yr').value;
    const loan = u.price * (1 - dp / 100);
    const m = emi(loan, rt, yr);
    $('dpOut').textContent = `${dp}% · ${fmt(u.price * dp / 100, { short: true })}`;
    $('rtOut').textContent = `${rt.toFixed(2)}%`;
    $('yrOut').textContent = `${yr} years`;
    $('loanOut').textContent = fmt(loan, { short: true });
    $('emiOut').textContent = fmt(m);
    $('intOut').textContent = fmt(m * yr * 12 - loan, { short: true });
  };
  ['dp', 'rt', 'yr'].forEach((id) => $(id).addEventListener('input', calc));
  calc();
  show('planModal');
}

/* ---------- shortlist / compare ---------- */
export function openShortlist(h) {
  const list = [...shortlist].map((id) => byId[id]);
  if (!list.length) {
    $('listBody').innerHTML = '<p class="modal__lead">Nothing here yet. Use ♡ Shortlist on any home to compare it side by side.</p>';
  } else {
    const row = (label, f) => `<tr><td>${label}</td>${list.map((u) => `<td>${f(u)}</td>`).join('')}</tr>`;
    $('listBody').innerHTML = `
      <table class="tbl cmp">
        <thead><tr><th></th>${list.map((u) => `<th>Residence ${esc(u.id)}</th>`).join('')}</tr></thead>
        <tbody>
          ${row('Level', (u) => u.level)}
          ${row('Type', (u) => esc(u.type))}
          ${row('View', (u) => esc(VIEWS[u.view].label))}
          ${row('Internal', (u) => `${u.internal} m²`)}
          ${row('Terrace', (u) => `${u.terrace} m²`)}
          ${row('Price', (u) => (u.status === 'sold' ? 'Sold' : fmt(u.price)))}
          ${row('Per sq ft', (u) => fmt(u.ppsf))}
          ${row('Status', (u) => STATUS_TEXT[u.status])}
          ${row('', (u) => `<button class="linkbtn" data-view="${u.id}" type="button">View</button> · <button class="linkbtn" data-rm="${u.id}" type="button">Remove</button>`)}
        </tbody>
      </table>
      <button id="enquireAll" class="btn btn--ink" type="button">Enquire about all ${list.length}</button>`;
    $('listBody').querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => h.view(b.dataset.view)));
    $('listBody').querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => h.remove(b.dataset.rm)));
    $('enquireAll').addEventListener('click', () => h.enquire(list));
  }
  show('listModal');
}

export function openLead(units) {
  $('leadUnits').textContent = units.length ? units.map((u) => `Residence ${u.id}`).join(', ') : 'AURELIA Residences';
  $('leadForm').dataset.units = units.map((u) => u.id).join(',');
  $('formMsg').textContent = '';
  show('leadModal');
}

/* ---------- interior HUD ---------- */
const MM = { x: (x) => 5 + (x + 7.5) * 10, y: (z) => 12 + -z * 10 };
const MM_ROOMS = [
  ['terrace', -7.5, 7.5, 1.5, 0],
  ['bed2', -7.5, -3.5, 0, -5.5],
  ['living', -3.5, 3.5, 0, -5.5],
  ['master', 3.5, 7.5, 0, -5.5],
  ['kitchen', -7.5, 1, -5.5, -9.5],
  ['bath', 1, 7.5, -5.5, -9.5],
];
export function renderMiniMap(svg, rooms, cur, onRoom) {
  let h = '';
  MM_ROOMS.forEach(([id, x0, x1, z0, z1]) => {
    const x = MM.x(x0), y = MM.y(z0), w = MM.x(x1) - x, hh = MM.y(z1) - y;
    h += `<rect class="room${id === cur ? ' cur' : ''}" data-room="${id}" x="${x}" y="${y}" width="${w}" height="${hh}" rx="1.5"/>`;
    h += `<text x="${x + w / 2}" y="${y + hh / 2 + 2}" text-anchor="middle">${esc(rooms[id].label)}</text>`;
  });
  h += `<line x1="${MM.x(-7.5)}" y1="${MM.y(0)}" x2="${MM.x(7.5)}" y2="${MM.y(0)}" stroke="#7fa7c4" stroke-width="1.2"/>`;
  h += `<g id="mmMarker"><path d="M0 0 L-7 -14 L7 -14 Z" fill="rgba(154,112,70,0.35)"/><circle r="2.6" fill="#1d1f24" stroke="#fff" stroke-width="0.8"/></g>`;
  svg.innerHTML = h;
  svg.querySelectorAll('.room').forEach((r) => r.addEventListener('click', () => onRoom(r.dataset.room)));
}
export function updateMiniMarker(x, z, yaw, room) {
  const g = document.getElementById('mmMarker');
  if (!g) return;
  // yaw = atan2(forward.x, forward.z): 0 looks at the glass (+z local, up on the map)
  g.setAttribute('transform', `translate(${MM.x(x)} ${MM.y(z)}) rotate(${(yaw * 180) / Math.PI})`);
  document.querySelectorAll('#miniMap .room').forEach((r) => r.classList.toggle('cur', r.dataset.room === room));
}
export function renderRoomChips(rooms, order, cur, onRoom) {
  $('roomChips').innerHTML = order.map((id) => `<button class="chip${id === cur ? ' is-active' : ''}" data-room="${id}" type="button">${esc(rooms[id].label)}</button>`).join('');
  $('roomChips').querySelectorAll('[data-room]').forEach((b) => b.addEventListener('click', () => onRoom(b.dataset.room)));
}
export function setActiveChip(cur) {
  document.querySelectorAll('#roomChips .chip').forEach((c) => c.classList.toggle('is-active', c.dataset.room === cur));
}
export function renderTourInfo(u, h) {
  const el = $('tourInfo');
  const listed = shortlist.has(u.id);
  el.innerHTML = `
    <div class="unit__row"><div class="unit__id">Residence ${esc(u.id)}</div><span class="status"><i class="dot ${u.status}"></i>${STATUS_TEXT[u.status]}</span></div>
    <div class="unit__type">${esc(u.type)} · ${esc(VIEWS[u.view].label)}</div>
    <div class="unit__price">${u.status === 'sold' ? 'Sold' : fmt(u.price)}</div>
    <div class="unit__small">${u.internal} m² + ${u.terrace} m² terrace${u.beds >= 4 ? ' · representative interiors' : ''}</div>
    <button class="btn btn--cta" data-a="enquire" type="button"><span>${u.status === 'available' ? 'Book a private viewing' : 'Join the waitlist'}</span><span>→</span></button>
    <div class="unit__links">
      <button class="textbtn" data-a="plan" type="button" ${u.status === 'sold' ? 'disabled' : ''}>${ICON.plan}Payment plan</button>
      <button class="textbtn${listed ? ' on' : ''}" data-a="list" type="button">${listed ? ICON.saved : ICON.save}${listed ? 'Saved' : 'Save'}</button>
      <button class="textbtn" data-a="share" type="button">${ICON.share}Share</button>
    </div>`;
  el.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', () => h[b.dataset.a](u)));
}
