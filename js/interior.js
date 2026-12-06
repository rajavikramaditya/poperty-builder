import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as TX from './textures.js';

/* A furnished apartment in local metres:
 *   x across the facade (-7.5 .. 7.5), z into the building (0 = glass, -9.5 = back),
 *   y up from the finished floor (ceiling at H). The facade looks towards +z.        */

export const H = 2.85;
const T = 0.12;           // wall thickness
const DOOR_H = 2.25;

/* Box UVs in real-world metres so every texture keeps the same sharp density. */
function worldUV(geo, meters, ox = 0, oy = 0, oz = 0) {
  const p = geo.attributes.position, n = geo.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    const x = p.getX(i) + ox, y = p.getY(i) + oy, z = p.getZ(i) + oz;
    let u, v;
    if (ax >= ay && ax >= az) { u = z; v = y; } else if (ay >= az) { u = x; v = z; } else { u = x; v = y; }
    uv[i * 2] = u / meters; uv[i * 2 + 1] = v / meters;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

export function buildApartment(onProgress = () => {}) {
  const root = new THREE.Group();
  root.name = 'apartment';
  const mats = [];
  const M = (o) => { const m = new THREE.MeshStandardMaterial(o); mats.push(m); return m; };
  const P = (o) => { const m = new THREE.MeshPhysicalMaterial(o); mats.push(m); return m; };

  /* ---------- textures ---------- */
  const tWal = TX.walnut(1024);
  const tTrav = TX.travertineTiles(1024);
  const tCal = TX.calacatta(1024);
  onProgress(0.4);
  const tOnyx = TX.warmOnyx(1024);
  const tFab = TX.fabric(512);
  const tLea = TX.leather(512);
  const tPla = TX.plaster(512);
  const tOak = TX.oakSlat(512);
  const tRug = TX.rug(1024);
  onProgress(0.7);
  const tArt = TX.painting(768, 960, 3);
  const tArt2 = TX.painting(768, 768, 8);
  const tLeaf = TX.leaf();

  const walnut = M({ map: tWal.map, bumpMap: tWal.bump, bumpScale: 1.2, roughness: 0.42, envMapIntensity: 0.6 });
  walnut.userData.m = tWal.meters;
  const trav = P({ map: tTrav.map, roughness: 0.14, clearcoat: 0.35, clearcoatRoughness: 0.12, envMapIntensity: 0.9 });
  trav.userData.m = tTrav.meters;
  const cal = P({ map: tCal.map, bumpMap: tCal.bump, bumpScale: 0.3, roughness: 0.1, clearcoat: 0.6, clearcoatRoughness: 0.05 });
  cal.userData.m = tCal.meters;
  const onyx = P({ map: tOnyx.map, roughness: 0.12, clearcoat: 0.5, clearcoatRoughness: 0.08 });
  onyx.userData.m = tOnyx.meters;
  const plaster = M({ map: tPla.map, roughness: 0.92, envMapIntensity: 0.4 });
  plaster.userData.m = tPla.meters;
  const oak = M({ map: tOak.map, roughness: 0.6 });
  oak.userData.m = tOak.meters;
  const fabricBlue = M({ color: 0x6f7b8e, map: tFab.map, bumpMap: tFab.bump, bumpScale: 1.5, roughness: 0.96, envMapIntensity: 0.3 });
  fabricBlue.userData.m = tFab.meters;
  const fabricSand = M({ color: 0xd9ccb8, map: tFab.map, bumpMap: tFab.bump, bumpScale: 1.5, roughness: 0.96, envMapIntensity: 0.3 });
  fabricSand.userData.m = tFab.meters;
  const linen = M({ color: 0xf3eee6, map: tFab.map, bumpMap: tFab.bump, bumpScale: 1, roughness: 0.95, envMapIntensity: 0.3 });
  linen.userData.m = tFab.meters;
  const rust = M({ color: 0xb5683a, map: tFab.map, bumpMap: tFab.bump, bumpScale: 1.5, roughness: 0.95 });
  rust.userData.m = tFab.meters;
  const leather = M({ color: 0x5a3a26, bumpMap: tLea.bump, bumpScale: 1.2, roughness: 0.55 });
  leather.userData.m = tLea.meters;
  const brass = M({ color: 0xc9a063, roughness: 0.28, metalness: 1 });
  const bronze = M({ color: 0x3a3029, roughness: 0.35, metalness: 0.9 });
  const black = P({ color: 0x0a0a0b, roughness: 0.12, clearcoat: 1 });
  const ceramicDark = P({ color: 0x2c221c, roughness: 0.3, clearcoat: 0.6 });
  const ceramicWhite = P({ color: 0xf4f1ec, roughness: 0.2, clearcoat: 0.8 });
  const tubMat = P({ color: 0xece2d2, roughness: 0.22, clearcoat: 0.9 });
  const mirror = M({ color: 0xffffff, roughness: 0.02, metalness: 1 });
  const glass = P({ color: 0xe8f2f5, roughness: 0.02, metalness: 0, transparent: true, opacity: 0.1, depthWrite: false, envMapIntensity: 1.4 });
  const sheer = M({ color: 0xf6f0e6, roughness: 1, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
  const rugMat = M({ map: tRug.map, bumpMap: tRug.bump, bumpScale: 2, roughness: 1, envMapIntensity: 0.2 });
  const artMat = M({ map: tArt, roughness: 0.85 });
  const art2Mat = M({ map: tArt2, roughness: 0.85 });
  const leafMat = M({ map: tLeaf, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.7 });
  const potMat = P({ color: 0xe9e2d7, roughness: 0.6 });
  const led = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.3, 1.4) });
  const ledSoft = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.15, 0.7) });
  const bulb = new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 4.6, 3) });
  const opal = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 2.7, 1.9) });

  /* ---------- helpers ---------- */
  function add(geo, mat, x, y, z, parent = root, { cast = true, receive = true, uv = true } = {}) {
    const m0 = Array.isArray(mat) ? mat.find((m) => m.userData.m) : mat;
    if (uv && m0 && m0.userData && m0.userData.m) worldUV(geo, m0.userData.m, x, y, z);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = cast; mesh.receiveShadow = receive;
    parent.add(mesh);
    return mesh;
  }
  const box = (w, h, d, mat, x, y, z, parent, o) => add(new THREE.BoxGeometry(w, h, d), mat, x, y, z, parent, o);
  const rbox = (w, h, d, r, mat, x, y, z, parent, o) => add(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2) * 0.999), mat, x, y, z, parent, o);
  const cyl = (rt, rb, h, mat, x, y, z, parent, seg = 32, o) => add(new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z, parent, { uv: false, ...o });

  // wall along x at z, from x0 to x1, with door openings [[a,b],...]; mats: [+z face, -z face]
  function wallX(z, x0, x1, matPZ, matNZ, doors = []) {
    const cuts = [x0, ...doors.flat(), x1];
    const faces = (m1, m2) => [m2, m2, m2, m2, m1, m2];
    for (let i = 0; i < cuts.length; i += 2) {
      const a = cuts[i], b = cuts[i + 1];
      if (b - a > 0.01) box(b - a, H, T, faces(matPZ, matNZ), (a + b) / 2, H / 2, z);
    }
    doors.forEach(([a, b]) => box(b - a, H - DOOR_H, T, faces(matPZ, matNZ), (a + b) / 2, DOOR_H + (H - DOOR_H) / 2, z));
  }
  function wallZ(x, z0, z1, matPX, matNX, doors = []) {
    const cuts = [z0, ...doors.flat(), z1];
    const faces = (m1, m2) => [m1, m2, m1, m1, m1, m1];
    for (let i = 0; i < cuts.length; i += 2) {
      const a = cuts[i], b = cuts[i + 1];
      if (b - a > 0.01) box(T, H, b - a, faces(matPX, matNX), x, H / 2, (a + b) / 2);
    }
    doors.forEach(([a, b]) => box(T, H - DOOR_H, b - a, faces(matPX, matNX), x, DOOR_H + (H - DOOR_H) / 2, (a + b) / 2));
  }

  /* ---------- floors, ceilings ---------- */
  const floors = [];
  function floorRect(x0, x1, z0, z1, mat, room) {
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
    g.rotateX(-Math.PI / 2);
    const m = add(g, mat, (x0 + x1) / 2, 0, (z0 + z1) / 2, root, { cast: false });
    m.userData.room = room;
    floors.push(m);
    const c = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
    c.rotateX(Math.PI / 2);
    add(c, plaster, (x0 + x1) / 2, H, (z0 + z1) / 2, root, { cast: false });
    return m;
  }
  floorRect(-3.5, 3.5, -5.5, 0, trav, 'living');
  floorRect(-7.5, 1, -9.5, -5.5, trav, 'kitchen');
  floorRect(-7.5, -3.5, -5.5, 0, trav, 'bed2');
  floorRect(3.5, 7.5, -5.5, 0, trav, 'master');
  floorRect(1, 7.5, -9.5, -5.5, cal, 'bath');

  // terrace decking and outdoor furniture (sits on the tower's own balcony slab)
  const deck = new THREE.PlaneGeometry(14.6, 1.5);
  deck.rotateX(-Math.PI / 2);
  const deckMesh = add(deck, trav, 0, 0.005, 0.78, root, { cast: false });
  deckMesh.userData.room = 'terrace';
  floors.push(deckMesh);
  rbox(0.7, 0.32, 1.9, 0.06, linen, 1.0, 0.24, 0.85);
  rbox(0.7, 0.32, 1.9, 0.06, linen, 2.2, 0.24, 0.85);
  rbox(0.75, 0.08, 1.95, 0.03, oak, 1.0, 0.06, 0.85);
  rbox(0.75, 0.08, 1.95, 0.03, oak, 2.2, 0.06, 0.85);
  cyl(0.25, 0.25, 0.45, ceramicWhite, 1.6, 0.225, 0.3, root, 24);
  cyl(0.38, 0.32, 0.7, potMat, -6.6, 0.35, 0.8, root, 24);
  cyl(0.38, 0.32, 0.7, potMat, 6.6, 0.35, 0.8, root, 24);

  /* ---------- walls ---------- */
  wallX(-9.5, -7.5, 1, plaster, plaster);
  wallX(-9.5, 1, 7.5, onyx, onyx);
  wallZ(-7.5, -9.5, 0, plaster, plaster);
  wallZ(7.5, -9.5, 0, plaster, plaster);
  wallX(-5.5, -7.5, -3.5, plaster, plaster);              // bedroom 2 / kitchen
  wallX(-5.5, 1, 3.5, walnut, onyx);                      // living / bath
  wallX(-5.5, 3.5, 7.5, plaster, onyx, [[3.62, 4.38]]);   // master / bath (door)
  wallZ(1, -9.5, -5.5, onyx, plaster);                    // bath / kitchen
  wallZ(-3.5, -5.5, 0, walnut, plaster, [[-5.3, -4.4]]);  // living / bedroom 2 (door)
  wallZ(3.5, -5.5, 0, plaster, plaster, [[-5.3, -4.4]]);  // master / living (door)
  // door leaves (open), walnut
  const doorLeaf = (x, z, rot) => { const d = rbox(0.05, DOOR_H - 0.02, 0.9, 0.01, walnut, 0, DOOR_H / 2, 0.45); const g = new THREE.Group(); root.add(g); g.add(d); g.position.set(x, 0, z); g.rotation.y = rot; };
  doorLeaf(-3.5, -4.4, -1.3);
  doorLeaf(3.5, -4.4, 1.3);
  doorLeaf(4.38, -5.5, 0.2);

  // façade: glass, mullions, sill and head
  box(15, H, 0.02, glass, 0, H / 2, -0.04, root, { cast: false, receive: false });
  for (let x = -7.5; x <= 7.51; x += 1.5) box(0.05, H, 0.1, bronze, x, H / 2, -0.04);
  box(15, 0.05, 0.14, bronze, 0, 0.025, -0.04);
  box(15, 0.1, 0.14, bronze, 0, H - 0.05, -0.04);
  // sheer curtains gathered at the ends of each room
  function curtain(x, w) {
    const g = new THREE.PlaneGeometry(w, H - 0.08, Math.round(w * 30), 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 18) * 0.05);
    g.computeVertexNormals();
    add(g, sheer, x, (H - 0.08) / 2, -0.28, root, { cast: false, receive: false, uv: false });
  }
  curtain(-3.0, 0.9); curtain(3.0, 0.9); curtain(-7.0, 0.8); curtain(7.0, 0.8);

  /* ---------- living room ---------- */
  // oak slat ceiling with a perimeter LED reveal
  const slat = new THREE.BoxGeometry(0.05, 0.07, 5.3);
  worldUV(slat, tOak.meters);
  const slats = new THREE.InstancedMesh(slat, oak, 44);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < 44; i++) { m4.makeTranslation(-3.25 + i * 0.15, H - 0.12, -2.75); slats.setMatrixAt(i, m4); }
  root.add(slats);
  box(6.7, 0.04, 5.3, walnut, 0, H - 0.08, -2.75, root, { cast: false });
  box(0.04, 0.02, 5.2, led, -3.38, H - 0.2, -2.75, root, { cast: false });
  box(0.04, 0.02, 5.2, led, 3.38, H - 0.2, -2.75, root, { cast: false });

  // media wall (on the walnut partition, facing +x)
  rbox(0.04, 1.18, 2.1, 0.02, black, -3.4, 1.5, -2.6);
  rbox(0.46, 0.34, 3.4, 0.03, walnut, -3.2, 0.44, -2.6);
  box(0.4, 0.02, 3.3, ledSoft, -3.22, 0.26, -2.6, root, { cast: false });
  const vaseGeo = new THREE.LatheGeometry([[0, 0], [0.1, 0], [0.18, 0.12], [0.2, 0.28], [0.13, 0.46], [0.06, 0.54], [0.07, 0.6], [0.05, 0.6]].map(([a, b]) => new THREE.Vector2(a, b)), 40);
  add(vaseGeo.clone(), ceramicDark, -3.2, 0.61, -3.8, root, { uv: false });
  add(vaseGeo.clone().scale(0.6, 0.6, 0.6), ceramicDark, -3.2, 0.61, -3.5, root, { uv: false });
  for (let i = 0; i < 3; i++) rbox(0.3, 0.035, 0.22, 0.008, [rust, linen, fabricBlue][i], -3.18, 0.63 + i * 0.036, -1.5);

  // sofa facing the media wall
  const sofa = new THREE.Group(); root.add(sofa); sofa.position.set(1.3, 0, -2.6);
  rbox(1.0, 0.36, 3.1, 0.06, fabricBlue, 0, 0.2, 0, sofa);
  rbox(0.26, 0.74, 3.1, 0.1, fabricBlue, 0.38, 0.45, 0, sofa);
  rbox(1.0, 0.6, 0.24, 0.09, fabricBlue, 0, 0.32, -1.6, sofa);
  rbox(1.0, 0.6, 0.24, 0.09, fabricBlue, 0, 0.32, 1.6, sofa);
  for (let i = 0; i < 3; i++) {
    rbox(0.82, 0.17, 0.99, 0.08, fabricBlue, -0.08, 0.46, -1.0 + i * 1.0, sofa);
    const back = rbox(0.2, 0.52, 0.98, 0.1, fabricBlue, 0.2, 0.78, -1.0 + i * 1.0, sofa);
    back.rotation.z = -0.15;
  }
  [[-1.2, rust], [-0.85, fabricSand], [1.15, rust]].forEach(([z, mat]) => { const p = rbox(0.14, 0.44, 0.44, 0.08, mat, 0.12, 0.76, z, sofa); p.rotation.z = -0.2; });
  for (const z of [-1.4, 1.4]) for (const x of [-0.4, 0.4]) cyl(0.025, 0.02, 0.06, brass, x, 0.03, z, sofa, 8);

  // coffee tables, travertine
  cyl(0.62, 0.62, 0.32, trav, -0.6, 0.16, -2.6, root, 48);
  cyl(0.38, 0.38, 0.42, trav, -1.25, 0.21, -1.8, root, 48);
  const bowl = new THREE.SphereGeometry(0.16, 32, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
  const b = add(bowl, brass, -0.5, 0.48, -2.7, root, { uv: false }); b.rotation.x = Math.PI;
  for (let i = 0; i < 2; i++) rbox(0.34, 0.04, 0.26, 0.01, [linen, rust][i], -0.85, 0.34 + i * 0.04, -2.45);
  // rug
  const rugGeo = new RoundedBoxGeometry(3.8, 0.015, 3.6, 2, 0.007);
  const rugMesh = new THREE.Mesh(rugGeo, rugMat);
  rugMesh.position.set(-0.4, 0.008, -2.6); rugMesh.receiveShadow = true;
  root.add(rugMesh);

  // lounge chairs by the glass
  function lounge(x, z, rot) {
    const g = new THREE.Group(); root.add(g); g.position.set(x, 0, z); g.rotation.y = rot;
    rbox(0.78, 0.14, 0.78, 0.06, leather, 0, 0.38, 0, g);
    const bk = rbox(0.78, 0.6, 0.12, 0.05, leather, 0, 0.7, -0.38, g); bk.rotation.x = -0.25;
    for (const s of [-1, 1]) {
      rbox(0.05, 0.05, 0.82, 0.02, walnut, s * 0.41, 0.58, -0.02, g);
      for (const zz of [-0.36, 0.34]) rbox(0.05, 0.58, 0.05, 0.02, walnut, s * 0.41, 0.29, zz, g);
    }
  }
  lounge(-2.4, -0.95, 0.5);
  lounge(-0.6, -0.8, -0.35);

  // sputnik chandelier
  const chand = new THREE.Group(); root.add(chand); chand.position.set(-0.6, 2.05, -2.6);
  cyl(0.008, 0.008, H - 2.05 - 0.1, brass, 0, (H - 2.05 - 0.1) / 2, 0, chand, 6);
  add(new THREE.SphereGeometry(0.06, 16, 12), brass, 0, 0, 0, chand, { uv: false });
  for (let i = 0; i < 18; i++) {
    const phi = Math.acos(1 - 2 * (i + 0.5) / 18), th = Math.PI * (1 + Math.sqrt(5)) * i;
    const dir = new THREE.Vector3(Math.sin(phi) * Math.cos(th), Math.cos(phi) * 0.6, Math.sin(phi) * Math.sin(th)).normalize();
    const len = 0.32 + (i % 3) * 0.07;
    const arm = cyl(0.006, 0.006, len, brass, 0, 0, 0, chand, 5, { cast: false });
    arm.position.copy(dir.clone().multiplyScalar(len / 2));
    arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    const bl = add(new THREE.SphereGeometry(0.03, 10, 8), bulb, 0, 0, 0, chand, { uv: false, cast: false });
    bl.position.copy(dir.multiplyScalar(len + 0.02));
  }

  // art above the sofa (on the master partition, facing -x)
  const art = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.85), artMat);
  art.rotation.y = -Math.PI / 2; art.position.set(3.42, 1.6, -2.6);
  root.add(art);
  box(0.03, 1.91, 1.56, black, 3.43, 1.6, -2.6);

  // arc floor lamp
  const arc = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0.05, 0), new THREE.Vector3(0, 2.3, 0), new THREE.Vector3(-1.1, 1.85, 0));
  const lamp = new THREE.Group(); root.add(lamp); lamp.position.set(2.0, 0, -0.55); lamp.rotation.y = -0.4;
  add(new THREE.TubeGeometry(arc, 40, 0.015, 8), brass, 0, 0, 0, lamp, { uv: false });
  cyl(0.18, 0.2, 0.06, black, 0, 0.03, 0, lamp, 32);
  const shade = add(new THREE.SphereGeometry(0.2, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), brass, -1.1, 1.82, 0, lamp, { uv: false });
  shade.material = brass; shade.scale.y = 0.7;
  add(new THREE.SphereGeometry(0.05, 10, 8), bulb, -1.1, 1.75, 0, lamp, { uv: false, cast: false });

  // fiddle-leaf fig
  function plant(x, z, s = 1) {
    const g = new THREE.Group(); root.add(g); g.position.set(x, 0, z); g.scale.setScalar(s);
    cyl(0.26, 0.2, 0.5, potMat, 0, 0.25, 0, g, 32);
    const rr = TX.rng(Math.round(x * 100 + z * 7));
    for (let st = 0; st < 3; st++) {
      const top = new THREE.Vector3((rr() - 0.5) * 0.4, 1.4 + rr() * 0.5, (rr() - 0.5) * 0.4);
      const c = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0.45, 0), new THREE.Vector3(top.x * 0.2, 1.0, top.z * 0.2), top);
      add(new THREE.TubeGeometry(c, 12, 0.018, 5), bronze, 0, 0, 0, g, { uv: false });
      for (let k = 0; k < 9; k++) {
        const t = 0.45 + (k / 9) * 0.55;
        const p = c.getPoint(t);
        const lf = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.38), leafMat);
        lf.position.copy(p);
        lf.rotation.set(-0.6 + rr() * 0.6, rr() * Math.PI * 2, (rr() - 0.5) * 0.8);
        lf.translateY(0.16);
        lf.castShadow = true;
        g.add(lf);
      }
    }
  }
  plant(-3.05, -0.55);
  plant(7.0, -5.0, 0.8);

  /* ---------- kitchen and dining ---------- */
  // tall walnut wall with oven + fridge
  rbox(2.1, 2.5, 0.64, 0.01, walnut, -6.4, 1.25, -9.12);
  rbox(0.62, 0.62, 0.02, 0.005, black, -6.8, 1.3, -8.79);
  box(1.8, 0.02, 0.02, brass, -6.4, 2.35, -8.79);
  // base run with marble top and splash
  rbox(6.1, 0.86, 0.62, 0.01, walnut, -2.25, 0.45, -9.13);
  box(6.1, 0.04, 0.66, cal, -2.25, 0.9, -9.12);
  box(6.1, 0.7, 0.02, cal, -2.25, 1.27, -9.43);
  box(6.1, 0.02, 0.05, ledSoft, -2.25, 1.6, -9.4, root, { cast: false });
  box(6.1, 0.05, 0.3, walnut, -2.25, 1.65, -9.3);
  rbox(0.7, 0.01, 0.5, 0.004, black, -1.3, 0.925, -9.1);
  rbox(0.6, 0.02, 0.42, 0.01, ceramicDark, -3.6, 0.915, -9.1);
  const tap = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.32, 0), new THREE.Vector3(0, 0.38, 0.12), new THREE.Vector3(0, 0.3, 0.2)]);
  add(new THREE.TubeGeometry(tap, 20, 0.014, 8), brass, -3.6, 0.92, -9.32, root, { uv: false });
  // decor on the shelf
  add(vaseGeo.clone().scale(0.5, 0.5, 0.5), ceramicWhite, -4.4, 1.675, -9.3, root, { uv: false });
  add(vaseGeo.clone().scale(0.4, 0.6, 0.4), ceramicDark, -0.4, 1.675, -9.3, root, { uv: false });
  // waterfall island
  rbox(3.0, 0.05, 1.05, 0.01, cal, -2.5, 0.92, -7.1);
  rbox(0.05, 0.92, 1.05, 0.01, cal, -4.0, 0.46, -7.1);
  rbox(0.05, 0.92, 1.05, 0.01, cal, -1.0, 0.46, -7.1);
  rbox(2.9, 0.84, 0.9, 0.01, walnut, -2.5, 0.43, -7.15);
  for (let i = 0; i < 3; i++) {
    const x = -3.4 + i * 0.9;
    cyl(0.2, 0.2, 0.07, leather, x, 0.74, -6.3, root, 24);
    cyl(0.018, 0.018, 0.7, brass, x, 0.37, -6.3, root, 8);
    const ring = add(new THREE.TorusGeometry(0.16, 0.01, 6, 24), brass, x, 0.25, -6.3, root, { uv: false });
    ring.rotation.x = Math.PI / 2;
    cyl(0.18, 0.18, 0.015, brass, x, 0.008, -6.3, root, 24);
  }
  for (let i = 0; i < 3; i++) {
    const x = -3.4 + i * 0.9;
    cyl(0.003, 0.003, H - 1.95, black, x, (H + 1.95) / 2, -7.1, root, 4, { cast: false });
    add(new THREE.SphereGeometry(0.13, 24, 16), opal, x, 1.85, -7.1, root, { uv: false, cast: false });
  }
  // dining
  cyl(0.7, 0.7, 0.04, walnut, -6.2, 0.76, -6.9, root, 48);
  cyl(0.09, 0.3, 0.74, bronze, -6.2, 0.37, -6.9, root, 24);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const g = new THREE.Group(); root.add(g);
    g.position.set(-6.2 + Math.cos(a) * 0.85, 0, -6.9 + Math.sin(a) * 0.85);
    g.rotation.y = -a - Math.PI / 2;
    rbox(0.48, 0.07, 0.46, 0.03, fabricSand, 0, 0.47, 0, g);
    rbox(0.48, 0.42, 0.06, 0.03, fabricSand, 0, 0.76, 0.22, g);
    for (const [dx, dz] of [[-0.2, -0.18], [0.2, -0.18], [-0.2, 0.2], [0.2, 0.2]]) cyl(0.015, 0.012, 0.45, bronze, dx, 0.22, dz, g, 6);
  }
  const pend = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.42, 0.25, 32, 1, true), brass);
  pend.material = brass;
  pend.position.set(-6.2, 1.9, -6.9); root.add(pend);
  cyl(0.003, 0.003, H - 2.02, black, -6.2, (H + 2.02) / 2, -6.9, root, 4, { cast: false });
  add(new THREE.SphereGeometry(0.07, 12, 8), bulb, -6.2, 1.86, -6.9, root, { uv: false, cast: false });
  const art2 = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.3), art2Mat);
  art2.rotation.y = Math.PI / 2; art2.position.set(-7.43, 1.6, -6.9); root.add(art2);

  /* ---------- bedroom 2 (or study for one-bed units) ---------- */
  const bed2 = new THREE.Group(); root.add(bed2);
  const study = new THREE.Group(); root.add(study);
  function bed(parent, x, z, w, rot) {
    const g = new THREE.Group(); parent.add(g); g.position.set(x, 0, z); g.rotation.y = rot;
    rbox(w + 0.1, 0.3, 2.15, 0.05, fabricSand, 0, 0.2, 0, g);
    rbox(w, 0.26, 2.05, 0.1, linen, 0, 0.47, 0.02, g);
    rbox(w + 0.5, 1.25, 0.12, 0.05, fabricSand, 0, 0.75, -1.12, g);
    rbox(w * 0.95, 0.08, 0.9, 0.04, rust, 0, 0.62, 0.55, g);
    for (const s of [-1, 1]) {
      const pl = rbox(w * 0.42, 0.16, 0.5, 0.07, linen, s * w * 0.23, 0.66, -0.72, g); pl.rotation.x = -0.35;
    }
    for (const s of [-1, 1]) {
      rbox(0.5, 0.45, 0.42, 0.02, walnut, s * (w / 2 + 0.36), 0.3, -0.85, g);
      cyl(0.09, 0.07, 0.3, ceramicWhite, s * (w / 2 + 0.36), 0.68, -0.85, g, 20);
      const shadeM = add(new THREE.CylinderGeometry(0.15, 0.17, 0.2, 24, 1, true), linen, s * (w / 2 + 0.36), 0.92, -0.85, g, { uv: false });
      shadeM.material = new THREE.MeshStandardMaterial({ color: 0xfff1da, emissive: 0xffc98a, emissiveIntensity: 1.2, side: THREE.DoubleSide, transparent: true, opacity: 0.92 });
      mats.push(shadeM.material);
    }
    return g;
  }
  bed(bed2, -5.5, -4.25, 1.6, 0);
  const rug2 = new THREE.Mesh(new RoundedBoxGeometry(2.6, 0.012, 2.0, 2, 0.006), rugMat);
  rug2.position.set(-5.5, 0.006, -2.9); rug2.receiveShadow = true; bed2.add(rug2);
  // study
  rbox(1.8, 0.05, 0.75, 0.01, walnut, -5.5, 0.75, -0.75, study);
  for (const s of [-1, 1]) rbox(0.05, 0.75, 0.7, 0.01, walnut, -5.5 + s * 0.85, 0.375, -0.75, study);
  rbox(0.55, 0.08, 0.55, 0.04, leather, -5.5, 0.48, -1.45, study);
  rbox(0.55, 0.5, 0.08, 0.04, leather, -5.5, 0.78, -1.72, study);
  rbox(0.4, 0.26, 0.02, 0.01, black, -5.5, 0.95, -0.95, study);
  rbox(3.4, 2.2, 0.38, 0.01, walnut, -5.5, 1.1, -5.25, study);
  for (let r = 0; r < 4; r++) for (let i = 0; i < 10; i++) {
    if (TX.rng(r * 17 + i)() < 0.3) continue;
    box(0.04 + TX.rng(i + r)() * 0.04, 0.22 + TX.rng(i * 3 + r)() * 0.08, 0.24, [rust, linen, fabricBlue, leather][(i + r) % 4], -7.0 + i * 0.3, 0.4 + r * 0.52, -5.05, study);
  }
  rbox(0.85, 0.4, 2.0, 0.08, fabricSand, -7.0, 0.22, -2.8, study);

  /* ---------- master suite ---------- */
  bed(root, 5.95, -4.3, 1.8, 0);
  box(3.9, 0.02, 0.03, ledSoft, 5.55, 1.45, -5.42, root, { cast: false });
  const rug3 = new THREE.Mesh(new RoundedBoxGeometry(3.0, 0.012, 2.4, 2, 0.006), rugMat);
  rug3.position.set(5.95, 0.006, -3.2); rug3.receiveShadow = true; root.add(rug3);
  rbox(1.5, 0.45, 0.45, 0.05, leather, 5.95, 0.24, -2.9);
  // freestanding tub at the glass
  const tubProfile = [[0, 0.03], [0.48, 0.03], [0.66, 0.12], [0.76, 0.44], [0.78, 0.58], [0.73, 0.6], [0.7, 0.5], [0.62, 0.18], [0, 0.13]].map(([a, b2]) => new THREE.Vector2(a, b2));
  const tub = add(new THREE.LatheGeometry(tubProfile, 80), tubMat, 5.9, 0, -1.25, root, { uv: false });
  tub.scale.set(1.25, 1, 0.72);
  const waterM = P({ color: 0xbfdde0, roughness: 0.02, transparent: true, opacity: 0.6, depthWrite: false });
  const wtr = add(new THREE.CircleGeometry(0.64, 48), waterM, 5.9, 0.47, -1.25, root, { uv: false, cast: false });
  wtr.rotation.x = -Math.PI / 2; wtr.scale.set(1.25, 0.72, 1);
  const filler = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.95, 0), new THREE.Vector3(0, 1.05, 0.12), new THREE.Vector3(0, 0.95, 0.24)]);
  add(new THREE.TubeGeometry(filler, 24, 0.018, 8), brass, 4.75, 0, -1.25, root, { uv: false }).rotation.y = Math.PI / 2;
  rbox(0.4, 0.42, 0.4, 0.05, oak, 7.05, 0.21, -1.25);
  rbox(0.3, 0.04, 0.2, 0.01, linen, 7.05, 0.45, -1.25);

  /* ---------- bathroom ---------- */
  rbox(3.0, 0.5, 0.55, 0.01, walnut, 4.6, 0.75, -9.18);
  box(3.0, 0.05, 0.58, cal, 4.6, 1.02, -9.17);
  for (const x of [3.9, 5.3]) {
    const basin = add(new THREE.CylinderGeometry(0.22, 0.17, 0.12, 40), ceramicWhite, x, 1.1, -9.15, root, { uv: false });
    basin.material = ceramicWhite;
    add(new THREE.TubeGeometry(tap, 20, 0.012, 8), brass, x, 1.04, -9.42, root, { uv: false });
  }
  box(2.8, 1.0, 0.02, mirror, 4.6, 1.75, -9.43, root, { cast: false });
  box(2.9, 0.02, 0.04, led, 4.6, 2.28, -9.41, root, { cast: false });
  box(2.9, 0.02, 0.04, ledSoft, 4.6, 0.48, -9.41, root, { cast: false });
  // walk-in shower
  box(0.02, 2.2, 2.0, glass, 6.0, 1.1, -8.5, root, { cast: false, receive: false });
  box(0.04, 2.2, 0.04, brass, 6.0, 1.1, -7.5);
  cyl(0.15, 0.15, 0.02, brass, 6.8, 2.25, -8.6, root, 32);
  cyl(0.01, 0.01, 0.5, brass, 6.8, 2.5, -8.6, root, 6);
  // WC
  const wc = add(new THREE.CylinderGeometry(0.2, 0.17, 0.4, 32), ceramicWhite, 1.5, 0.2, -9.05, root, { uv: false });
  wc.scale.z = 1.3;
  rbox(0.38, 0.5, 0.12, 0.04, ceramicWhite, 1.5, 0.55, -9.36);
  for (let i = 0; i < 3; i++) rbox(0.42, 0.09, 0.3, 0.04, linen, 7.0, 0.3 + i * 0.1, -6.3);
  rbox(0.55, 0.03, 0.36, 0.01, oak, 7.0, 0.24, -6.3);
  box(0.03, 0.02, 3.9, ledSoft, 7.42, H - 0.25, -7.5, root, { cast: false });

  /* ---------- lights ---------- */
  const lights = [];
  const pl = (x, y, z, color, intensity, dist) => {
    const l = new THREE.PointLight(color, 0, dist, 2);
    l.position.set(x, y, z);
    l.userData.base = intensity;
    root.add(l); lights.push(l);
    return l;
  };
  pl(-0.6, 2.0, -2.6, 0xffc58a, 9, 7);            // chandelier
  pl(-2.5, 1.8, -7.1, 0xffcf96, 7, 6);            // island pendants
  pl(-6.2, 1.8, -6.9, 0xffc58a, 4, 5);            // dining
  pl(-5.5, 2.2, -3.0, 0xffcf96, 4, 6);            // bedroom 2
  pl(6.0, 2.2, -3.2, 0xffcf96, 3.5, 6);             // master
  pl(3.0, 2.3, -6.6, 0xffd6a6, 3.2, 5);             // bath
  pl(1.2, 1.5, -0.6, 0xffc58a, 3, 5);             // arc lamp

  // the sky through the glass, as a large soft area light
  const skyLight = new THREE.RectAreaLight(0xffffff, 0, 15, H * 0.95);
  skyLight.position.set(0, H / 2, -0.2);
  skyLight.lookAt(0, H / 2, -5);
  skyLight.userData.area = true;
  root.add(skyLight);
  lights.push(skyLight);

  // hotspots (local positions) with short product facts
  const hotspots = [
    { room: 'living', p: [-0.6, 0.4, -2.6], t: 'Honed travertine', d: 'Large-format 90 × 90 cm Italian travertine with underfloor heating and cooling.' },
    { room: 'living', p: [0, 2.7, -2.0], t: 'Oak slat ceiling', d: 'Acoustic oak battens with a 3,000 K LED reveal on a smart-home scene.' },
    { room: 'living', p: [-3.4, 1.5, -2.6], t: 'Walnut media wall', d: 'Book-matched walnut veneer with concealed AV, 85″ screen ready.' },
    { room: 'living', p: [0, 1.7, -0.1], t: 'Floor-to-ceiling glazing', d: '2.9 m high low-E double glazing, sliding panels open to the terrace.' },
    { room: 'kitchen', p: [-2.5, 1.0, -7.1], t: 'Waterfall island', d: 'Calacatta marble, 3 m island with integrated induction and seating for three.' },
    { room: 'kitchen', p: [-6.4, 1.3, -8.8], t: 'Integrated appliances', d: 'Gaggenau oven, steam oven, wine cooler and panel-ready fridge.' },
    { room: 'master', p: [5.9, 0.7, -1.25], t: 'Freestanding tub', d: 'Solid-surface soaking tub at the window, with a floor-mounted brass filler.' },
    { room: 'master', p: [5.95, 1.2, -5.4], t: 'Upholstered headboard', d: 'Full-width linen panel with integrated reading lights.' },
    { room: 'bath', p: [4.6, 1.75, -9.4], t: 'Backlit mirror wall', d: 'Twin basins on a floating walnut vanity, onyx-effect porcelain walls.' },
    { room: 'bath', p: [6.8, 1.6, -8.5], t: 'Walk-in rain shower', d: 'Frameless glass, 300 mm brass rain head, linear drain.' },
    { room: 'bed2', p: [-5.5, 0.6, -4.2], t: 'Bedroom 2', d: 'Queen bed with built-in wardrobes and the same sea-facing glass.' },
    { room: 'terrace', p: [1.6, 0.6, 0.6], t: 'Private terrace', d: 'Travertine-paved terrace with glass balustrade. The view is the real one from this unit.' },
  ];

  // walk-graph: every room is reached from the living room through its door
  const V = (x, z) => new THREE.Vector3(x, 1.6, z);
  const ROOMS = {
    entry: { pos: new THREE.Vector3(0, 2.0, 16), look: new THREE.Vector3(0, 1.4, -3), via: [] },
    living: { label: 'Living', pos: V(2.75, -0.75), look: new THREE.Vector3(-3.3, 1.05, -4.4), via: [] },
    kitchen: { label: 'Kitchen & dining', pos: V(0.2, -4.6), look: new THREE.Vector3(-4.8, 1.0, -8.6), via: [] },
    master: { label: 'Master suite', pos: V(4.0, -0.8), look: new THREE.Vector3(6.4, 0.75, -4.8), via: [V(2.6, -4.85), V(4.1, -4.85), V(4.05, -2.6)] },
    bath: { label: 'Master bath', pos: V(4.0, -5.95), look: new THREE.Vector3(5.6, 1.05, -9.5), via: [V(2.6, -4.85), V(4.0, -4.85), V(4.0, -5.5)] },
    bed2: { label: 'Bedroom 2', pos: V(-4.0, -0.8), look: new THREE.Vector3(-6.3, 0.8, -4.6), via: [V(-2.6, -4.85), V(-4.0, -4.85), V(-4.0, -2.6)] },
    terrace: { label: 'Terrace', pos: V(-1.4, 1.0), look: new THREE.Vector3(3.5, 0.9, 12), via: [V(-1.2, -0.6)] },
  };
  // which room a floor point belongs to
  function roomAt(x, z) {
    if (z > -0.02) return 'terrace';
    if (z > -5.5) return x < -3.5 ? 'bed2' : x > 3.5 ? 'master' : 'living';
    return x < 1 ? 'kitchen' : 'bath';
  }

  function setUnit(u) {
    const isStudy = u.beds < 2;
    bed2.visible = !isStudy;
    study.visible = isStudy;
    ROOMS.bed2.label = isStudy ? 'Study' : 'Bedroom 2';
    hotspots.find((h) => h.room === 'bed2').t = isStudy ? 'Study' : 'Bedroom 2';
    hotspots.find((h) => h.room === 'bed2').d = isStudy
      ? 'Home office with built-in walnut library and a daybed for guests.'
      : `${u.beds - 1 > 1 ? `One of ${u.beds - 1} secondary bedrooms` : 'Secondary bedroom'}, with built-in wardrobes and the same view.`;
  }

  function setLights(on, preset) {
    const k = preset === 'day' ? 0.35 : preset === 'night' ? 1.25 : 1;
    const sky = preset === 'day' ? [5, 0xfff6ea] : preset === 'night' ? [0.25, 0x8ea6ff] : [2.4, 0xffc89a];
    lights.forEach((l) => {
      if (l.userData.area) { l.intensity = on ? sky[0] : 0; l.color.set(sky[1]); }
      else l.intensity = on ? l.userData.base * k : 0;
    });
    const e = preset === 'day' ? 0.5 : 1;
    led.color.setRGB(3.2 * e, 2.3 * e, 1.4 * e);
    ledSoft.color.setRGB(1.6 * e, 1.15 * e, 0.7 * e);
  }

  onProgress(1);
  return { root, mats, floors, ROOMS, hotspots, roomAt, setUnit, setLights };
}
