import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { Water } from 'three/addons/objects/Water.js';
import * as TX from './textures.js';
import { FLOORS, FLOOR_H, BASE_Y, floorY, VIEWS } from './data.js';

const rand = TX.rng(7);

/* ---------- Orientation ---------- */
// The tower group is rotated so that local +z (marina side) faces the default camera.
export const F = new THREE.Vector3(0.34, 0, 0.94).normalize();
export const BASE_THETA = Math.atan2(F.x, F.z);

export const CORE = 11;            // half-size of the glass core (superellipse)
export const CORE_N = 6;           // flatness of the core: flat facades with rounded corners
const SLAB = 13.6;
const SLAB_H = 0.38;

export function superPoint(theta, a, n) {
  const c = Math.cos(theta), s = Math.sin(theta);
  const e = 2 / n;
  return [a * Math.sign(c) * Math.pow(Math.abs(c), e), a * Math.sign(s) * Math.pow(Math.abs(s), e)];
}
function slabOutline(L, scale = 1, n = 160) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const th = (i / n) * Math.PI * 2;
    const [x, z] = superPoint(th, SLAB, 4);
    const f = 1 + 0.045 * Math.sin(4 * th + L * 0.5) + 0.02 * Math.sin(7 * th - L * 0.3);
    pts.push(new THREE.Vector2(x * f * scale, z * f * scale));
  }
  return pts;
}
function coreOutline(scale = 1, n = 192, filter) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const th = (i / n) * Math.PI * 2;
    if (filter && !filter(th)) continue;
    const [x, z] = superPoint(th, CORE * scale, CORE_N);
    pts.push(new THREE.Vector2(x, z));
  }
  return pts;
}

/* Vertical strip through a list of points: used for glass, balustrades, glows.
 * Points are (x, z) in tower-local space; returns geometry from y=0 to y=h. */
function strip(pts, h, closed = false) {
  const pos = [], uv = [], idx = [];
  let len = 0;
  const lens = [0];
  for (let i = 1; i < pts.length; i++) { len += pts[i].distanceTo(pts[i - 1]); lens.push(len); }
  if (closed) len += pts[0].distanceTo(pts[pts.length - 1]);
  const list = closed ? [...pts, pts[0]] : pts;
  if (closed) lens.push(len);
  list.forEach((p, i) => {
    pos.push(p.x, 0, p.y, p.x, h, p.y);
    const u = lens[i] / len;
    uv.push(u, 0, u, 1);
  });
  for (let i = 0; i < list.length - 1; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/* ================================================================== */
export function buildWorld(renderer, onProgress = () => {}) {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xd9b8a0, 0.00026);
  const pmrem = new THREE.PMREMGenerator(renderer);

  /* ---------- Sky, sun, stars ---------- */
  const sky = new Sky();
  sky.scale.setScalar(15000);
  scene.add(sky);
  const envScene = new THREE.Scene();
  const envSky = new Sky();
  envSky.scale.setScalar(50);
  envScene.add(envSky);

  const starGeo = new THREE.BufferGeometry();
  const sp = [];
  for (let i = 0; i < 2500; i++) {
    const th = rand() * Math.PI * 2, y = 0.04 + rand() * 0.96;
    const r = Math.sqrt(1 - y * y);
    sp.push(Math.cos(th) * r * 9000, y * 9000, Math.sin(th) * r * 9000);
  }
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
  scene.add(stars);

  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xbcd2ea, 0x6b4c3a, 0.6);
  scene.add(hemi);

  /* ---------- Water ---------- */
  const water = new Water(new THREE.PlaneGeometry(30000, 30000), {
    textureWidth: 1024, textureHeight: 1024,
    waterNormals: TX.waterNormals(),
    sunDirection: new THREE.Vector3(), sunColor: 0xffffff, waterColor: 0x0b2a3a,
    distortionScale: 2.2, fog: true,
  });
  water.rotation.x = -Math.PI / 2;
  water.material.uniforms.size.value = 2.5;
  scene.add(water);
  onProgress(0.15);

  /* ---------- Tower ---------- */
  const tower = new THREE.Group();
  tower.rotation.y = BASE_THETA;
  scene.add(tower);

  const white = new THREE.MeshStandardMaterial({ color: 0xf1ede6, roughness: 0.45 });
  const railGlass = new THREE.MeshPhysicalMaterial({ color: 0xcfe3ea, roughness: 0.05, metalness: 0, transmission: 0, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false });
  const steel = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.3, metalness: 1 });

  const corePts = coreOutline();
  const coreGeo = strip(corePts, FLOOR_H - SLAB_H);
  const perimeter = corePts.reduce((s, p, i) => (i ? s + p.distanceTo(corePts[i - 1]) : 0), 0);
  const panes = Math.round(perimeter / 1.5);

  const floors = [];     // per level: { core, coreMat, slabMat }
  const hitMeshes = [];
  const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false, side: THREE.DoubleSide });
  const hitGeo = strip(coreOutline(1.18), FLOOR_H, false);

  function addSlab(L, y, scale = 1, depth = SLAB_H) {
    const shape = new THREE.Shape(slabOutline(L, scale));
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.08, bevelSegments: 2, curveSegments: 2 });
    g.rotateX(Math.PI / 2);
    const mat = white.clone();
    const m = new THREE.Mesh(g, mat);
    m.position.y = y;
    m.castShadow = m.receiveShadow = true;
    tower.add(m);
    return { mesh: m, mat };
  }

  // podium and lobby
  const podShape = new THREE.Shape(slabOutline(0, 1.55));
  const podGeo = new THREE.ExtrudeGeometry(podShape, { depth: 1.4, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.3, bevelSegments: 3 });
  podGeo.rotateX(Math.PI / 2);
  const podium = new THREE.Mesh(podGeo, white);
  podium.position.y = 1.4 + 1.2;
  podium.receiveShadow = true;
  tower.add(podium);
  const lobbyTx = TX.facade(99, panes, 1);
  const lobbyMat = new THREE.MeshStandardMaterial({ map: lobbyTx.tint, emissiveMap: lobbyTx.glow, emissive: 0xffffff, emissiveIntensity: 1, metalness: 0.9, roughness: 0.06 });
  const lobby = new THREE.Mesh(strip(coreOutline(1.05), BASE_Y - 2.6), lobbyMat);
  lobby.position.y = 2.6;
  tower.add(lobby);

  const downlights = [];
  for (let L = 1; L <= FLOORS + 1; L++) {
    const y = floorY(L);
    const slab = addSlab(L, y, 1);
    if (L === FLOORS + 1) { floors[L] = { slabMat: slab.mat }; break; }

    // glass balustrade + handrail
    const outline = slabOutline(L, 0.985, 120);
    const rail = new THREE.Mesh(strip(outline, 1.1, true), railGlass);
    rail.position.y = y;
    tower.add(rail);
    const curve = new THREE.CatmullRomCurve3(outline.map((p) => new THREE.Vector3(p.x, 0, p.y)), true);
    const hand = new THREE.Mesh(new THREE.TubeGeometry(curve, 160, 0.035, 5, true), steel);
    hand.position.y = y + 1.1;
    tower.add(hand);
    // soffit downlights under the slab
    outline.forEach((p, i) => { if (i % 3 === 0) downlights.push(new THREE.Vector3(p.x * 0.93, y - SLAB_H - 0.11, p.y * 0.93)); });

    const fx = TX.facade(L * 31 + 5, panes, 0.42);
    fx.tint.offset.x = fx.glow.offset.x = rand();
    const coreMat = new THREE.MeshStandardMaterial({
      map: fx.tint, emissiveMap: fx.glow, emissive: 0xffffff, emissiveIntensity: 1,
      metalness: 0.92, roughness: 0.05, transparent: true, opacity: 1,
    });
    const core = new THREE.Mesh(coreGeo, coreMat);
    core.position.y = y;
    core.castShadow = true; core.receiveShadow = true;
    tower.add(core);

    const hit = new THREE.Mesh(hitGeo, hitMat);
    hit.position.y = y - 0.2;
    hit.userData.level = L;
    tower.add(hit);
    hitMeshes.push(hit);
    floors[L] = { core, coreMat, slabMat: slab.mat, glowBase: 1 };
  }
  // the slab under level 1 doubles as the lobby roof: already added by L=1

  const dlMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0, 0, 0) });
  const dlGeo = new THREE.CircleGeometry(0.09, 10);
  dlGeo.rotateX(Math.PI / 2);
  const dl = new THREE.InstancedMesh(dlGeo, dlMat, downlights.length);
  const m4 = new THREE.Matrix4();
  downlights.forEach((p, i) => { m4.makeTranslation(p.x, p.y, p.z); dl.setMatrixAt(i, m4); });
  tower.add(dl);

  // crown: roof pavilion, open frame and canopy
  const top = floorY(FLOORS + 1);
  const pavMat = new THREE.MeshStandardMaterial({ color: 0x2b3a44, metalness: 0.95, roughness: 0.08 });
  const pav = new THREE.Mesh(strip(coreOutline(0.55), 3.4), pavMat);
  pav.position.y = top;
  tower.add(pav);
  const canopy = addSlab(FLOORS + 3, top + 4.6, 1.04, 0.55);
  canopy.mesh.castShadow = true;
  slabOutline(FLOORS + 3, 1.0, 48).forEach((p) => {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.3, 4.6, 0.3), white);
    fin.position.set(p.x, top + 2.3, p.y);
    fin.castShadow = true;
    tower.add(fin);
  });
  onProgress(0.35);

  /* ---------- glows for the hovered floor and selected unit ---------- */
  const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.72, 0.32), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const floorGlow = new THREE.Mesh(strip(coreOutline(1.01), FLOOR_H - SLAB_H - 0.05), glowMat);
  tower.add(floorGlow);
  const unitGlowMat = glowMat.clone();
  unitGlowMat.color = new THREE.Color(1.6, 1.1, 0.5);
  const unitGlowGeos = {};
  for (const [key, v] of Object.entries(VIEWS)) {
    const a = Math.atan2(v.dir[1], v.dir[0]);
    const within = (th, span) => Math.abs(Math.atan2(Math.sin(th - a), Math.cos(th - a))) < span;
    unitGlowGeos[key] = strip(coreOutline(1.012, 384, (th) => within(th, 0.62)), FLOOR_H - SLAB_H - 0.05);
    unitGlowGeos[key + ':wide'] = strip(coreOutline(1.012, 384, (th) => within(th, 1.45)), FLOOR_H - SLAB_H - 0.05);
  }
  unitGlowGeos.full = floorGlow.geometry;
  const unitGlow = new THREE.Mesh(unitGlowGeos.marina, unitGlowMat);
  tower.add(unitGlow);

  /* ---------- Site: island, plaza, pool, marina ---------- */
  const site = new THREE.Group();
  site.rotation.y = BASE_THETA;
  scene.add(site);

  const grassTx = TX.grass(); grassTx.repeat.set(1 / 10, 1 / 10);
  const paverTx = TX.pavers(); paverTx.repeat.set(1 / 5, 1 / 5);
  const sandTx = TX.sand(); sandTx.repeat.set(1 / 6, 1 / 6);
  const grassMat = new THREE.MeshStandardMaterial({ map: grassTx, roughness: 1 });
  const paverMat = new THREE.MeshStandardMaterial({ map: paverTx, roughness: 0.8 });
  const sandMat = new THREE.MeshStandardMaterial({ map: sandTx, roughness: 1 });

  const islandPts = [];
  for (let i = 0; i < 96; i++) {
    const th = (i / 96) * Math.PI * 2;
    const [x, z] = superPoint(th, 1, 2.6);
    const wob = 1 + 0.04 * Math.sin(th * 5 + 1) + 0.02 * Math.sin(th * 11);
    islandPts.push(new THREE.Vector2(x * 78 * wob, z * 64 * wob - 6));
  }
  const beach = new THREE.Mesh(new THREE.ExtrudeGeometry(new THREE.Shape(islandPts.map((p) => p.clone().multiplyScalar(1.07))), { depth: 1.2, bevelEnabled: true, bevelSize: 3, bevelThickness: 0.6, bevelSegments: 3 }), sandMat);
  beach.geometry.rotateX(Math.PI / 2);
  beach.position.y = 0.6;
  beach.receiveShadow = true;
  site.add(beach);
  const lawn = new THREE.Mesh(new THREE.ExtrudeGeometry(new THREE.Shape(islandPts), { depth: 0.5, bevelEnabled: true, bevelSize: 0.6, bevelThickness: 0.3, bevelSegments: 2 }), [grassMat, sandMat]);
  lawn.geometry.rotateX(Math.PI / 2);
  lawn.position.y = 1.2;
  lawn.receiveShadow = true;
  site.add(lawn);

  function flat(shapePts, mat, y) {
    const g = new THREE.ShapeGeometry(new THREE.Shape(shapePts.map((p) => new THREE.Vector2(p.x, -p.y))));
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, mat);
    m.position.y = y; m.receiveShadow = true;
    site.add(m);
    return m;
  }
  const plazaPts = [];
  for (let i = 0; i < 80; i++) { const [x, z] = superPoint((i / 80) * Math.PI * 2, 27, 4); plazaPts.push(new THREE.Vector2(x, z)); }
  flat(plazaPts, paverMat, 1.52);
  const rect = (x0, z0, x1, z1) => [new THREE.Vector2(x0, z0), new THREE.Vector2(x1, z0), new THREE.Vector2(x1, z1), new THREE.Vector2(x0, z1)];
  flat(rect(-3.5, 20, 3.5, 66), paverMat, 1.53);     // avenue to the marina
  flat(rect(-70, 58, 70, 66), paverMat, 1.53);       // promenade

  // pool deck
  const poolX = -32, poolZ = 30;
  flat(rect(poolX - 15, poolZ - 7, poolX + 15, poolZ + 7), paverMat, 1.54);
  const poolMat = new THREE.MeshPhysicalMaterial({ color: 0x46c2d6, roughness: 0.02, metalness: 0, clearcoat: 1, emissive: 0x0a3f52, emissiveIntensity: 0.25 });
  const pool = flat(rect(poolX - 11, poolZ - 3.6, poolX + 11, poolZ + 3.6), poolMat, 1.56);
  pool.receiveShadow = false;
  const lounger = new THREE.InstancedMesh(new THREE.BoxGeometry(0.7, 0.35, 1.9), new THREE.MeshStandardMaterial({ color: 0xf5f1ea, roughness: 0.7 }), 12);
  const umbrella = new THREE.InstancedMesh(new THREE.ConeGeometry(1.5, 0.5, 12), new THREE.MeshStandardMaterial({ color: 0xf0e7d8, roughness: 0.9 }), 6);
  for (let i = 0; i < 12; i++) {
    m4.makeTranslation(poolX - 10 + (i % 6) * 4 + (i >= 6 ? 0.9 : 0), 1.75, poolZ + 5.3);
    lounger.setMatrixAt(i, m4);
  }
  for (let i = 0; i < 6; i++) { m4.makeTranslation(poolX - 9.5 + i * 4, 3.9, poolZ + 5.4); umbrella.setMatrixAt(i, m4); }
  lounger.castShadow = umbrella.castShadow = true;
  site.add(lounger, umbrella);

  // quay, piers
  const deckMat = new THREE.MeshStandardMaterial({ color: 0x9a7a5a, roughness: 0.85 });
  const quay = new THREE.Mesh(new THREE.BoxGeometry(150, 1.2, 6), deckMat);
  quay.position.set(0, 1.0, 69);
  quay.receiveShadow = true;
  site.add(quay);
  const piers = [];
  for (let i = 0; i < 6; i++) {
    const x = -60 + i * 24;
    const p = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.5, 70), deckMat);
    p.position.set(x, 0.75, 107);
    p.receiveShadow = true;
    site.add(p);
    piers.push(x);
  }

  // yachts
  function hullShape(L, W) {
    const s = new THREE.Shape();
    s.moveTo(-L / 2, -W / 2);
    s.lineTo(L * 0.1, -W / 2);
    s.quadraticCurveTo(L * 0.45, -W * 0.38, L / 2, 0);
    s.quadraticCurveTo(L * 0.45, W * 0.38, L * 0.1, W / 2);
    s.lineTo(-L / 2, W / 2);
    s.lineTo(-L / 2, -W / 2);
    return s;
  }
  const hullGeo = new THREE.ExtrudeGeometry(hullShape(14, 4.2), { depth: 1.9, bevelEnabled: true, bevelThickness: 0.2, bevelSize: 0.2, bevelSegments: 3, curveSegments: 10 });
  hullGeo.rotateX(-Math.PI / 2); hullGeo.translate(0, -0.6, 0);
  const cabinGeo = new THREE.ExtrudeGeometry(hullShape(8, 3.4), { depth: 1.2, bevelEnabled: true, bevelThickness: 0.15, bevelSize: 0.15, bevelSegments: 2, curveSegments: 8 });
  cabinGeo.rotateX(-Math.PI / 2); cabinGeo.translate(-1.6, 1.5, 0);
  const bandGeo = new THREE.ExtrudeGeometry(hullShape(8.3, 3.55), { depth: 0.42, bevelEnabled: false, curveSegments: 8 });
  bandGeo.rotateX(-Math.PI / 2); bandGeo.translate(-1.6, 1.95, 0);
  const topGeo = new THREE.ExtrudeGeometry(hullShape(4.5, 2.8), { depth: 0.6, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.1, bevelSegments: 2 });
  topGeo.rotateX(-Math.PI / 2); topGeo.translate(-2.4, 2.8, 0);
  const boatWhite = new THREE.MeshPhysicalMaterial({ color: 0xf8f8f6, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.08 });
  const boatGlass = new THREE.MeshStandardMaterial({ color: 0x15202a, roughness: 0.05, metalness: 0.9 });
  const yachtSlots = [];
  piers.forEach((x) => {
    for (let j = 0; j < 6; j++) for (const s of [-1, 1]) {
      if (rand() < 0.18) continue;
      const sc = 0.65 + rand() * 0.65;
      yachtSlots.push({ x: x + s * (1.3 + 2.3 * sc + 0.4), z: 80 + j * 10.5, sc, s });
    }
  });
  const hulls = new THREE.InstancedMesh(hullGeo, boatWhite, yachtSlots.length);
  const cabins = new THREE.InstancedMesh(cabinGeo, boatWhite, yachtSlots.length);
  const bands = new THREE.InstancedMesh(bandGeo, boatGlass, yachtSlots.length);
  const tops = new THREE.InstancedMesh(topGeo, boatWhite, yachtSlots.length);
  const q = new THREE.Quaternion(), v3 = new THREE.Vector3(), s3 = new THREE.Vector3();
  yachtSlots.forEach((y, i) => {
    // bow points away from the pier, boats moored stern-to
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), y.s > 0 ? 0 : Math.PI);
    v3.set(y.x, 0, y.z); s3.setScalar(y.sc);
    m4.compose(v3, q, s3);
    hulls.setMatrixAt(i, m4); cabins.setMatrixAt(i, m4); bands.setMatrixAt(i, m4);
    if (y.sc > 0.95) tops.setMatrixAt(i, m4); else { m4.makeScale(0, 0, 0); tops.setMatrixAt(i, m4); }
  });
  hulls.castShadow = cabins.castShadow = true;
  site.add(hulls, cabins, bands, tops);

  /* ---------- palms and trees ---------- */
  const palmSpots = [];
  for (let i = 0; i < 46; i++) {
    const th = rand() * Math.PI * 2;
    const [x, z] = superPoint(th, 1, 2.6);
    const k = 0.86 + rand() * 0.1;
    palmSpots.push([x * 78 * k, z * 64 * k - 6]);
  }
  for (let i = 0; i < 18; i++) palmSpots.push([-66 + i * 7.8, 61.5]);
  for (let i = 0; i < 8; i++) palmSpots.push([i % 2 ? 6 : -6, 26 + Math.floor(i / 2) * 9]);
  const trunkTx = TX.trunk(); trunkTx.repeat.set(1, 6);
  const trunkMat = new THREE.MeshStandardMaterial({ map: trunkTx, roughness: 0.95 });
  const frondTx = TX.frond();
  const frondMat = new THREE.MeshStandardMaterial({ map: frondTx, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.8 });
  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  const trunkVariants = [0, 1, 2].map((k) => {
    const h = 8 + k * 2;
    const lean = 0.6 + k * 0.5;
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(lean * 0.3, h * 0.4, 0), new THREE.Vector3(lean, h, 0)]);
    const g = new THREE.TubeGeometry(curve, 16, 0.24, 7, false);
    // taper
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i) / h;
      const c = curve.getPoint(clamp01(y));
      const t = 1.25 - y * 0.45;
      p.setX(i, c.x + (p.getX(i) - c.x) * t);
      p.setZ(i, c.z + (p.getZ(i) - c.z) * t);
    }
    g.computeVertexNormals();
    return { geo: g, top: new THREE.Vector3(lean, h, 0) };
  });
  const frondGeo = new THREE.PlaneGeometry(4.6, 1.3, 12, 2);
  frondGeo.translate(2.3, 0, 0);
  frondGeo.rotateX(-Math.PI / 2);
  { const p = frondGeo.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setY(i, p.getY(i) + 0.55 * x - 0.13 * x * x - Math.abs(p.getZ(i)) * 0.25); } frondGeo.computeVertexNormals(); }
  const FR = 13;
  const byVariant = [[], [], []];
  palmSpots.forEach((s, i) => byVariant[i % 3].push(s));
  const frondMesh = new THREE.InstancedMesh(frondGeo, frondMat, palmSpots.length * FR);
  let fi = 0;
  const up = new THREE.Vector3(0, 1, 0);
  byVariant.forEach((spots, k) => {
    const tv = trunkVariants[k];
    const im = new THREE.InstancedMesh(tv.geo, trunkMat, spots.length);
    im.castShadow = true;
    spots.forEach(([x, z], i) => {
      const rot = rand() * Math.PI * 2;
      const sc = 0.85 + rand() * 0.3;
      q.setFromAxisAngle(up, rot);
      m4.compose(v3.set(x, 1.5, z), q, s3.setScalar(sc));
      im.setMatrixAt(i, m4);
      const topW = tv.top.clone().applyQuaternion(q).multiplyScalar(sc).add(v3);
      for (let f = 0; f < FR; f++) {
        const yaw = (f / FR) * Math.PI * 2 + rand() * 0.4;
        const pitch = f % 3 === 0 ? 0.35 : f % 3 === 1 ? -0.05 : -0.35;
        const e = new THREE.Euler(0, yaw, pitch + (rand() - 0.5) * 0.2, 'YZX');
        const fq = new THREE.Quaternion().setFromEuler(e);
        m4.compose(topW, fq, s3.setScalar(sc * (0.85 + rand() * 0.3)));
        frondMesh.setMatrixAt(fi++, m4);
      }
    });
    site.add(im);
  });
  frondMesh.count = fi;
  frondMesh.castShadow = true;
  site.add(frondMesh);

  const bushGeo = new THREE.IcosahedronGeometry(1, 2);
  { const p = bushGeo.attributes.position; for (let i = 0; i < p.count; i++) { const k = 0.8 + rand() * 0.35; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.8, p.getZ(i) * k); } bushGeo.computeVertexNormals(); }
  const bushes = new THREE.InstancedMesh(bushGeo, new THREE.MeshStandardMaterial({ color: 0x3e5a2c, roughness: 1, flatShading: false }), 90);
  for (let i = 0; i < 90; i++) {
    const th = rand() * Math.PI * 2;
    const [x, z] = superPoint(th, 1, 3);
    const k = 0.42 + rand() * 0.18;
    q.setFromAxisAngle(up, rand() * 6);
    m4.compose(v3.set(x * 70 * k + 0, 1.9, z * 60 * k - 2), q, s3.set(1.2 + rand() * 1.6, 1 + rand(), 1.2 + rand() * 1.6));
    bushes.setMatrixAt(i, m4);
  }
  bushes.castShadow = true;
  site.add(bushes);

  // path lights (bollards)
  const bollardPos = [];
  for (let z = 26; z < 60; z += 6) { bollardPos.push([-4.2, z], [4.2, z]); }
  for (let x = -66; x <= 66; x += 8) bollardPos.push([x, 66.5]);
  const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0, 0, 0) });
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.06, 3.2, 6), steel, bollardPos.length);
  const lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.22, 10, 8), lampMat, bollardPos.length);
  bollardPos.forEach(([x, z], i) => {
    m4.makeTranslation(x, 3.1, z); poles.setMatrixAt(i, m4);
    m4.makeTranslation(x, 4.75, z); lamps.setMatrixAt(i, m4);
  });
  site.add(poles, lamps);
  onProgress(0.55);

  /* ---------- city on the horizon (behind the tower: local -z) ---------- */
  const cityTx = TX.cityWindows();
  const cityMat = new THREE.MeshStandardMaterial({ color: 0x51606e, roughness: 0.25, metalness: 0.6, emissiveMap: cityTx, emissive: 0xffffff, emissiveIntensity: 0 });
  const city = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), cityMat, 260);
  for (let i = 0; i < 260; i++) {
    const side = i < 200 ? -1 : 1;
    const x = side < 0 ? -3400 + rand() * 3000 : 300 + rand() * 1900;
    const z = -2600 - rand() * 700;
    const tall = rand() < 0.1 ? 180 + rand() * 230 : 30 + rand() * 110;
    m4.compose(v3.set(x, tall / 2, z), q.identity(), s3.set(25 + rand() * 45, tall, 25 + rand() * 45));
    city.setMatrixAt(i, m4);
  }
  const cityGroup = new THREE.Group();
  cityGroup.rotation.y = BASE_THETA;
  cityGroup.add(city);
  scene.add(cityGroup);
  onProgress(0.7);

  /* ---------- Time of day ---------- */
  const PRESETS = {
    day: { elev: 42, az: [-0.55, 0.83], turbidity: 2.5, rayleigh: 1.1, mie: 0.004, g: 0.8, sun: 0xfff3e2, sunI: 3.2, hemiI: 0.55, hemiSky: 0xcfe2f5, exposure: 0.3, windows: 0.05, down: 0, city: 0, lamps: 0, stars: 0, water: 0x0f4258, fog: 0xbfcfdf, fogD: 0.00012 },
    sunset: { elev: 2.2, az: [0.82, -0.57], turbidity: 7, rayleigh: 2.6, mie: 0.006, g: 0.86, sun: 0xffa060, sunI: 3.4, hemiI: 0.55, hemiSky: 0xa9bfda, exposure: 0.52, windows: 0.9, down: 2.5, city: 0.35, lamps: 2, stars: 0, water: 0x0b2a3a, fog: 0xd8a98a, fogD: 0.00026 },
    night: { elev: -5, az: [0.8, -0.6], turbidity: 1.5, rayleigh: 3.2, mie: 0.003, g: 0.8, sun: 0x8fa6ff, sunI: 0.45, hemiI: 0.22, hemiSky: 0x5a6f9c, exposure: 0.95, windows: 1.7, down: 6, city: 2.2, lamps: 6, stars: 0.85, water: 0x041521, fog: 0x1a2438, fogD: 0.00024 },
  };
  const sunDirWorld = new THREE.Vector3();
  let envRT = null;
  const state = { preset: 'sunset', windowGlow: 0.9 };

  function setTimeOfDay(name) {
    const p = PRESETS[name];
    state.preset = name;
    // sun position in tower-local azimuth, then into world
    const el = THREE.MathUtils.degToRad(p.elev);
    const local = new THREE.Vector3(p.az[0] * Math.cos(el), Math.sin(el), p.az[1] * Math.cos(el)).normalize();
    sunDirWorld.copy(local).applyAxisAngle(up, BASE_THETA);
    for (const s of [sky, envSky]) {
      const u = s.material.uniforms;
      u.turbidity.value = p.turbidity; u.rayleigh.value = p.rayleigh;
      u.mieCoefficient.value = p.mie; u.mieDirectionalG.value = p.g;
      u.sunPosition.value.copy(sunDirWorld);
    }
    // light: below the horizon we light with a cool "moon" from high up
    const lightDir = p.elev > 0 ? sunDirWorld.clone() : new THREE.Vector3(-0.3, 0.8, 0.5).normalize();
    sun.userData.dir = lightDir;
    sun.color.set(p.sun); sun.intensity = p.sunI;
    hemi.intensity = p.hemiI; hemi.color.set(p.hemiSky);
    water.material.uniforms.sunDirection.value.copy(lightDir);
    water.material.uniforms.sunColor.value.set(p.elev > 0 ? p.sun : 0x334466);
    water.material.uniforms.waterColor.value.set(p.water);
    scene.fog.color.set(p.fog); scene.fog.density = p.fogD;
    state.windowGlow = p.windows;
    dlMat.color.setRGB(1.0, 0.78, 0.5).multiplyScalar(p.down);
    lampMat.color.setRGB(1.0, 0.8, 0.55).multiplyScalar(p.lamps);
    cityMat.emissiveIntensity = p.city;
    stars.material.opacity = p.stars;
    lobbyMat.emissiveIntensity = Math.max(0.4, p.windows * 1.2);
    state.exposure = p.exposure;
    if (envRT) envRT.dispose();
    envRT = pmrem.fromScene(envScene, 0.02);
    scene.environment = envRT.texture;
    scene.environmentIntensity = name === 'night' ? 0.5 : 1;
  }

  /* fit the sun's shadow frustum either to the whole tower or to one apartment */
  function fitShadow(center, radius) {
    const d = sun.userData.dir || sunDirWorld;
    sun.target.position.copy(center);
    sun.position.copy(center).addScaledVector(d, radius * 3);
    const c = sun.shadow.camera;
    c.left = c.bottom = -radius; c.right = c.top = radius;
    c.near = radius * 0.5; c.far = radius * 6;
    c.updateProjectionMatrix();
  }

  function update(time, cameraPos) {
    water.material.uniforms.time.value = time * 0.35;
    stars.position.copy(cameraPos);
  }

  onProgress(0.8);
  return {
    scene, sky, water, tower, site, floors, hitMeshes, sun, hemi,
    floorGlow, unitGlow, unitGlowGeos, glowMat, unitGlowMat,
    setTimeOfDay, fitShadow, update, state, PRESETS, sunDirWorld,
  };
}

/* Facade point (tower-local) and outward normal of a unit's apartment */
export function unitFrame(u) {
  const [dx, dz] = u.dir;
  // flat facades: the point on the core along the axis direction
  const local = new THREE.Vector3(dx * CORE, floorY(u.level), dz * CORE);
  const normal = new THREE.Vector3(dx, 0, dz);
  return { local, normal };
}
