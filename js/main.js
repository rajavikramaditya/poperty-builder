import * as THREE from 'three';
import { RoomEnvironment } from '../vendor/RoomEnvironment.js';

/* ------------------------------------------------------------------ *
 *  AURELIA Residences: interactive 3D tower + apartment walkthrough  *
 *  Everything is procedural: no external models or photos needed.    *
 * ------------------------------------------------------------------ */

// ---------- Config ----------
const FLOORS = 24;
const FLOOR_H = 3.4;
const BASE_Y = 7.2;                 // top of the lobby, level 1 starts here
const TOWER_A = 16;                 // half-length of the plan (x)
const TOWER_B = 11.5;               // half-width of the plan (z)
const CORE_K = 0.8;                 // glass line relative to slab outline
const floorY = (L) => BASE_Y + (L - 1) * FLOOR_H;

const UNITS = (L) => {
  if (L === FLOORS) return { type: 'Penthouse', meta: '640 m² · private pool and roof deck' };
  if (L >= 22) return { type: 'Sky villa', meta: '420 m² · wrap-around terrace' };
  if (L >= 17) return { type: 'Three bedroom', meta: '260 m² · terrace on the Gulf' };
  if (L >= 9) return { type: 'Two bedroom', meta: '185 m² · marina and sea views' };
  return { type: 'One bedroom', meta: '120 m² · terrace on the Gulf' };
};

// ---------- Helpers ----------
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeIn = (t) => t * t * t;
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

function rng(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(7);

function canvasTex(w, h, draw, { repeat = [1, 1], srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const tweens = [];
function tween(dur, update, ease = easeInOut) {
  return new Promise((res) => tweens.push({ t0: performance.now(), dur, update, ease, res }));
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const progress = (p) => { $('introBar').style.width = `${Math.round(p * 100)}%`; };

// ---------- Renderer / camera ----------
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.1, 12000);
const pmrem = new THREE.PMREMGenerator(renderer);

// ---------- Sky + sea (shared by both scenes) ----------
const SUN_DIR = new THREE.Vector3(0.25, 0.07, -0.95).normalize();
const C_ZENITH = new THREE.Color('#86aed4');
const C_MID = new THREE.Color('#efcfb4');
const C_HORIZON = new THREE.Color('#ffb98a');
const C_DEEP = new THREE.Color('#5a87a6');

const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { uSun: { value: SUN_DIR }, uZenith: { value: C_ZENITH }, uMid: { value: C_MID }, uHorizon: { value: C_HORIZON } },
  vertexShader: /* glsl */`
    varying vec3 vDir;
    void main() {
      vDir = normalize(position);
      vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      gl_Position = p.xyww;
    }`,
  fragmentShader: /* glsl */`
    uniform vec3 uSun, uZenith, uMid, uHorizon;
    varying vec3 vDir;
    void main() {
      vec3 d = normalize(vDir);
      float h = d.y;
      vec3 col = mix(uMid, uZenith, smoothstep(0.04, 0.55, h));
      col = mix(uHorizon, col, smoothstep(-0.01, 0.16, h));
      float s = max(dot(d, uSun), 0.0);
      col += vec3(1.0, 0.62, 0.32) * (pow(s, 5.0) * 0.35 + pow(s, 60.0) * 0.7);
      col += vec3(1.0, 0.92, 0.75) * smoothstep(0.9990, 0.9996, s) * 8.0;
      if (h < 0.0) col = mix(uHorizon, uHorizon * vec3(0.75, 0.78, 0.85), clamp(-h * 4.0, 0.0, 1.0));
      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

const seaMat = new THREE.ShaderMaterial({
  fog: false,
  uniforms: {
    uTime: { value: 0 }, uSun: { value: SUN_DIR }, uHorizon: { value: C_HORIZON },
    uZenith: { value: C_ZENITH }, uDeep: { value: C_DEEP },
  },
  vertexShader: /* glsl */`
    varying vec3 vWorld;
    void main() {
      vec4 w = modelMatrix * vec4(position, 1.0);
      vWorld = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: /* glsl */`
    uniform float uTime;
    uniform vec3 uSun, uHorizon, uZenith, uDeep;
    varying vec3 vWorld;
    void main() {
      vec3 V = normalize(vWorld - cameraPosition);
      float dist = length(vWorld.xz - cameraPosition.xz);
      float t = uTime * 0.6;
      vec2 p = vWorld.xz;
      float amp = 1.0 - smoothstep(30.0, 420.0, dist);
      vec3 n = normalize(vec3(
        amp * (0.03 * sin(p.x * 0.11 + t) + 0.02 * sin(p.x * 0.37 + p.y * 0.21 + t * 1.7) + 0.012 * sin(p.y * 0.9 - t * 2.1)),
        1.0,
        amp * (0.03 * cos(p.y * 0.13 + t * 1.2) + 0.02 * sin(p.y * 0.41 - p.x * 0.27 + t * 1.3) + 0.012 * cos(p.x * 1.1 + t * 2.4))));
      vec3 R = reflect(V, n);
      float fres = pow(1.0 - max(dot(-V, n), 0.0), 3.0);
      vec3 sky = mix(uHorizon, uZenith, smoothstep(0.0, 0.5, R.y));
      vec3 col = mix(uDeep, sky, 0.12 + 0.7 * fres);
      float s = max(dot(R, uSun), 0.0);
      col += vec3(1.0, 0.72, 0.42) * (pow(s, 260.0) * 5.0 + pow(s, 24.0) * 0.22);
      col = mix(col, uHorizon, smoothstep(1500.0, 7000.0, dist));
      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

function makeSky(r = 9000) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 48, 24), skyMat);
  m.renderOrder = -10; m.frustumCulled = false;
  return m;
}
function makeSea() {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(24000, 24000, 1, 1), seaMat);
  m.rotation.x = -Math.PI / 2;
  return m;
}

// Environment map from the sky (for reflections on tower glass)
const envScene = new THREE.Scene();
envScene.add(makeSky(50));
const skyEnv = pmrem.fromScene(envScene, 0.03).texture;
const roomEnv = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

/* ================================================================== *
 *  TOWER SCENE                                                        *
 * ================================================================== */
const tower = new THREE.Scene();
tower.environment = skyEnv;
tower.environmentIntensity = 0.9;
tower.fog = new THREE.Fog(C_HORIZON.clone(), 400, 6500);
const towerSky = makeSky();
tower.add(towerSky, makeSea());

// Orientation basis: camera sits on the +f side of the tower
const F = new THREE.Vector3(0.34, 0, 0.94).normalize();   // towards camera
const R = new THREE.Vector3(0.94, 0, -0.34).normalize();  // screen-right (roughly)
const BASE_THETA = Math.atan2(F.x, F.z);

tower.add(new THREE.HemisphereLight('#d6e4f2', '#c08a62', 0.9));
const sunKey = new THREE.DirectionalLight('#ffd3a8', 2.6);
sunKey.position.copy(F.clone().multiplyScalar(160).add(R.clone().multiplyScalar(-130))).setY(120);
tower.add(sunKey);
const rim = new THREE.DirectionalLight('#ffb37a', 1.4);
rim.position.copy(SUN_DIR).multiplyScalar(300);
tower.add(rim);

// Plan outline: a softened superellipse with a per-floor wave so balconies ripple
function outline(L, k = 1, wave = true, n = 160) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const th = (i / n) * Math.PI * 2;
    const c = Math.cos(th), s = Math.sin(th);
    const e = 2 / 3.2;
    let x = TOWER_A * Math.sign(c) * Math.pow(Math.abs(c), e);
    let z = TOWER_B * Math.sign(s) * Math.pow(Math.abs(s), e);
    let f = 1;
    if (wave) f += 0.075 * Math.sin(3 * th + L * 0.55) + 0.035 * Math.sin(5 * th - L * 0.33);
    pts.push(new THREE.Vector2(x * f * k, z * f * k));
  }
  return pts;
}

const whiteMat = new THREE.MeshStandardMaterial({ color: '#f4eee6', roughness: 0.5 });
const railMat = new THREE.MeshStandardMaterial({ color: '#cfe3ee', roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false });

function slabMesh(L, k = 1, depth = 0.38) {
  const shape = new THREE.Shape(outline(L, k));
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.12, bevelSegments: 2, curveSegments: 4 });
  g.rotateX(-Math.PI / 2);
  return new THREE.Mesh(g, whiteMat);
}
function railMesh(L, h = 1.1) {
  const pts = outline(L, 0.995);
  const pos = [];
  for (let i = 0; i <= pts.length; i++) {
    const p = pts[i % pts.length];
    pos.push(p.x, 0, -p.y, p.x, h, -p.y);
  }
  const idx = [];
  for (let i = 0; i < pts.length; i++) {
    const a = i * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return new THREE.Mesh(g, railMat);
}

function windowTexture(seed, allLit = false) {
  const r = rng(seed);
  return canvasTex(1024, 128, (ctx, w, h) => {
    const cols = 56;
    const pw = w / cols;
    for (let i = 0; i < cols; i++) {
      const lit = allLit || r() < 0.55;
      if (lit) {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        const warm = 190 + r() * 40;
        g.addColorStop(0, `rgb(255,${warm},${110 + r() * 50})`);
        g.addColorStop(1, `rgb(255,${warm - 40},${80 + r() * 40})`);
        ctx.fillStyle = g;
        ctx.globalAlpha = 0.55 + r() * 0.45;
      } else {
        ctx.fillStyle = `rgb(${30 + r() * 15},${42 + r() * 15},${55 + r() * 18})`;
        ctx.globalAlpha = 1;
      }
      ctx.fillRect(i * pw, 0, pw, h);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#1a1a1c';
    for (let i = 0; i < cols; i++) ctx.fillRect(i * pw, 0, 2, h);
    ctx.fillRect(0, h - 10, w, 10);
  });
}

const coreGeo = new THREE.CylinderGeometry(1, 1, 1, 96, 1, true);
const towerGroup = new THREE.Group();
tower.add(towerGroup);
const floorMats = [];
const hitMeshes = [];
const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false });

function buildTower() {
  // podium + lobby
  const podium = slabMesh(0, 1.45, 1.2);
  towerGroup.add(podium);
  const lobbyTex = windowTexture(99, true);
  const lobby = new THREE.Mesh(coreGeo, new THREE.MeshStandardMaterial({
    map: lobbyTex, emissiveMap: lobbyTex, emissive: '#ffffff', emissiveIntensity: 1.1, metalness: 0.5, roughness: 0.15,
  }));
  lobby.scale.set(TOWER_A * 0.95, BASE_Y - 1.2, TOWER_B * 0.95);
  lobby.position.y = 1.2 + (BASE_Y - 1.2) / 2;
  towerGroup.add(lobby);

  for (let L = 1; L <= FLOORS + 1; L++) {
    const y = floorY(L);
    const s = slabMesh(L);
    s.position.y = y - 0.38;
    towerGroup.add(s);
    if (L === FLOORS + 1) break;

    const r = railMesh(L);
    r.position.y = y;
    towerGroup.add(r);

    const tex = windowTexture(L * 31 + 5);
    tex.offset.x = rand();
    const mat = new THREE.MeshStandardMaterial({
      map: tex, emissiveMap: tex, emissive: '#ffffff', emissiveIntensity: 0.85, metalness: 0.65, roughness: 0.12,
    });
    floorMats[L] = mat;
    const core = new THREE.Mesh(coreGeo, mat);
    core.scale.set(TOWER_A * CORE_K, FLOOR_H - 0.38, TOWER_B * CORE_K);
    core.position.y = y + (FLOOR_H - 0.38) / 2;
    towerGroup.add(core);

    const hit = new THREE.Mesh(coreGeo, hitMat);
    hit.scale.set(TOWER_A * 1.02, FLOOR_H, TOWER_B * 1.02);
    hit.position.y = y + FLOOR_H / 2 - 0.2;
    hit.userData.level = L;
    towerGroup.add(hit);
    hitMeshes.push(hit);
  }

  // crown: roof pavilion + open frame
  const top = floorY(FLOORS + 1);
  const pav = new THREE.Mesh(coreGeo, new THREE.MeshStandardMaterial({ color: '#3b4a55', metalness: 0.8, roughness: 0.15 }));
  pav.scale.set(TOWER_A * 0.45, 3, TOWER_B * 0.55);
  pav.position.y = top + 1.5;
  towerGroup.add(pav);
  const canopy = slabMesh(FLOORS + 3, 1.06, 0.5);
  canopy.position.y = top + 4.2;
  towerGroup.add(canopy);
  const finGeo = new THREE.BoxGeometry(0.35, 4.2, 0.35);
  const ring = outline(FLOORS + 3, 1.0, true, 40);
  ring.forEach((p) => {
    const fin = new THREE.Mesh(finGeo, whiteMat);
    fin.position.set(p.x, top + 2.1, -p.y);
    towerGroup.add(fin);
  });
}

// highlight band around the chosen floor
const glow = new THREE.Mesh(coreGeo, new THREE.MeshBasicMaterial({
  color: '#ffb547', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
}));
glow.scale.set(TOWER_A * CORE_K * 1.02, FLOOR_H - 0.38, TOWER_B * CORE_K * 1.02);
tower.add(glow);

function buildSite() {
  // island + gardens
  const land = new THREE.Mesh(new THREE.CircleGeometry(1, 64), new THREE.MeshStandardMaterial({ color: '#d5c09b', roughness: 1 }));
  land.rotation.x = -Math.PI / 2;
  land.scale.set(70, 58, 1);
  land.position.set(-F.x * 8, 0.25, -F.z * 8);
  tower.add(land);
  const lawn = new THREE.Mesh(new THREE.CircleGeometry(1, 64), new THREE.MeshStandardMaterial({ color: '#6f8848', roughness: 1 }));
  lawn.rotation.x = -Math.PI / 2;
  lawn.scale.set(52, 42, 1);
  lawn.position.set(-F.x * 6, 0.32, -F.z * 6);
  tower.add(lawn);
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(26, 7), new THREE.MeshStandardMaterial({ color: '#4fc3d9', roughness: 0.05, metalness: 0.2, emissive: '#0b4c63', emissiveIntensity: 0.4 }));
  pool.rotation.x = -Math.PI / 2;
  pool.rotation.z = -BASE_THETA;
  pool.position.copy(F.clone().multiplyScalar(33).add(R.clone().multiplyScalar(-14))).setY(0.4);
  tower.add(pool);

  // marina piers + boats
  const pierMat = new THREE.MeshStandardMaterial({ color: '#cbb896', roughness: 0.9 });
  const pierGeo = new THREE.BoxGeometry(2.6, 0.6, 70);
  const hullGeo = new THREE.BoxGeometry(1, 1, 1);
  const boats = new THREE.InstancedMesh(hullGeo, new THREE.MeshStandardMaterial({ color: '#f7f6f2', roughness: 0.4 }), 120);
  const cabins = new THREE.InstancedMesh(hullGeo, new THREE.MeshStandardMaterial({ color: '#56646f', roughness: 0.2, metalness: 0.5 }), 120);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  const pierRot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), BASE_THETA);
  const boatRot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-R.z, R.x));
  let bi = 0;
  for (let i = 0; i < 5; i++) {
    const c = F.clone().multiplyScalar(98).add(R.clone().multiplyScalar(-44 + i * 22));
    const pier = new THREE.Mesh(pierGeo, pierMat);
    pier.position.copy(c).setY(0.5);
    pier.quaternion.copy(pierRot);
    tower.add(pier);
    for (let j = 0; j < 7; j++) {
      for (const side of [-1, 1]) {
        if (rand() < 0.15 || bi >= 120) continue;
        const len = 8 + rand() * 9;
        p.copy(c).add(F.clone().multiplyScalar(-30 + j * 9.5)).add(R.clone().multiplyScalar(side * (2 + len / 2)));
        q.copy(boatRot);
        if (side < 0) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI));
        p.y = 0.7; sc.set(len, 1.3, len * 0.3);
        m.compose(p, q, sc); boats.setMatrixAt(bi, m);
        const off = R.clone().multiplyScalar(side * -len * 0.08);
        p.add(off); p.y = 1.7; sc.set(len * 0.45, 1.0, len * 0.22);
        m.compose(p, q, sc); cabins.setMatrixAt(bi, m);
        bi++;
      }
    }
  }
  boats.count = cabins.count = bi;
  tower.add(boats, cabins);

  // palms (instanced trunks + fronds)
  const palmPos = [];
  for (let i = 0; i < 70; i++) {
    const a = rand() * Math.PI * 2;
    const rr = 0.78 + rand() * 0.18;
    const x = Math.cos(a) * 66 * rr - F.x * 8, z = Math.sin(a) * 54 * rr - F.z * 8;
    if (Math.hypot(x / TOWER_A, z / TOWER_B) < 2.0) continue;
    palmPos.push(new THREE.Vector3(x, 0, z));
  }
  for (let i = 0; i < 14; i++) palmPos.push(F.clone().multiplyScalar(62).add(R.clone().multiplyScalar(-56 + i * 8.5)));
  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.38, 1, 6);
  trunkGeo.translate(0, 0.5, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: '#8a6a4c', roughness: 1 }), palmPos.length);
  const frondGeo = new THREE.ConeGeometry(0.9, 5, 4);
  frondGeo.translate(0, 2.5, 0);
  frondGeo.scale(1, 1, 0.2);
  frondGeo.rotateZ(-2.0);
  const FR = 7;
  const fronds = new THREE.InstancedMesh(frondGeo, new THREE.MeshStandardMaterial({ color: '#3f6b2f', roughness: 0.9 }), palmPos.length * FR);
  palmPos.forEach((pp, i) => {
    const h = 7 + rand() * 4;
    m.compose(pp.clone().setY(0.3), new THREE.Quaternion(), new THREE.Vector3(1, h, 1));
    trunks.setMatrixAt(i, m);
    const spin = rand() * 6;
    for (let k = 0; k < FR; k++) {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), spin + (k / FR) * Math.PI * 2);
      m.compose(pp.clone().setY(h + 0.2), q, new THREE.Vector3(1, 1, 1));
      fronds.setMatrixAt(i * FR + k, m);
    }
  });
  tower.add(trunks, fronds);

  // distant skyline in the haze
  const fwd = F.clone().negate();
  const city = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: '#7d93a8', roughness: 0.6, metalness: 0.3 }), 180);
  for (let i = 0; i < 180; i++) {
    const s = i < 150 ? -2600 + rand() * 2300 : 700 + rand() * 1400;
    const d = 2900 + rand() * 500;
    const tall = rand() < 0.12 ? 160 + rand() * 180 : 30 + rand() * 90;
    p.copy(fwd).multiplyScalar(d).add(R.clone().multiplyScalar(s));
    sc.set(20 + rand() * 40, tall, 20 + rand() * 40);
    p.y = tall / 2;
    m.compose(p, q.identity(), sc);
    city.setMatrixAt(i, m);
  }
  tower.add(city);
}

/* ================================================================== *
 *  INTERIOR SCENE                                                     *
 * ================================================================== */
const interior = new THREE.Scene();
interior.environment = roomEnv;
interior.environmentIntensity = 0.35;
const interiorSky = makeSky();
const interiorSea = makeSea();
interior.add(interiorSky, interiorSea);

const tex = {};
function buildTextures() {
  tex.wood = canvasTex(512, 512, (ctx, w, h) => {
    const r = rng(3);
    ctx.fillStyle = '#80502c'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      const x = r() * w;
      ctx.strokeStyle = `hsla(${22 + r() * 10},${45 + r() * 15}%,${r() < 0.5 ? 22 + r() * 10 : 42 + r() * 12}%,${0.25 + r() * 0.35})`;
      ctx.lineWidth = 0.6 + r() * 2.5;
      ctx.beginPath();
      for (let y = 0; y <= h; y += 16) ctx.lineTo(x + Math.sin(y * 0.02 + i) * 3, y);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(30,15,5,0.55)';
    ctx.fillRect(0, 0, 2, h); ctx.fillRect(w / 2, 0, 2, h);
  }, { repeat: [3, 1] });

  tex.slat = canvasTex(256, 256, (ctx, w, h) => {
    const r = rng(11);
    ctx.fillStyle = '#9a6538'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) {
      ctx.strokeStyle = `rgba(${60 + r() * 50},${30 + r() * 30},10,${0.2 + r() * 0.3})`;
      ctx.lineWidth = 0.5 + r() * 2;
      const y = r() * h;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y + (r() - 0.5) * 6); ctx.stroke();
    }
  });

  tex.stone = canvasTex(1024, 1024, (ctx, w, h) => {
    const r = rng(5);
    ctx.fillStyle = '#e6d3b8'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = r() < 0.5 ? `rgba(200,170,130,${r() * 0.18})` : `rgba(250,238,220,${r() * 0.25})`;
      ctx.fillRect(r() * w, r() * h, 20 + r() * 220, 1 + r() * 3);
    }
    ctx.fillStyle = 'rgba(160,130,95,0.45)';
    for (let i = 0; i <= 2; i++) { ctx.fillRect(0, (i * h) / 2, w, 2); ctx.fillRect((i * w) / 2, 0, 2, h); }
  }, { repeat: [3, 2.5] });

  tex.marble = canvasTex(1024, 1024, (ctx, w, h) => {
    const r = rng(9);
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#e9c6a0'); g.addColorStop(0.5, '#f3dcc0'); g.addColorStop(1, '#e2b98f');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) {
      ctx.strokeStyle = `rgba(${150 + r() * 40},${100 + r() * 30},${60 + r() * 30},${0.15 + r() * 0.4})`;
      ctx.lineWidth = 0.6 + r() * 3;
      ctx.filter = r() < 0.4 ? 'blur(1.5px)' : 'none';
      const x0 = r() * w * 1.4 - w * 0.2;
      ctx.beginPath();
      ctx.moveTo(x0, -20);
      ctx.bezierCurveTo(x0 + r() * 300 - 150, h * 0.3, x0 + r() * 400 - 100, h * 0.7, x0 + r() * 500, h + 20);
      ctx.stroke();
    }
    ctx.filter = 'none';
  });

  tex.rug = canvasTex(1024, 1024, (ctx, w, h) => {
    const r = rng(21);
    ctx.fillStyle = '#3d2c24'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 46; i++) {
      ctx.strokeStyle = r() < 0.5 ? `rgba(110,85,70,${0.4 + r() * 0.4})` : `rgba(25,17,13,${0.5 + r() * 0.4})`;
      ctx.lineWidth = 3 + r() * 9;
      ctx.beginPath();
      ctx.ellipse(w * 0.62, h * 0.4, 20 + i * 18, 14 + i * 14, 0.4, 0, Math.PI * 2);
      ctx.stroke();
    }
  });

  tex.art = canvasTex(512, 640, (ctx, w, h) => {
    const r = rng(42);
    ctx.fillStyle = '#3c4a3f'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 160; i++) {
      const pal = ['#2e4a3a', '#5b6b3d', '#a3743a', '#0f1512', '#7a8f6a', '#c79a4f'];
      ctx.strokeStyle = pal[(r() * pal.length) | 0];
      ctx.globalAlpha = 0.3 + r() * 0.6;
      ctx.lineWidth = 2 + r() * 18;
      ctx.beginPath();
      const x = r() * w, y = r() * h;
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + (r() - 0.5) * 200, y + (r() - 0.5) * 200, x + (r() - 0.5) * 260, y + (r() - 0.5) * 260);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  });
}

function box(w, h, d, mat, x, y, z, parent, { cast = true, receive = true } = {}) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = cast; mesh.receiveShadow = receive;
  parent.add(mesh);
  return mesh;
}

const H = 3.2; // ceiling height
function buildInterior() {
  const g = new THREE.Group();
  interior.add(g);

  const M = {
    wood: new THREE.MeshStandardMaterial({ map: tex.wood, roughness: 0.55 }),
    woodLight: new THREE.MeshStandardMaterial({ map: tex.slat, roughness: 0.5, color: '#e8c9a6' }),
    slat: new THREE.MeshStandardMaterial({ map: tex.slat, roughness: 0.6 }),
    ceilDark: new THREE.MeshStandardMaterial({ color: '#2a1a10', roughness: 0.9 }),
    stone: new THREE.MeshStandardMaterial({ map: tex.stone, roughness: 0.22, metalness: 0.0 }),
    marble: new THREE.MeshStandardMaterial({ map: tex.marble, roughness: 0.18 }),
    plaster: new THREE.MeshStandardMaterial({ color: '#efe3d2', roughness: 0.9 }),
    white: new THREE.MeshStandardMaterial({ color: '#f2ede6', roughness: 0.6 }),
    fabric: new THREE.MeshStandardMaterial({ color: '#566176', roughness: 0.95 }),
    fabric2: new THREE.MeshStandardMaterial({ color: '#66718a', roughness: 0.95 }),
    pillow: new THREE.MeshStandardMaterial({ color: '#c27a3e', roughness: 0.95 }),
    leather: new THREE.MeshStandardMaterial({ color: '#3a281c', roughness: 0.6 }),
    black: new THREE.MeshStandardMaterial({ color: '#0d0d0f', roughness: 0.25, metalness: 0.3 }),
    brass: new THREE.MeshStandardMaterial({ color: '#c89b5c', roughness: 0.3, metalness: 1 }),
    bronze: new THREE.MeshStandardMaterial({ color: '#3b3029', roughness: 0.4, metalness: 0.8 }),
    ceramic: new THREE.MeshStandardMaterial({ color: '#2a201b', roughness: 0.35 }),
    tub: new THREE.MeshStandardMaterial({ color: '#ead6bb', roughness: 0.3 }),
    mirror: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.02, metalness: 1 }),
    glass: new THREE.MeshStandardMaterial({ color: '#dff0f5', roughness: 0.02, metalness: 0.1, transparent: true, opacity: 0.1, depthWrite: false }),
    curtain: new THREE.MeshStandardMaterial({ color: '#d9c7ad', roughness: 1, side: THREE.DoubleSide }),
    led: new THREE.MeshBasicMaterial({ color: '#ffd9a0' }),
    towel: new THREE.MeshStandardMaterial({ color: '#f3ece2', roughness: 1 }),
    rug: new THREE.MeshStandardMaterial({ map: tex.rug, roughness: 1 }),
    art: new THREE.MeshStandardMaterial({ map: tex.art, roughness: 0.8 }),
  };

  // ---- floors / ceilings
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 7), M.stone);
  floor.rotation.x = -Math.PI / 2; floor.position.set(2.5, 0, 0); floor.receiveShadow = true;
  g.add(floor);
  box(14.4, 0.4, 3.2, M.white, 2.5, -0.2, 5.1, g);                 // terrace slab
  const deck = new THREE.Mesh(new THREE.PlaneGeometry(14, 3), M.stone);
  deck.rotation.x = -Math.PI / 2; deck.position.set(2.5, 0.005, 5.0); deck.receiveShadow = true;
  g.add(deck);
  box(14.6, 0.45, 3.6, M.white, 2.5, H + 0.225, 5.0, g);           // slab above terrace
  box(9, 0.05, 7, M.ceilDark, 0, H + 0.02, 0, g, { cast: false });
  const slats = new THREE.InstancedMesh(new THREE.BoxGeometry(9, 0.07, 0.07), M.slat, 44);
  const mm = new THREE.Matrix4();
  for (let i = 0; i < 44; i++) { mm.makeTranslation(0, H - 0.05, -3.45 + i * 0.16); slats.setMatrixAt(i, mm); }
  g.add(slats);
  box(5, 0.05, 7, M.plaster, 7, H + 0.02, 0, g, { cast: false });

  // ---- living room walls
  box(9, H, 0.12, M.wood, 0, H / 2, -3.56, g);                    // back wall
  box(0.12, H, 7, M.wood, -4.56, H / 2, 0, g);                     // left wall
  box(0.14, H, 2.8, M.wood, 4.5, H / 2, -2.1, g);                  // partition with door
  box(0.14, H, 2.8, M.wood, 4.5, H / 2, 2.1, g);
  box(0.14, H - 2.4, 1.4, M.wood, 4.5, 2.4 + (H - 2.4) / 2, 0, g);
  box(9, 0.03, 0.05, M.led, 0, H - 0.12, -3.47, g, { cast: false }); // cove LEDs
  box(0.05, 0.03, 7, M.led, -4.47, H - 0.12, 0, g, { cast: false });

  // window wall (living + bath share the façade line z = 3.5)
  box(9, H, 0.02, M.glass, 0, H / 2, 3.5, g, { cast: false, receive: false });
  for (let x = -4.5; x <= 4.5; x += 2.25) box(0.06, H, 0.08, M.bronze, x, H / 2, 3.5, g);
  box(9, 0.06, 0.1, M.bronze, 0, 0.03, 3.5, g);

  // curtains
  for (let i = 0; i < 10; i++) {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, H - 0.15, 10, 1, true), M.curtain);
    c.position.set(3.4 + i * 0.1, (H - 0.15) / 2, 3.32 + (i % 2) * 0.05);
    c.castShadow = true;
    g.add(c);
  }

  // terrace railing + dividers
  box(14, 1.05, 0.03, M.glass, 2.5, 0.55, 6.55, g, { cast: false, receive: false });
  box(14, 0.05, 0.08, M.brass, 2.5, 1.08, 6.55, g);
  box(0.3, H, 3.2, M.white, -4.7, H / 2, 5.0, g);
  box(0.3, H, 3.2, M.white, 9.7, H / 2, 5.0, g);
  // terrace lounger + planter
  box(0.75, 0.3, 2.0, M.woodLight, -2.6, 0.2, 5.3, g);
  box(0.75, 0.5, 0.5, M.woodLight, -2.6, 0.45, 4.5, g);
  box(1.2, 0.5, 0.5, M.white, 2.0, 0.25, 6.1, g);
  const bush = new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 12), new THREE.MeshStandardMaterial({ color: '#4c6b34', roughness: 1 }));
  bush.position.set(2.0, 0.8, 6.1); bush.scale.set(1.4, 0.8, 0.8); bush.castShadow = true; g.add(bush);

  // ---- TV wall
  box(2.3, 1.3, 0.05, M.black, 0.6, 1.6, -3.47, g);
  box(3.4, 0.36, 0.48, M.woodLight, 0.6, 0.48, -3.26, g);
  box(3.3, 0.02, 0.4, M.led, 0.6, 0.29, -3.26, g, { cast: false });
  const vaseGeo = new THREE.LatheGeometry([
    new THREE.Vector2(0, 0), new THREE.Vector2(0.11, 0), new THREE.Vector2(0.2, 0.15), new THREE.Vector2(0.21, 0.3),
    new THREE.Vector2(0.14, 0.48), new THREE.Vector2(0.07, 0.56), new THREE.Vector2(0.08, 0.62), new THREE.Vector2(0.06, 0.62),
  ], 32);
  const vase = new THREE.Mesh(vaseGeo, M.ceramic);
  vase.position.set(2.0, 0.66, -3.26); vase.castShadow = true; g.add(vase);
  const vase2 = vase.clone(); vase2.scale.setScalar(0.6); vase2.position.x = 2.35; g.add(vase2);

  // ---- art on the left wall
  const art = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.0), M.art);
  art.rotation.y = Math.PI / 2; art.position.set(-4.47, 1.65, -1.6); g.add(art);
  box(0.04, 2.08, 1.68, M.black, -4.49, 1.65, -1.6, g);

  // ---- rug, sofa, chaise, coffee table
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 3.8), M.rug);
  rug.rotation.x = -Math.PI / 2; rug.position.set(0.8, 0.008, -1.0); rug.receiveShadow = true; g.add(rug);

  box(3.3, 0.42, 1.0, M.fabric, 0.9, 0.21, 0.3, g);                // seat base
  box(3.3, 0.72, 0.25, M.fabric, 0.9, 0.5, 0.78, g);               // back
  box(0.25, 0.6, 1.0, M.fabric, -0.82, 0.3, 0.3, g);               // arm
  box(1.05, 0.42, 1.25, M.fabric, 2.03, 0.21, -0.82, g);           // chaise
  for (let i = 0; i < 3; i++) box(0.98, 0.14, 0.8, M.fabric2, -0.1 + i * 1.02, 0.49, 0.22, g);
  box(0.95, 0.14, 1.15, M.fabric2, 2.03, 0.49, -0.85, g);
  [[-0.35, 0.62], [0.2, 0.64], [2.3, 0.62]].forEach(([x, z], i) => {
    const pl = box(0.48, 0.42, 0.14, i === 1 ? M.fabric2 : M.pillow, x, 0.75, z, g);
    pl.rotation.x = -0.25;
  });
  box(1.4, 0.06, 0.75, M.woodLight, 0.4, 0.36, -1.4, g);
  box(1.2, 0.3, 0.55, M.black, 0.4, 0.17, -1.4, g);
  const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.16, 24, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), M.brass);
  bowl.position.set(0.2, 0.52, -1.4); bowl.rotation.x = Math.PI; g.add(bowl);

  // armchairs
  function armchair(x, z, rot) {
    const c = new THREE.Group();
    box(0.75, 0.08, 0.75, M.leather, 0, 0.4, 0, c);
    box(0.08, 0.7, 0.75, M.leather, -0.36, 0.72, 0, c).rotation.z = 0.15;
    box(0.75, 0.05, 0.06, M.woodLight, 0, 0.55, 0.38, c);
    box(0.75, 0.05, 0.06, M.woodLight, 0, 0.55, -0.38, c);
    for (const [dx, dz] of [[-0.33, -0.36], [0.33, -0.36], [-0.33, 0.36], [0.33, 0.36]]) box(0.05, 0.55, 0.05, M.woodLight, dx, 0.28, dz, c);
    c.position.set(x, 0, z); c.rotation.y = rot;
    g.add(c);
  }
  armchair(-1.3, -2.1, 0.25);
  armchair(-1.3, -0.9, -0.25);

  // dining
  box(1.0, 0.06, 2.1, M.woodLight, -3.2, 0.76, 1.7, g);
  box(0.25, 0.73, 1.4, M.black, -3.2, 0.37, 1.7, g);
  for (const [x, z, r] of [[-3.85, 1.15, Math.PI / 2], [-3.85, 2.25, Math.PI / 2], [-2.55, 1.15, -Math.PI / 2], [-2.55, 2.25, -Math.PI / 2]]) {
    const ch = new THREE.Group();
    box(0.46, 0.06, 0.46, M.leather, 0, 0.47, 0, ch);
    box(0.46, 0.5, 0.05, M.leather, 0, 0.75, -0.22, ch);
    box(0.04, 0.47, 0.04, M.brass, 0, 0.23, 0, ch);
    ch.position.set(x, 0, z); ch.rotation.y = r; g.add(ch);
  }

  // chandelier
  const chand = new THREE.Group();
  chand.position.set(0.6, 2.35, -1.2);
  const hub = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), M.brass); chand.add(hub);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, H - 2.35, 6), M.brass);
  rod.position.y = (H - 2.35) / 2; chand.add(rod);
  const bulbMat = new THREE.MeshBasicMaterial({ color: '#fff1c8' });
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2, el = (i % 3 - 1) * 0.5;
    const dir = new THREE.Vector3(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el));
    const len = 0.35 + (i % 2) * 0.15;
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, len, 5), M.brass);
    arm.position.copy(dir.clone().multiplyScalar(len / 2));
    arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    chand.add(arm);
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), bulbMat);
    b.position.copy(dir.multiplyScalar(len)); chand.add(b);
  }
  g.add(chand);
  const chLight = new THREE.PointLight('#ffc98a', 6, 9, 1.6);
  chLight.position.set(0.6, 2.3, -1.2); g.add(chLight);

  // ---- bathroom
  box(5, H, 0.12, M.marble, 7, H / 2, -3.56, g);                  // back
  box(0.14, 0.5, 7, M.marble, 9.56, 0.25, 0, g);                   // outer wall around window
  box(0.14, 0.3, 7, M.marble, 9.56, H - 0.15, 0, g);
  box(0.14, H, 2.0, M.marble, 9.56, H / 2, -2.5, g);
  box(0.14, H, 2.0, M.marble, 9.56, H / 2, 2.5, g);
  box(0.03, H - 0.8, 3.0, M.glass, 9.56, 0.5 + (H - 0.8) / 2, 0, g, { cast: false, receive: false });
  box(0.04, 0.05, 3.04, M.bronze, 9.5, 0.5, 0, g);
  box(5, H, 0.12, M.marble, 7, H / 2, 3.44, g);                    // bath façade side (solid)
  box(0.03, H - 0.1, 1.7, M.glass, 6.2, (H - 0.1) / 2, 2.55, g, { cast: false, receive: false }); // shower screen
  box(0.12, 0.03, 7, M.led, 9.42, H - 0.33, 0, g, { cast: false });

  const tubGeo = new THREE.LatheGeometry([
    new THREE.Vector2(0, 0.02), new THREE.Vector2(0.5, 0.02), new THREE.Vector2(0.7, 0.14), new THREE.Vector2(0.78, 0.5),
    new THREE.Vector2(0.78, 0.58), new THREE.Vector2(0.7, 0.58), new THREE.Vector2(0.68, 0.5), new THREE.Vector2(0.6, 0.18), new THREE.Vector2(0, 0.14),
  ], 64);
  const tub = new THREE.Mesh(tubGeo, M.tub);
  tub.scale.set(1.0, 1, 1.45);
  tub.position.set(8.4, 0, 0); tub.castShadow = tub.receiveShadow = true;
  g.add(tub);
  const water = new THREE.Mesh(new THREE.CircleGeometry(0.66, 48), new THREE.MeshStandardMaterial({ color: '#cfe6e8', roughness: 0.05, transparent: true, opacity: 0.55 }));
  water.rotation.x = -Math.PI / 2; water.scale.set(1, 1.45, 1); water.position.set(8.4, 0.46, 0); g.add(water);
  const filler = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.0, 10), M.brass);
  filler.position.set(7.4, 0.5, 0.9); g.add(filler);

  box(2.4, 0.5, 0.55, M.woodLight, 6.6, 0.7, -3.22, g);
  box(2.5, 0.06, 0.6, M.marble, 6.6, 0.98, -3.2, g);
  box(2.2, 1.1, 0.03, M.mirror, 6.6, 1.85, -3.47, g, { cast: false });
  box(2.3, 0.02, 0.04, M.led, 6.6, 2.42, -3.45, g, { cast: false });
  for (let i = 0; i < 3; i++) box(0.45, 0.1, 0.32, M.towel, 5.1, 0.9 + i * 0.11, -3.2, g);
  box(0.6, 0.03, 0.35, M.wood, 5.1, 0.84, -3.2, g);

  // ---- lights
  interior.add(new THREE.HemisphereLight('#ffe7cc', '#6b4a33', 0.55));
  const sun = new THREE.DirectionalLight('#ffcf9c', 3.2);
  sun.position.set(7, 5, 14); sun.target.position.set(1, 0, -1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -10, right: 12, top: 8, bottom: -8, near: 1, far: 40 });
  sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02;
  interior.add(sun, sun.target);
  for (const [x, z, i] of [[-3, -2, 2.5], [3, -2.4, 2.5], [-3, 2, 1.8], [7.5, 0, 5], [6.5, -2.4, 2.5]]) {
    const pl = new THREE.PointLight('#ffcb8f', i, 7, 1.8);
    pl.position.set(x, H - 0.35, z);
    interior.add(pl);
  }
}

// Interior camera stops
const ROOMS = {
  entry: { pos: new THREE.Vector3(0.8, 1.75, 10.5), look: new THREE.Vector3(0.4, 1.35, 0) },
  living: { pos: new THREE.Vector3(4.0, 1.75, 3.2), look: new THREE.Vector3(-0.9, 0.95, -2.6) },
  dining: { pos: new THREE.Vector3(1.4, 1.65, 2.6), look: new THREE.Vector3(-3.4, 0.85, 1.1) },
  terrace: { pos: new THREE.Vector3(-3.6, 1.65, 3.9), look: new THREE.Vector3(3.5, 0.9, 14) },
  bath: { pos: new THREE.Vector3(5.0, 1.7, -1.7), look: new THREE.Vector3(9.5, 1.05, 0.9) },
};
const DOOR = new THREE.Vector3(3.9, 1.6, 0);

/* ================================================================== *
 *  STATE, CAMERA CONTROL, INTERACTION                                 *
 * ================================================================== */
const state = {
  mode: 'intro',             // intro | tower | flying | interior
  scene: tower,
  level: 12,
  hover: null,
  room: 'living',
  viewOffset: 1,
  orbit: { theta: BASE_THETA, phi: 0.12, radius: 255, target: new THREE.Vector3(0, 40, 0) },
  drag: { theta: 0, yaw: 0, pitch: 0 },
  look: { pos: new THREE.Vector3(), target: new THREE.Vector3() },
  mouse: new THREE.Vector2(0, 0),
  glow: 0,
};

const isMobile = () => window.innerWidth < 760;

function applyViewOffset() {
  const w = window.innerWidth, h = window.innerHeight;
  const k = state.viewOffset;
  if (k < 0.001) {
    camera.clearViewOffset();
    camera.aspect = w / h;
  } else if (isMobile()) {
    const fullH = h * (1 + 0.32 * k);
    camera.aspect = w / fullH;
    camera.setViewOffset(w, fullH, 0, h * 0.32 * k, w, h);
  } else {
    const fullW = w * (1 + 0.3 * k);
    camera.aspect = fullW / h;
    camera.setViewOffset(fullW, h, w * 0.3 * k, 0, w, h);
  }
  camera.updateProjectionMatrix();
}

function orbitPosition(o, out = new THREE.Vector3()) {
  const th = o.theta + state.drag.theta;
  const r = o.radius * (isMobile() ? 1.3 : 1);
  return out.set(
    o.target.x + r * Math.cos(o.phi) * Math.sin(th),
    o.target.y + r * Math.sin(o.phi),
    o.target.z + r * Math.cos(o.phi) * Math.cos(th),
  );
}

// Facade point of a floor that faces the camera
function facadePoint(L) {
  const th = state.orbit.theta + state.drag.theta;
  const dir = new THREE.Vector3(Math.sin(th), 0, Math.cos(th));
  const r = 1 / Math.sqrt((dir.x * dir.x) / (TOWER_A * TOWER_A) + (dir.z * dir.z) / (TOWER_B * TOWER_B));
  return { p: dir.clone().multiplyScalar(r * CORE_K).setY(floorY(L) + 1.6), dir };
}

// ---------- UI ----------
const ui = {
  panel: $('floorPanel'), levelNum: $('levelNum'), unitType: $('unitType'), unitMeta: $('unitMeta'),
  enter: $('enterBtn'), up: $('upBtn'), down: $('downBtn'), back: $('backBtn'),
  tag: $('floorTag'), tagNum: $('floorTagNum'), tour: $('tourNav'), flash: $('flash'),
  modal: $('modal'), modalLevel: $('modalLevel'),
};
ui.panel.classList.add('hidden');
ui.tag.style.opacity = 0;

function setLevel(L) {
  L = clamp(L, 1, FLOORS);
  if (L === state.level) return;
  state.level = L;
  renderLevel();
}
function renderLevel() {
  const u = UNITS(state.level);
  ui.levelNum.textContent = state.level;
  ui.unitType.textContent = u.type;
  ui.unitMeta.textContent = u.meta;
  ui.enter.textContent = `Enter level ${state.level}`;
  ui.tagNum.textContent = state.level;
  ui.modalLevel.textContent = `Level ${state.level}`;
  $('tourLevel').textContent = `Level ${state.level}`;
  $('tourType').textContent = u.type;
}
renderLevel();

ui.up.addEventListener('click', () => setLevel(state.level + 1));
ui.down.addEventListener('click', () => setLevel(state.level - 1));
ui.enter.addEventListener('click', () => enterFloor(state.level));
ui.back.addEventListener('click', () => backToTower());
document.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => goRoom(c.dataset.room)));

$('registerBtn').addEventListener('click', () => ui.modal.classList.remove('hidden'));
$('modalClose').addEventListener('click', () => ui.modal.classList.add('hidden'));
ui.modal.addEventListener('click', (e) => { if (e.target === ui.modal) ui.modal.classList.add('hidden'); });
$('leadForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.target));
  data.level = state.level;
  data.at = new Date().toISOString();
  const leads = JSON.parse(localStorage.getItem('aurelia-leads') || '[]');
  leads.push(data);
  localStorage.setItem('aurelia-leads', JSON.stringify(leads));
  $('formMsg').textContent = `Thank you, ${data.name.split(' ')[0]}. Our team will be in touch shortly.`;
  e.target.reset();
});

// ---------- Pointer ----------
const raycaster = new THREE.Raycaster();
const ptr = { down: false, moved: false, sx: 0, sy: 0, lx: 0, ly: 0, type: 'mouse', inside: false };

canvas.addEventListener('pointerdown', (e) => {
  ptr.down = true; ptr.moved = false; ptr.type = e.pointerType;
  ptr.sx = ptr.lx = e.clientX; ptr.sy = ptr.ly = e.clientY;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  state.mouse.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  ptr.inside = true;
  if (ptr.down) {
    const dx = e.clientX - ptr.lx, dy = e.clientY - ptr.ly;
    ptr.lx = e.clientX; ptr.ly = e.clientY;
    if (Math.hypot(e.clientX - ptr.sx, e.clientY - ptr.sy) > 6) ptr.moved = true;
    if (ptr.moved && state.mode === 'interior') {
      state.drag.yaw = clamp(state.drag.yaw + dx * 0.0035, -1.4, 1.4);
      state.drag.pitch = clamp(state.drag.pitch + dy * 0.0025, -0.5, 0.5);
    } else if (ptr.moved && state.mode === 'tower') {
      state.drag.theta = clamp(state.drag.theta - dx * 0.003, -0.9, 0.9);
    }
  }
  if (state.mode === 'tower' && e.pointerType === 'mouse') pickFloor();
});
canvas.addEventListener('pointerleave', () => { ptr.inside = false; });
canvas.addEventListener('pointerup', (e) => {
  ptr.down = false;
  if (ptr.moved || state.mode !== 'tower') return;
  state.mouse.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  const L = pickFloor();
  if (!L) return;
  if (e.pointerType === 'mouse' || L === ptr.lastTap) enterFloor(L);
  ptr.lastTap = L;
});

function pickFloor() {
  raycaster.setFromCamera(state.mouse, camera);
  const hit = raycaster.intersectObjects(hitMeshes, false)[0];
  state.hover = hit ? hit.object.userData.level : null;
  canvas.style.cursor = state.hover ? 'pointer' : 'grab';
  if (state.hover) setLevel(state.hover);
  return state.hover;
}

let wheelAcc = 0;
window.addEventListener('wheel', (e) => {
  if (state.mode !== 'tower') return;
  wheelAcc += e.deltaY;
  if (Math.abs(wheelAcc) > 60) { setLevel(state.level + (wheelAcc < 0 ? 1 : -1)); wheelAcc = 0; }
}, { passive: true });

window.addEventListener('keydown', (e) => {
  if (!ui.modal.classList.contains('hidden')) { if (e.key === 'Escape') ui.modal.classList.add('hidden'); return; }
  if (state.mode === 'tower') {
    if (e.key === 'ArrowUp') setLevel(state.level + 1);
    if (e.key === 'ArrowDown') setLevel(state.level - 1);
    if (e.key === 'Enter') enterFloor(state.level);
  } else if (state.mode === 'interior' && e.key === 'Escape') backToTower();
});

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  applyViewOffset();
});

// ---------- Transitions ----------
async function enterFloor(L) {
  if (state.mode !== 'tower') return;
  setLevel(L);
  state.mode = 'flying';
  ui.panel.classList.add('hidden');
  ui.tag.style.opacity = 0;

  const { p, dir } = facadePoint(L);
  const startPos = camera.position.clone();
  const startLook = state.orbit.target.clone();
  const midPos = p.clone().add(dir.clone().multiplyScalar(26)).setY(p.y + 2);
  const vo0 = state.viewOffset;
  await tween(1900, (t) => {
    camera.position.lerpVectors(startPos, midPos, t);
    camera.lookAt(new THREE.Vector3().lerpVectors(startLook, p, t));
    state.viewOffset = lerp(vo0, 0, t); applyViewOffset();
  });
  const endPos = p.clone().add(dir.clone().multiplyScalar(0.5));
  ui.flash.classList.add('on');
  await tween(900, (t) => {
    camera.position.lerpVectors(midPos, endPos, t);
    camera.lookAt(p.clone().sub(dir));
  }, easeIn);

  // swap to the apartment
  state.scene = interior;
  interiorSea.position.y = -floorY(L) - 1.5;
  state.drag.yaw = state.drag.pitch = 0;
  state.look.pos.copy(ROOMS.entry.pos);
  state.look.target.copy(ROOMS.entry.look);
  ui.tour.classList.remove('hidden');
  ui.back.classList.remove('hidden');
  await wait(150);
  ui.flash.classList.remove('on');
  state.mode = 'interior';
  state.room = 'entry';
  await goRoom('living', 3200);
}

let roomToken = 0;
async function goRoom(name, dur = 2200) {
  if (state.mode !== 'interior' || !ROOMS[name]) return;
  const token = ++roomToken;
  document.querySelectorAll('.chip').forEach((c) => c.classList.toggle('is-active', c.dataset.room === name));
  const from = state.look.pos.clone();
  const fromT = state.look.target.clone();
  const to = ROOMS[name];
  const pts = [from];
  if ((name === 'bath') !== (state.room === 'bath')) pts.push(DOOR);
  pts.push(to.pos);
  const curve = pts.length > 2 ? new THREE.CatmullRomCurve3(pts, false, 'centripetal') : null;
  const y0 = state.drag.yaw, p0 = state.drag.pitch;
  state.room = name;
  await tween(dur, (t) => {
    if (token !== roomToken) return;
    if (curve) curve.getPoint(t, state.look.pos); else state.look.pos.lerpVectors(from, to.pos, t);
    state.look.target.lerpVectors(fromT, to.look, t);
    state.drag.yaw = lerp(y0, 0, t); state.drag.pitch = lerp(p0, 0, t);
  });
}

async function backToTower() {
  if (state.mode !== 'interior') return;
  state.mode = 'flying';
  roomToken++;
  ui.tour.classList.add('hidden');
  ui.back.classList.add('hidden');
  ui.flash.classList.add('on');
  await wait(450);
  state.scene = tower;
  const { p, dir } = facadePoint(state.level);
  const startPos = p.clone().add(dir.clone().multiplyScalar(4));
  camera.position.copy(startPos);
  camera.lookAt(p);
  ui.flash.classList.remove('on');
  const endPos = orbitPosition(state.orbit);
  await tween(2600, (t) => {
    camera.position.lerpVectors(startPos, endPos, t);
    camera.lookAt(new THREE.Vector3().lerpVectors(p, state.orbit.target, easeOut(t)));
    state.viewOffset = t; applyViewOffset();
  });
  state.mode = 'tower';
  ui.panel.classList.remove('hidden');
}

// ---------- Main loop ----------
const clock = new THREE.Clock();
const tmpV = new THREE.Vector3();
const desired = new THREE.Vector3();

function frame() {
  const now = performance.now();
  const dt = Math.min(clock.getDelta(), 0.05);
  const time = clock.elapsedTime;
  seaMat.uniforms.uTime.value = time;

  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i];
    const k = clamp((now - tw.t0) / tw.dur, 0, 1);
    tw.update(tw.ease(k));
    if (k >= 1) { tweens.splice(i, 1); tw.res(); }
  }

  if (state.scene === tower) {
    if (state.mode === 'tower' || state.mode === 'intro') {
      orbitPosition(state.orbit, desired);
      // gentle parallax + breathing drift
      desired.x += Math.sin(time * 0.15) * 3 + state.mouse.x * 4;
      desired.y += Math.sin(time * 0.11) * 1.5 + state.mouse.y * 3;
      if (state.mode === 'intro') camera.position.copy(desired);
      else camera.position.lerp(desired, 1 - Math.pow(0.001, dt));
      camera.lookAt(state.orbit.target);
    }
    // floor highlight
    const showGlow = state.mode === 'tower' || state.mode === 'flying';
    state.glow = lerp(state.glow, showGlow ? 1 : 0, 1 - Math.pow(0.01, dt));
    const gy = floorY(state.level) + (FLOOR_H - 0.38) / 2;
    glow.position.y = lerp(glow.position.y || gy, gy, 1 - Math.pow(0.0005, dt));
    glow.material.opacity = state.glow * (0.42 + Math.sin(time * 3) * 0.06);
    for (let L = 1; L <= FLOORS; L++) {
      const target = L === state.level && showGlow ? 3.0 : 0.85;
      floorMats[L].emissiveIntensity = lerp(floorMats[L].emissiveIntensity, target, 1 - Math.pow(0.002, dt));
    }
    towerSky.position.copy(camera.position);

    // floor tag
    if (state.mode === 'tower') {
      const th = state.orbit.theta + state.drag.theta;
      const right = new THREE.Vector3(Math.cos(th), 0, -Math.sin(th));
      const rr = 1 / Math.sqrt((right.x ** 2) / (TOWER_A ** 2) + (right.z ** 2) / (TOWER_B ** 2));
      tmpV.copy(right).multiplyScalar(rr * 1.12).setY(floorY(state.level) + 1.5).project(camera);
      ui.tag.style.transform = `translate(${(tmpV.x * 0.5 + 0.5) * window.innerWidth}px, ${(-tmpV.y * 0.5 + 0.5) * window.innerHeight - 9}px)`;
      ui.tag.style.opacity = 1;
    }
  } else {
    // interior: camera follows look state + drag offsets + slight handheld sway
    const d = tmpV.subVectors(state.look.target, state.look.pos);
    const yaw = Math.atan2(d.x, d.z) - state.drag.yaw;
    const pitch = Math.asin(clamp(d.y / d.length(), -1, 1)) - state.drag.pitch;
    camera.position.copy(state.look.pos);
    camera.position.y += Math.sin(time * 0.7) * 0.015;
    const lookDir = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    camera.lookAt(camera.position.clone().add(lookDir));
    interiorSky.position.copy(camera.position);
  }

  const fov = state.scene === interior ? (isMobile() ? 68 : 52) : (isMobile() ? 50 : 34);
  if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; applyViewOffset(); }

  renderer.render(state.scene, camera);
  requestAnimationFrame(frame);
}

// ---------- Boot ----------
async function boot() {
  progress(0.1);
  await wait(30);
  buildTower(); progress(0.35);
  await wait(30);
  buildSite(); progress(0.55);
  await wait(30);
  buildTextures(); progress(0.75);
  await wait(30);
  buildInterior(); progress(0.9);

  // precompile shaders for both scenes so the first fly-in does not stutter
  renderer.compile(tower, camera);
  renderer.compile(interior, camera);
  progress(1);

  // intro sweep
  const o = state.orbit;
  const end = { theta: o.theta, phi: o.phi, radius: o.radius, ty: o.target.y };
  Object.assign(o, { theta: o.theta + 0.75, phi: 0.42, radius: 300 });
  o.target.y = 25;
  applyViewOffset();
  requestAnimationFrame(frame);
  await wait(900);
  $('intro').classList.add('done');
  await tween(4200, (t) => {
    o.theta = lerp(end.theta + 0.75, end.theta, t);
    o.phi = lerp(0.42, end.phi, t);
    o.radius = lerp(300, end.radius, t);
    o.target.y = lerp(25, end.ty, t);
  });
  state.mode = 'tower';
  ui.panel.classList.remove('hidden');
}

boot();
