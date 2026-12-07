import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { buildWorld, BASE_THETA, unitFrame } from './world.js';
import { buildApartment } from './interior.js';
import * as D from './data.js';
import * as UI from './ui.js';

const { $ } = UI;

/* ---------- helpers ---------- */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
const tweens = [];
function tween(dur, update, e = ease) {
  return new Promise((res) => tweens.push({ t0: performance.now(), dur, update, e, res }));
}
const isMobile = () => window.innerWidth < 860;
const params = new URLSearchParams(location.search);
const LOW = params.get('q') === 'low' || (matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900);

/* ---------- renderer, camera ---------- */
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
let pixelRatio = Math.min(window.devicePixelRatio, LOW ? 1.25 : 1.75);
renderer.setPixelRatio(pixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.5;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
RectAreaLightUniformsLib.init();

const camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.5, 25000);

const progress = (p, label) => {
  $('introBar').style.width = `${Math.round(p * 100)}%`;
  if (label) $('introStep').textContent = label;
};

/* ---------- state ---------- */
const S = {
  mode: 'intro',             // intro | tower | flying | interior
  follow: 'orbit',           // orbit | manual | interior
  level: 12, unit: null, hover: null,
  filterOn: false, floorMatch: [],
  orbit: { theta: BASE_THETA + 0.12, phi: 0.12, radius: 250, ty: 42 },
  drag: { theta: 0, yaw: 0, pitch: 0 },
  look: { pos: new THREE.Vector3(), target: new THREE.Vector3() },
  room: 'living',
  mouse: new THREE.Vector2(),
  viewOffset: 1,
  exposure: 0.52,
};
const INT_EXPOSURE = { day: 0.62, sunset: 0.8, night: 1.05 };

let world, apt, composer, gtao, finishPass, bloom;

function applyProjection() {
  const w = window.innerWidth, h = window.innerHeight, k = S.viewOffset;
  if (k < 0.001) { camera.clearViewOffset(); camera.aspect = w / h; }
  else if (isMobile()) {
    const fullH = h * (1 + 0.55 * k);
    camera.aspect = w / fullH;
    camera.setViewOffset(w, fullH, 0, h * 0.55 * k, w, h);
  } else {
    // push the tower right of centre, between the home panel (left) and the floor rail (right)
    const fullW = w * (1 + 0.2 * k);
    camera.aspect = fullW / h;
    camera.setViewOffset(fullW, h, 0, 0, w, h);
  }
  camera.updateProjectionMatrix();
}

function orbitPos(o = S.orbit, out = new THREE.Vector3()) {
  const th = o.theta + S.drag.theta;
  const r = o.radius * (isMobile() ? 1.9 : 1);
  return out.set(r * Math.cos(o.phi) * Math.sin(th), o.ty + r * Math.sin(o.phi), r * Math.cos(o.phi) * Math.cos(th));
}
const unitTheta = (u) => BASE_THETA + Math.atan2(u.dir[0], u.dir[1]) + (u.span === 'full' ? 0.12 : 0.22);
const aptToWorld = (v) => apt.root.localToWorld(v.clone());

/* ================================================================== *
 *  SELECTION                                                          *
 * ================================================================== */
function setLevel(L) {
  L = clamp(L, 1, D.FLOORS);
  if (S.unit && D.byId[S.unit].level === L) return;
  const cur = S.unit ? D.byId[S.unit] : null;
  const list = D.unitsOn(L);
  const same = cur && list.find((u) => u.view === cur.view);
  const best = same || list.find((u) => D.matches(u)) || list.find((u) => u.status === 'available') || list[0];
  selectUnit(best.id, { rotate: false });
}

function selectUnit(id, { rotate = true } = {}) {
  const u = D.byId[id];
  if (!u) return;
  S.unit = id; S.level = u.level;
  UI.renderFloorSummary(u.level);
  UI.renderFloorPlan($('floorPlan'), u.level, id, S.filterOn, (pid) => selectUnit(pid));
  UI.updateRail(u.level, S.filterOn ? S.floorMatch : null);
  UI.renderUnitCard($('unitCard'), u, unitHandlers);
  document.querySelectorAll('#matchList li').forEach((li) => li.classList.toggle('sel', li.dataset.id === id));
  history.replaceState(null, '', `#unit=${encodeURIComponent(id)}`);
  if (rotate && S.mode === 'tower') {
    const from = S.orbit.theta + S.drag.theta;
    let to = unitTheta(u);
    to = from + Math.atan2(Math.sin(to - from), Math.cos(to - from));
    S.drag.theta = 0;
    tween(1400, (t) => { S.orbit.theta = lerp(from, to, t); });
  }
}

const unitHandlers = {
  tour: (u) => enterUnit(u),
  list: (u) => {
    D.toggleShortlist(u.id);
    refreshShortlist();
    if (S.mode === 'interior') UI.renderTourInfo(u, unitHandlers); else UI.renderUnitCard($('unitCard'), u, unitHandlers);
    UI.toast(D.shortlist.has(u.id) ? `Residence ${u.id} saved to your shortlist` : 'Removed from shortlist');
  },
  plan: (u) => UI.openPlan(u),
  share: async (u) => {
    const url = `${location.origin}${location.pathname}#unit=${encodeURIComponent(u.id)}`;
    try { await navigator.clipboard.writeText(url); UI.toast('Link copied: it opens this home directly'); } catch { prompt('Copy this link', url); }
  },
  enquire: (u) => UI.openLead([u]),
};

function refreshShortlist() { $('shortlistCount').textContent = D.shortlist.size; }

/* ---------- filters ---------- */
function filtersDefault() {
  return D.filters.beds === 'any' && D.filters.views.size === 4 && D.filters.maxPrice === Infinity;
}
function applyFilters() {
  const list = D.units.filter(D.matches).sort((a, b) => a.price - b.price);
  S.floorMatch = [];
  list.forEach((u) => { S.floorMatch[u.level] = true; });
  S.filterOn = !$('filters').classList.contains('hidden') || !filtersDefault();
  UI.renderMatches(list, S.unit, (id) => selectUnit(id));
  if (S.unit) {
    UI.renderFloorPlan($('floorPlan'), S.level, S.unit, S.filterOn, (pid) => selectUnit(pid));
    UI.updateRail(S.level, S.filterOn ? S.floorMatch : null);
  }
}
function budgetLabel() {
  const k = +$('budget').value / 100;
  D.filters.maxPrice = k >= 1 ? Infinity : D.minListPrice + (D.maxListPrice - D.minListPrice) * k * k;
  $('budgetVal').textContent = k >= 1 ? 'any' : D.fmt(D.filters.maxPrice, { short: true });
}
function initFilters() {
  $('viewChecks').innerHTML = Object.entries(D.VIEWS).map(([k, v]) => `<label><input type="checkbox" data-view="${k}" checked /> ${v.label} <span class="hint">+${Math.round((v.premium - 1) * 100)}%</span></label>`).join('');
  $('bedChips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-beds]'); if (!b) return;
    D.filters.beds = b.dataset.beds;
    $('bedChips').querySelectorAll('.chip').forEach((c) => c.classList.toggle('is-active', c === b));
    applyFilters();
  });
  $('viewChecks').addEventListener('change', (e) => {
    const v = e.target.dataset.view;
    if (e.target.checked) D.filters.views.add(v); else D.filters.views.delete(v);
    applyFilters();
  });
  $('budget').addEventListener('input', () => { budgetLabel(); applyFilters(); });
  $('availOnly').addEventListener('change', (e) => { D.filters.availableOnly = e.target.checked; applyFilters(); });
  budgetLabel();
}

/* ================================================================== *
 *  FLY-IN / FLY-OUT                                                   *
 * ================================================================== */
function setMode(m) {
  S.mode = m;
  document.body.className = `mode-${m}`;
}
function showTowerUI(on) {
  UI.show('floorPanel', on);
  UI.show('floorRail', on);
  $('floorTag').style.opacity = on ? 1 : 0;
  if (!on) { UI.show('filters', false); $('filterBtn').classList.remove('is-on'); }
}
function showInteriorUI(on) {
  ['backBtn', 'miniCard', 'tourNav', 'tourInfo'].forEach((id) => UI.show(id, on));
  $('hotspots').style.display = on ? '' : 'none';
  if (!on) UI.show('tip', false);
}

// Interior reflections use the scene's own sky environment (the same light that
// comes through the glass), scaled down so lacquer, stone and brass stay subtle.
function captureInteriorEnv() {
  const tex = world.scene.environment;
  const k = { day: 0.5, sunset: 0.45, night: 0.3 }[world.state.preset] ?? 0.45;
  apt.mats.forEach((m) => {
    if (m.userData.envBase === undefined) m.userData.envBase = m.envMapIntensity;
    if (m.envMap !== tex) { m.envMap = tex; m.needsUpdate = true; }
    m.envMapIntensity = m.userData.envBase * k;
  });
}

function placeApartment(u) {
  const { local, normal } = unitFrame(u);
  apt.setUnit(u);
  apt.root.position.copy(local);
  apt.root.position.y += 0.08;
  apt.root.rotation.y = Math.atan2(normal.x, normal.z);
  apt.root.updateMatrixWorld(true);
}

async function enterUnit(u) {
  if (S.mode !== 'tower') return;
  setMode('flying');
  S.follow = 'orbit';
  showTowerUI(false);
  placeApartment(u);
  apt.root.visible = true;
  apt.setLights(true, world.state.preset);
  const fl = world.floors[u.level];

  // 1. orbit round to the side of the tower this home faces, and drop to its level
  const o = S.orbit, o0 = { ...o, theta: o.theta + S.drag.theta };
  S.drag.theta = 0;
  let to = unitTheta(u) - (u.span === 'full' ? 0.12 : 0.22);
  to = o0.theta + Math.atan2(Math.sin(to - o0.theta), Math.cos(to - o0.theta));
  const vo0 = S.viewOffset;
  await tween(1800, (t) => {
    o.theta = lerp(o0.theta, to, t);
    o.ty = lerp(o0.ty, D.floorY(u.level) + 1.6, t);
    o.radius = lerp(o0.radius, 95, t);
    o.phi = lerp(o0.phi, 0.04, t);
    S.viewOffset = lerp(vo0, 0, t);
  });

  // 2. approach the facade while its glass clears to reveal the furnished home
  S.follow = 'manual';
  const facade = aptToWorld(new THREE.Vector3(0, 1.5, 0));
  const p0 = camera.position.clone();
  const p1 = aptToWorld(new THREE.Vector3(0, 1.9, 16));
  const lookFrom = new THREE.Vector3(0, o.ty, 0);
  captureInteriorEnv();
  const expo0 = S.exposure;
  const expo1 = INT_EXPOSURE[world.state.preset];
  await tween(1500, (t) => {
    camera.position.lerpVectors(p0, p1, t);
    camera.lookAt(new THREE.Vector3().lerpVectors(lookFrom, facade, t));
    fl.coreMat.opacity = lerp(1, 0.1, t);
    S.exposure = lerp(expo0, (expo0 + expo1) / 2, t);
  });
  fl.coreMat.depthWrite = false;

  // 3. glide through the glass into the living room
  world.fitShadow(aptToWorld(new THREE.Vector3(0, 1.4, -4)), 13);
  camera.near = 0.05;
  const R = apt.ROOMS.living;
  const pts = [new THREE.Vector3(0, 1.9, 16), new THREE.Vector3(0.4, 1.75, 5), new THREE.Vector3(1.6, 1.65, 0.6), R.pos].map(aptToWorld);
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const lk0 = facade.clone(), lk1 = aptToWorld(R.look);
  if (!LOW) gtao.enabled = true;
  await tween(3000, (t) => {
    curve.getPoint(t, camera.position);
    camera.lookAt(new THREE.Vector3().lerpVectors(lk0, lk1, easeOut(t)));
    camera.fov = lerp(34, 58, t);
    S.exposure = lerp((expo0 + expo1) / 2, expo1, t);
  });

  S.look.pos.copy(R.pos); S.look.target.copy(R.look);
  S.drag.yaw = S.drag.pitch = 0;
  S.room = 'living';
  setMode('interior');
  S.follow = 'interior';
  buildInteriorHUD(u);
  showInteriorUI(true);
}

async function backToTower() {
  if (S.mode !== 'interior') return;
  const u = D.byId[S.unit];
  setMode('flying');
  S.follow = 'manual';
  showInteriorUI(false);
  roomToken++;
  const fl = world.floors[u.level];
  gtao.enabled = false;

  // out through the glass
  const cur = S.look.pos.clone();
  const pts = [cur];
  const fromRoom = apt.roomAt(cur.x, cur.z);
  if (!['living', 'kitchen', 'terrace'].includes(fromRoom)) pts.push(...[...apt.ROOMS[fromRoom].via].reverse());
  if (fromRoom !== 'terrace') pts.push(new THREE.Vector3(0.6, 1.7, -1.2));
  pts.push(new THREE.Vector3(0, 1.9, 6), new THREE.Vector3(0, 2.4, 22));
  const curve = new THREE.CatmullRomCurve3(dedupe(pts).map(aptToWorld), false, 'centripetal');
  const lk0 = camera.position.clone().add(camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(4));
  const lk1 = aptToWorld(new THREE.Vector3(0, 1.5, 0));
  const expo0 = S.exposure, fov0 = camera.fov;
  await tween(2600, (t) => {
    curve.getPoint(t, camera.position);
    camera.lookAt(new THREE.Vector3().lerpVectors(lk0, lk1, ease(t)));
    camera.fov = lerp(fov0, 34, t);
    fl.coreMat.opacity = lerp(0.1, 1, clamp((t - 0.55) / 0.45, 0, 1));
    S.exposure = lerp(expo0, world.state.exposure, t);
  });
  fl.coreMat.depthWrite = true;
  fl.coreMat.opacity = 1;
  apt.root.visible = false;
  apt.setLights(false, world.state.preset);
  camera.near = 0.5;
  world.fitShadow(new THREE.Vector3(0, 45, 0), 95);

  // back out to the orbit, facing this home's side
  const o = S.orbit;
  Object.assign(o, { theta: unitTheta(u), phi: 0.12, radius: 250, ty: 42 });
  const p0 = camera.position.clone(), p1 = orbitPos();
  const l0 = lk1.clone(), l1 = new THREE.Vector3(0, o.ty, 0);
  await tween(2400, (t) => {
    camera.position.lerpVectors(p0, p1, t);
    camera.lookAt(new THREE.Vector3().lerpVectors(l0, l1, easeOut(t)));
    S.viewOffset = t;
  });
  S.follow = 'orbit';
  setMode('tower');
  showTowerUI(true);
}

/* ---------- interior navigation ---------- */
const ROOM_ORDER = ['living', 'kitchen', 'master', 'bath', 'bed2', 'terrace'];
function buildInteriorHUD(u) {
  UI.renderRoomChips(apt.ROOMS, ROOM_ORDER, 'living', (r) => goRoom(r));
  UI.renderMiniMap($('miniMap'), apt.ROOMS, 'living', (r) => goRoom(r));
  $('miniHead').innerHTML = `<b>Residence ${u.id}</b> · ${u.type} · ${D.VIEWS[u.view].label.toLowerCase()}`;
  UI.renderTourInfo(u, unitHandlers);
  buildHotspots();
}

function dedupe(pts) {
  return pts.filter((p, i) => i === 0 || p.distanceTo(pts[i - 1]) > 0.05);
}
let roomToken = 0;
async function moveTo(dest, look, toRoom) {
  const token = ++roomToken;
  const from = S.look.pos.clone();
  const fromRoom = apt.roomAt(from.x, from.z);
  const pts = [from];
  if (fromRoom !== toRoom) {
    if (fromRoom !== 'living' && fromRoom !== 'kitchen') pts.push(...[...apt.ROOMS[fromRoom].via].reverse());
    pts.push(...apt.ROOMS[toRoom].via);
  }
  pts.push(dest);
  const path = dedupe(pts);
  if (path.length < 2) return;
  const curve = new THREE.CatmullRomCurve3(path, false, 'centripetal');
  const dur = clamp((curve.getLength() / 2.2) * 1000, 1100, 4200);
  // bake the current drag into the starting look target
  const t0 = from.clone().add(currentLocalForward().multiplyScalar(3));
  S.drag.yaw = S.drag.pitch = 0;
  S.look.target.copy(t0);
  await tween(dur, (t) => {
    if (token !== roomToken) return;
    curve.getPoint(t, S.look.pos);
    S.look.target.lerpVectors(t0, look, ease(t));
  });
}
function goRoom(name) {
  if (S.mode !== 'interior' || !apt.ROOMS[name]) return;
  S.room = name;
  UI.setActiveChip(name);
  UI.show('tip', false);
  const R = apt.ROOMS[name];
  moveTo(R.pos.clone(), R.look.clone(), name);
}
function walkTo(local) {
  const x = clamp(local.x, -7.2, 7.2), z = clamp(local.z, -9.2, 1.3);
  const room = apt.roomAt(x, z);
  const dest = new THREE.Vector3(x, 1.6, z);
  const fwd = currentLocalForward(); fwd.y = 0; fwd.normalize();
  S.room = room;
  UI.setActiveChip(room);
  moveTo(dest, dest.clone().add(fwd.multiplyScalar(3)).setY(1.35), room);
}
function currentLocalForward() {
  const d = new THREE.Vector3().subVectors(S.look.target, S.look.pos);
  const yaw = Math.atan2(d.x, d.z) - S.drag.yaw;
  const pitch = Math.asin(clamp(d.y / (d.length() || 1), -1, 1)) - S.drag.pitch;
  return new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
}

/* ---------- hotspots ---------- */
let hsEls = [];
function buildHotspots() {
  const layer = $('hotspots');
  layer.innerHTML = '';
  hsEls = apt.hotspots.map((h) => {
    const b = document.createElement('button');
    b.className = 'hs'; b.type = 'button'; b.setAttribute('aria-label', h.t);
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      const tip = $('tip');
      tip.innerHTML = `<b>${h.t}</b>${h.d}`;
      const r = b.getBoundingClientRect();
      tip.style.left = `${clamp(r.left + 20, 10, window.innerWidth - 270)}px`;
      tip.style.top = `${clamp(r.top - 20, 70, window.innerHeight - 160)}px`;
      UI.show('tip', true);
    });
    layer.appendChild(b);
    return { h, el: b, local: new THREE.Vector3(...h.p) };
  });
}
const tmpV = new THREE.Vector3();
function updateHotspots() {
  const camLocal = S.look.pos;
  const room = apt.roomAt(camLocal.x, camLocal.z);
  hsEls.forEach((o) => {
    const near = o.local.distanceTo(camLocal) < 7.5
      && (o.h.room === room || (room === 'living' && o.h.room === 'kitchen') || (room === 'terrace' && o.h.room === 'living'));
    tmpV.copy(aptToWorld(o.local)).project(camera);
    const vis = near && tmpV.z < 1 && Math.abs(tmpV.x) < 0.95 && Math.abs(tmpV.y) < 0.9;
    o.el.style.opacity = vis ? 1 : 0;
    o.el.style.pointerEvents = vis ? 'auto' : 'none';
    if (vis) o.el.style.transform = `translate(${(tmpV.x * 0.5 + 0.5) * window.innerWidth}px, ${(-tmpV.y * 0.5 + 0.5) * window.innerHeight}px)`;
  });
}

/* ================================================================== *
 *  INPUT                                                              *
 * ================================================================== */
const raycaster = new THREE.Raycaster();
const ptr = { down: false, moved: false, sx: 0, sy: 0, lx: 0, ly: 0 };
canvas.addEventListener('pointerdown', (e) => {
  ptr.down = true; ptr.moved = false;
  ptr.sx = ptr.lx = e.clientX; ptr.sy = ptr.ly = e.clientY;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  S.mouse.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  if (ptr.down) {
    const dx = e.clientX - ptr.lx, dy = e.clientY - ptr.ly;
    ptr.lx = e.clientX; ptr.ly = e.clientY;
    if (Math.hypot(e.clientX - ptr.sx, e.clientY - ptr.sy) > 6) ptr.moved = true;
    if (ptr.moved && S.mode === 'interior') {
      S.drag.yaw += dx * 0.0035;
      S.drag.pitch = clamp(S.drag.pitch + dy * 0.0025, -0.6, 0.6);
      UI.show('tip', false);
    } else if (ptr.moved && S.mode === 'tower') {
      S.drag.theta = clamp(S.drag.theta - dx * 0.003, -1.6, 1.6);
    }
  } else if (S.mode === 'tower' && e.pointerType === 'mouse') pickFloor();
});
canvas.addEventListener('pointerup', (e) => {
  ptr.down = false;
  if (ptr.moved) return;
  S.mouse.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  if (S.mode === 'tower') {
    const L = pickFloor();
    if (L) setLevel(L);
  } else if (S.mode === 'interior') {
    UI.show('tip', false);
    raycaster.setFromCamera(S.mouse, camera);
    const hit = raycaster.intersectObjects(apt.floors, false)[0];
    if (hit) walkTo(apt.root.worldToLocal(hit.point.clone()));
  }
});
function pickFloor() {
  raycaster.setFromCamera(S.mouse, camera);
  const hit = raycaster.intersectObjects(world.hitMeshes, false)[0];
  S.hover = hit ? hit.object.userData.level : null;
  canvas.style.cursor = S.hover ? 'pointer' : 'grab';
  return S.hover;
}
let wheelAcc = 0;
window.addEventListener('wheel', (e) => {
  if (S.mode !== 'tower' || e.target !== canvas) return;
  wheelAcc += e.deltaY;
  if (Math.abs(wheelAcc) > 80) { setLevel(S.level + (wheelAcc < 0 ? 1 : -1)); wheelAcc = 0; }
}, { passive: true });

window.addEventListener('keydown', (e) => {
  if (e.target.matches('input, select, textarea')) return;
  const open = document.querySelector('.modal:not(.hidden)');
  if (open) { if (e.key === 'Escape') open.classList.add('hidden'); return; }
  if (S.mode === 'tower') {
    const u = S.unit && D.byId[S.unit];
    if (e.key === 'ArrowUp') setLevel(S.level + 1);
    if (e.key === 'ArrowDown') setLevel(S.level - 1);
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && u) {
      const list = D.unitsOn(u.level);
      const i = list.indexOf(u);
      selectUnit(list[(i + (e.key === 'ArrowRight' ? 1 : list.length - 1)) % list.length].id);
    }
    if (e.key === 'Enter' && u) enterUnit(u);
    if (e.key === 'Escape') { UI.show('filters', false); $('filterBtn').classList.remove('is-on'); applyFilters(); }
  } else if (S.mode === 'interior') {
    if (e.key === 'Escape') backToTower();
    const n = parseInt(e.key, 10);
    if (n >= 1 && n <= ROOM_ORDER.length) goRoom(ROOM_ORDER[n - 1]);
  }
});

/* ---------- top bar & modals ---------- */
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => {
  UI.show(b.dataset.close, false);
  if (b.dataset.close === 'filters') { $('filterBtn').classList.remove('is-on'); applyFilters(); }
}));
document.querySelectorAll('.modal').forEach((m) => m.addEventListener('click', (e) => { if (e.target === m) m.classList.add('hidden'); }));
$('filterBtn').addEventListener('click', () => {
  if (S.mode !== 'tower') return;
  const open = $('filters').classList.contains('hidden');
  UI.show('filters', open);
  $('filterBtn').classList.toggle('is-on', open);
  applyFilters();
});
const shortlistHandlers = {
  view: (id) => { UI.show('listModal', false); if (S.mode === 'tower') selectUnit(id); },
  remove: (id) => { D.toggleShortlist(id); refreshShortlist(); UI.openShortlist(shortlistHandlers); if (S.unit && S.mode === 'tower') UI.renderUnitCard($('unitCard'), D.byId[S.unit], unitHandlers); },
  enquire: (list) => { UI.show('listModal', false); UI.openLead(list); },
};
$('shortlistBtn').addEventListener('click', () => UI.openShortlist(shortlistHandlers));
$('registerBtn').addEventListener('click', () => UI.openLead(S.unit ? [D.byId[S.unit]] : []));
$('upBtn').addEventListener('click', () => setLevel(S.level + 1));
$('downBtn').addEventListener('click', () => setLevel(S.level - 1));
$('backBtn').addEventListener('click', () => backToTower());
$('currency').value = D.money.cur;
$('currency').addEventListener('change', (e) => {
  D.money.cur = e.target.value;
  localStorage.setItem('aurelia-cur', D.money.cur);
  budgetLabel();
  if (S.unit) {
    if (S.mode === 'interior') UI.renderTourInfo(D.byId[S.unit], unitHandlers);
    else selectUnit(S.unit, { rotate: false });
  }
  applyFilters();
});
document.querySelectorAll('[data-tod]').forEach((b) => b.addEventListener('click', () => {
  if (S.mode === 'flying' || S.mode === 'intro') return;
  document.querySelectorAll('[data-tod]').forEach((x) => x.classList.toggle('is-on', x === b));
  world.setTimeOfDay(b.dataset.tod);
  if (S.mode === 'interior') {
    apt.setLights(true, b.dataset.tod);
    captureInteriorEnv();
    S.exposure = INT_EXPOSURE[b.dataset.tod];
  } else S.exposure = world.state.exposure;
}));
$('leadForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.target));
  data.units = e.target.dataset.units;
  data.at = new Date().toISOString();
  const leads = JSON.parse(localStorage.getItem('aurelia-leads') || '[]');
  leads.push(data);
  localStorage.setItem('aurelia-leads', JSON.stringify(leads));
  $('formMsg').textContent = `Thank you, ${String(data.name).split(' ')[0]}. We'll contact you by ${String(data.contact).toLowerCase()} shortly.`;
  e.target.reset();
});

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (composer) composer.setSize(window.innerWidth, window.innerHeight);
  if (finishPass) finishPass.uniforms.uRes.value.set(window.innerWidth, window.innerHeight);
});

/* ================================================================== *
 *  FRAME LOOP                                                         *
 * ================================================================== */
const clock = new THREE.Clock();
const desired = new THREE.Vector3();
const gold = new THREE.Color(1.0, 0.62, 0.22);
let perf = { acc: 0, n: 0 };

function frame() {
  const now = performance.now();
  const dt = Math.min(clock.getDelta(), 0.05);
  const time = clock.elapsedTime;

  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i];
    const k = clamp((now - tw.t0) / tw.dur, 0, 1);
    tw.update(tw.e(k));
    if (k >= 1) { tweens.splice(i, 1); tw.res(); }
  }

  if (S.follow === 'orbit') {
    orbitPos(S.orbit, desired);
    if (S.mode === 'tower') {
      desired.x += Math.sin(time * 0.13) * 3 + S.mouse.x * 3;
      desired.y += Math.sin(time * 0.1) * 1.2 + S.mouse.y * 2;
      camera.position.lerp(desired, 1 - Math.pow(0.002, dt));
    } else camera.position.copy(desired);
    camera.lookAt(0, S.orbit.ty, 0);
  } else if (S.follow === 'interior') {
    const fwd = currentLocalForward();
    const p = S.look.pos.clone();
    p.y += Math.sin(time * 0.8) * 0.008;
    camera.position.copy(aptToWorld(p));
    camera.lookAt(aptToWorld(p.add(fwd)));
    UI.updateMiniMarker(S.look.pos.x, S.look.pos.z, Math.atan2(fwd.x, fwd.z), apt.roomAt(S.look.pos.x, S.look.pos.z));
    updateHotspots();
  }
  applyProjection();

  // floors: lit windows, filter matches, hover and selection glows
  const towerUI = S.mode === 'tower';
  const k = 1 - Math.pow(0.004, dt);
  const u = S.unit && D.byId[S.unit];
  for (let L = 1; L <= D.FLOORS; L++) {
    const f = world.floors[L];
    const inside = !towerUI && u && u.level === L && S.mode !== 'intro';
    const sel = towerUI && L === S.level;
    f.coreMat.emissiveIntensity = lerp(f.coreMat.emissiveIntensity, inside ? 0 : world.state.windowGlow * (sel ? 1.8 : 1), k);
    f.slabMat.emissive.copy(gold);
    f.slabMat.emissiveIntensity = lerp(f.slabMat.emissiveIntensity, towerUI && S.filterOn && S.floorMatch[L] ? 0.5 : 0, k);
  }
  const hoverL = S.hover || S.level;
  world.floorGlow.position.y = lerp(world.floorGlow.position.y || D.floorY(hoverL), D.floorY(hoverL), 1 - Math.pow(0.0005, dt));
  world.glowMat.opacity = lerp(world.glowMat.opacity, towerUI && S.hover && S.hover !== S.level ? 0.35 : 0, k);
  if (u) {
    const key = u.span === 'full' ? 'full' : D.unitsOn(u.level).length === 2 ? `${u.view}:wide` : u.view;
    world.unitGlow.geometry = world.unitGlowGeos[key];
    world.unitGlow.position.y = D.floorY(u.level);
  }
  world.unitGlowMat.opacity = lerp(world.unitGlowMat.opacity, towerUI ? 0.55 + Math.sin(time * 2.6) * 0.12 : 0, k);

  // floor tag beside the tower
  if (towerUI) {
    const L = S.hover || S.level;
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    tmpV.set(0, D.floorY(L) + 1.5, 0).addScaledVector(right, 17).project(camera);
    $('floorTag').style.transform = `translate(${(tmpV.x * 0.5 + 0.5) * window.innerWidth}px, ${(-tmpV.y * 0.5 + 0.5) * window.innerHeight - 9}px)`;
    const s = D.floorSummary(L);
    $('floorTagText').textContent = `Level ${L} · ${s.available ? `${s.available} available` : 'sold out'}`;
  }

  renderer.toneMappingExposure = lerp(renderer.toneMappingExposure, S.exposure, 1 - Math.pow(0.02, dt));
  world.update(time, camera.position);
  finishPass.uniforms.uTime.value = time;
  composer.render(dt);

  // adaptive resolution: keep the view above ~28 fps
  perf.acc += dt; perf.n++;
  if (perf.acc > 2.5) {
    const avg = perf.acc / perf.n;
    if (avg > 0.036 && pixelRatio > 0.8) {
      pixelRatio = Math.max(0.75, pixelRatio - 0.25);
      renderer.setPixelRatio(pixelRatio);
      composer.setPixelRatio(pixelRatio);
    }
    perf = { acc: 0, n: 0 };
  }
  requestAnimationFrame(frame);
}

/* ================================================================== *
 *  BOOT                                                               *
 * ================================================================== */
const FinishShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime; uniform vec2 uRes; varying vec2 vUv;
    float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float d = distance(vUv, vec2(0.5));
      // gentle grade: a little saturation and contrast, warm highlights, cool shadows
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = mix(vec3(l), c.rgb, 1.1);
      c.rgb = clamp((c.rgb - 0.5) * 1.05 + 0.5, 0.0, 1.0);
      c.rgb += vec3(0.010, 0.004, -0.008) * smoothstep(0.55, 1.0, l) + vec3(-0.006, 0.0, 0.010) * (1.0 - smoothstep(0.0, 0.35, l));
      c.rgb *= mix(1.0, 0.84, smoothstep(0.5, 1.0, d));
      c.rgb += (h(vUv * uRes + fract(uTime) * 100.0) - 0.5) * 0.016;
      gl_FragColor = c;
    }`,
};

async function boot() {
  progress(0.05, 'Building the tower…');
  await nextFrame();
  world = buildWorld(renderer, (p) => progress(0.05 + p * 0.45));
  progress(0.5, 'Furnishing the residences…');
  await nextFrame();
  apt = buildApartment((p) => progress(0.5 + p * 0.3));
  apt.root.visible = false;
  world.tower.add(apt.root);
  apt.setLights(false, 'sunset');

  progress(0.82, 'Setting the light…');
  await nextFrame();
  world.setTimeOfDay('sunset');
  S.exposure = world.state.exposure;
  renderer.toneMappingExposure = S.exposure;
  world.fitShadow(new THREE.Vector3(0, 45, 0), 95);

  const rt = new THREE.WebGLRenderTarget(window.innerWidth * pixelRatio, window.innerHeight * pixelRatio, { type: THREE.HalfFloatType, samples: LOW ? 0 : 4 });
  composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(world.scene, camera));
  gtao = new GTAOPass(world.scene, camera, window.innerWidth, window.innerHeight);
  gtao.updateGtaoMaterial({ radius: 0.5, distanceExponent: 1.2, thickness: 1.2, scale: 1.1, samples: 16 });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
  gtao.blendIntensity = 0.85;
  gtao.enabled = false;
  const gtaoRender = gtao.render.bind(gtao);
  gtao.render = (...a) => { const wv = world.water.visible; world.water.visible = false; gtaoRender(...a); world.water.visible = wv; };
  composer.addPass(gtao);
  bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.28, 0.6, 1.1);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  finishPass = new ShaderPass(FinishShader);
  composer.addPass(finishPass);

  // compile everything once so the first fly-in does not hitch
  orbitPos(S.orbit, camera.position);
  camera.lookAt(0, S.orbit.ty, 0);
  applyProjection();
  progress(0.9, 'Compiling shaders…');
  await nextFrame();
  apt.root.visible = true;
  renderer.compile(world.scene, camera);
  apt.root.visible = false;
  progress(1, 'Welcome');

  UI.renderRail((L) => setLevel(L));
  initFilters();
  applyFilters();
  refreshShortlist();
  showInteriorUI(false);

  // deep link (#unit=14B) or a sensible default
  const hashId = decodeURIComponent((location.hash.match(/unit=([^&]+)/) || [])[1] || '');
  const start = D.byId[hashId] || D.unitsOn(12).find((x) => x.status === 'available') || D.unitsOn(12)[0];

  // intro sweep
  const o = S.orbit;
  const end = { ...o, theta: D.byId[hashId] ? unitTheta(start) : o.theta };
  Object.assign(o, { theta: end.theta + 0.9, phi: 0.45, radius: 420, ty: 25 });
  requestAnimationFrame(frame);
  await wait(500);
  $('intro').classList.add('done');
  await tween(4200, (t) => {
    o.theta = lerp(end.theta + 0.9, end.theta, t);
    o.phi = lerp(0.45, end.phi, t);
    o.radius = lerp(420, end.radius, t);
    o.ty = lerp(25, end.ty, t);
  });
  setMode('tower');
  selectUnit(start.id, { rotate: false });
  showTowerUI(true);
  if (D.byId[hashId]) UI.toast(`Showing Residence ${hashId}`);
}

boot().catch((err) => {
  console.error(err);
  $('introStep').textContent = 'Sorry, this device could not start the 3D view.';
});
