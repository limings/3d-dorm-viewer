import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

// ============================================================
// 1. Floor plan coordinates (meters, X: West->East, Z: North->South)
// Exact match to uploaded Lianjia floor plan (mm -> m)
// ============================================================
const X0 = 0.000;  // Balcony west outer
const X1 = 1.135;  // Balcony east / Bedroom B west / Living west
const X2 = 3.472;  // Living south-west indent / Entrance west (1.135 + 2.337)
const X3 = 4.289;  // Bedroom B / Bedroom A divider (1.135 + 3.154)
const X4 = 5.526;  // Living & Entrance east / Bath & Kitchen west (3.472 + 2.054)
const X5 = 7.112;  // Bedroom A & Bath east (4.289 + 2.823)
const X6 = 8.348;  // Kitchen east (5.526 + 2.822)

const Z0 = 0.000;  // North outer wall
const Z1 = 3.842;  // Bedrooms & Balcony south / Living & Bath north
const Z2 = 6.361;  // Bath south / Kitchen north (3.842 + 2.519)
const Z3 = 6.706;  // Living west-wing south wall (3.842 + 2.864)
const Z4 = 8.150;  // South outer wall (Entrance & Kitchen)

const H = 2.75;    // Ceiling height
const WALL_OUT = 0.18;
const WALL_IN = 0.12;

// ============================================================
// 2. Procedural Japanese Materials & Textures
// ============================================================
function makeCanvas(w, h, fn) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  fn(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function oakPlankTexture(baseHex = '#cfa676', rows = 8) {
  return makeCanvas(512, 512, (ctx, w, h) => {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, w, h);
    const rh = h / rows;
    for (let r = 0; r < rows; r++) {
      const shift = (r % 2) * 170 + (r * 37) % 120;
      const tone = (r % 3 - 1) * 7;
      ctx.fillStyle = `rgb(${207 + tone},${166 + tone},${118 + tone})`;
      ctx.fillRect(0, r * rh, w, rh);
      // wood grain lines
      for (let i = 0; i < 18; i++) {
        const y = r * rh + (i + 0.5) * (rh / 18);
        ctx.strokeStyle = `rgba(120,82,42,${0.05 + (i % 4) * 0.025})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, y);
        for (let x = 0; x <= w; x += 32) {
          ctx.lineTo(x, y + Math.sin(x * 0.02 + r + i) * 1.4);
        }
        ctx.stroke();
      }
      // plank seams
      ctx.strokeStyle = 'rgba(95,64,32,0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, r * rh);
      ctx.lineTo(w, r * rh);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(shift % w, r * rh);
      ctx.lineTo(shift % w, (r + 1) * rh);
      ctx.stroke();
    }
  });
}

function solidWoodTexture(r0, g0, b0) {
  return makeCanvas(256, 256, (ctx, w, h) => {
    ctx.fillStyle = `rgb(${r0},${g0},${b0})`;
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 2) {
      const d = Math.sin(y * 0.15) * 6 + (Math.random() - 0.5) * 5;
      ctx.fillStyle = `rgba(${Math.max(0, r0 - 35 + d)},${Math.max(0, g0 - 30 + d)},${Math.max(0, b0 - 25 + d)},0.22)`;
      ctx.fillRect(0, y, w, 1.5);
    }
  });
}

function tatamiTexture() {
  return makeCanvas(512, 256, (ctx, w, h) => {
    ctx.fillStyle = '#c8be88';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 3) {
      ctx.fillStyle = y % 6 === 0 ? 'rgba(130,122,74,0.16)' : 'rgba(245,240,210,0.14)';
      ctx.fillRect(0, y, w, 2);
    }
    for (let x = 0; x < w; x += 12) {
      ctx.fillStyle = 'rgba(110,104,60,0.06)';
      ctx.fillRect(x, 0, 2, h);
    }
    // dark olive-brown heri borders
    ctx.fillStyle = '#535841';
    ctx.fillRect(0, 0, w, 14);
    ctx.fillRect(0, h - 14, w, 14);
  });
}

function plasterTexture() {
  return makeCanvas(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#f3eee4';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 2400; i++) {
      const x = Math.random() * w, y = Math.random() * h;
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,250,0.22)' : 'rgba(195,182,160,0.14)';
      ctx.fillRect(x, y, 2, 2);
    }
  });
}

function tileTexture(bg, line, cols, rows) {
  return makeCanvas(256, 256, (ctx, w, h) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 700; i++) {
      ctx.fillStyle = 'rgba(0,0,0,0.03)';
      ctx.fillRect(Math.random() * w, Math.random() * h, 3, 3);
    }
    ctx.strokeStyle = line;
    ctx.lineWidth = 2;
    for (let c = 0; c <= cols; c++) {
      ctx.beginPath(); ctx.moveTo(c * w / cols, 0); ctx.lineTo(c * w / cols, h); ctx.stroke();
    }
    for (let r = 0; r <= rows; r++) {
      ctx.beginPath(); ctx.moveTo(0, r * h / rows); ctx.lineTo(w, r * h / rows); ctx.stroke();
    }
  });
}

function scrollArtTexture() {
  return makeCanvas(256, 512, (ctx, w, h) => {
    // silk mount
    ctx.fillStyle = '#dfd5c0';
    ctx.fillRect(0, 0, w, h);
    // inner paper
    ctx.fillStyle = '#f7f3e8';
    ctx.fillRect(26, 68, w - 52, h - 136);
    ctx.strokeStyle = '#b9a88a';
    ctx.lineWidth = 2;
    ctx.strokeRect(26, 68, w - 52, h - 136);
    // misty sumi-e mountains
    ctx.fillStyle = 'rgba(55,60,58,0.22)';
    ctx.beginPath();
    ctx.moveTo(26, 330);
    ctx.quadraticCurveTo(95, 220, 155, 290);
    ctx.quadraticCurveTo(195, 250, w - 26, 315);
    ctx.lineTo(w - 26, 380); ctx.lineTo(26, 380); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(40,45,44,0.45)';
    ctx.beginPath();
    ctx.moveTo(26, 365);
    ctx.quadraticCurveTo(110, 295, 180, 350);
    ctx.quadraticCurveTo(210, 330, w - 26, 360);
    ctx.lineTo(w - 26, 400); ctx.lineTo(26, 400); ctx.closePath();
    ctx.fill();
    // pine branch stroke
    ctx.strokeStyle = '#333633';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(w - 28, 150);
    ctx.quadraticCurveTo(165, 165, 105, 195);
    ctx.stroke();
    // red hanko seal
    ctx.fillStyle = '#b63b2d';
    ctx.fillRect(54, 120, 16, 16);
  });
}

function linenTexture(hex = '#e7dfd2') {
  return makeCanvas(256, 256, (ctx, w, h) => {
    ctx.fillStyle = hex;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < w; i += 4) {
      ctx.fillStyle = 'rgba(120,105,85,0.06)';
      ctx.fillRect(i, 0, 1, h);
      ctx.fillRect(0, i, w, 1);
    }
  });
}

// Shared Materials
const floorTex = oakPlankTexture('#cfa676', 8);
floorTex.repeat.set(3.5, 3.5);
const matOakFloor = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.58, metalness: 0.02 });

const oakTex = solidWoodTexture(202, 160, 112);
const matOak = new THREE.MeshStandardMaterial({ map: oakTex, roughness: 0.52, metalness: 0.02 });
const matOakDark = new THREE.MeshStandardMaterial({ map: solidWoodTexture(152, 112, 74), roughness: 0.48, metalness: 0.03 });
const matHinoki = new THREE.MeshStandardMaterial({ map: solidWoodTexture(228, 203, 162), roughness: 0.55, metalness: 0.01 });

const plasterTex = plasterTexture();
plasterTex.repeat.set(4, 2);
const matWall = new THREE.MeshStandardMaterial({ map: plasterTex, roughness: 0.9, metalness: 0.0 });
const matWallCut = new THREE.MeshStandardMaterial({ color: 0x625548, roughness: 0.85 });
const matCeil = new THREE.MeshStandardMaterial({ color: 0xf7f3ea, roughness: 0.92 });

const matGenkanStone = new THREE.MeshStandardMaterial({
  map: tileTexture('#7b7770', '#5f5b55', 3, 3), roughness: 0.78
});
const matBathTile = new THREE.MeshStandardMaterial({
  map: tileTexture('#d8d4cb', '#bfb9ae', 4, 4), roughness: 0.55
});
const matKitchenTile = new THREE.MeshStandardMaterial({
  map: tileTexture('#e5e1d8', '#cdc7bc', 4, 4), roughness: 0.5
});
const matSubwayTile = new THREE.MeshStandardMaterial({
  map: tileTexture('#f4f2ec', '#d7d3c8', 6, 10), roughness: 0.32
});
const matQuartz = new THREE.MeshStandardMaterial({ color: 0xf6f4ef, roughness: 0.22, metalness: 0.05 });
const matLinen = new THREE.MeshStandardMaterial({ map: linenTexture('#e8e1d3'), roughness: 0.92 });
const matLinenWarm = new THREE.MeshStandardMaterial({ map: linenTexture('#d7cab6'), roughness: 0.92 });
const matLinenSage = new THREE.MeshStandardMaterial({ map: linenTexture('#b7bfa9'), roughness: 0.92 });
const matRug = new THREE.MeshStandardMaterial({ map: linenTexture('#d9ceb9'), roughness: 0.96 });
const matShoji = new THREE.MeshStandardMaterial({
  color: 0xfbf7ec, roughness: 0.85, transparent: true, opacity: 0.86,
  emissive: 0xffe8c2, emissiveIntensity: 0.08
});
const matGlass = new THREE.MeshPhysicalMaterial({
  color: 0xdff0f5, transparent: true, opacity: 0.24, roughness: 0.08, metalness: 0.05
});
const matIndigo = new THREE.MeshStandardMaterial({ map: linenTexture('#324863'), roughness: 0.9, side: THREE.DoubleSide });
const matCeramic = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.25 });
const matDarkMetal = new THREE.MeshStandardMaterial({ color: 0x383532, roughness: 0.4, metalness: 0.7 });
const matChrome = new THREE.MeshStandardMaterial({ color: 0xd8dce0, roughness: 0.2, metalness: 0.85 });
const matLeaf = new THREE.MeshStandardMaterial({ color: 0x5c7a4e, roughness: 0.75 });
const matLeafDark = new THREE.MeshStandardMaterial({ color: 0x435d39, roughness: 0.78 });
const matLampGlow = new THREE.MeshStandardMaterial({
  color: 0xfff6e5, emissive: 0xffd599, emissiveIntensity: 0.55, roughness: 0.9
});
const matTatami = new THREE.MeshStandardMaterial({ map: tatamiTexture(), roughness: 0.88 });
const matScroll = new THREE.MeshStandardMaterial({ map: scrollArtTexture(), roughness: 0.85 });

// ============================================================
// 3. Renderer, Scene, Camera, Lighting
// ============================================================
const container = document.getElementById('app');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
container.appendChild(renderer.domElement);

const labelRenderer = new CSS2DRenderer();
labelRenderer.setSize(window.innerWidth, window.innerHeight);
labelRenderer.domElement.style.position = 'fixed';
labelRenderer.domElement.style.inset = '0';
labelRenderer.domElement.style.zIndex = '5';
labelRenderer.domElement.style.pointerEvents = 'none';
document.body.appendChild(labelRenderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xeae4d9);

const camera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 0.08, 80);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.495;
controls.minDistance = 0.8;
controls.maxDistance = 26;

// Lights
const hemiLight = new THREE.HemisphereLight(0xfffaf0, 0xcab9a0, 0.95);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff1dc, 1.65);
sunLight.position.set(-7.5, 11, -3.5); // Soft morning/afternoon light from west-north
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.left = -8;
sunLight.shadow.camera.right = 8;
sunLight.shadow.camera.top = 8;
sunLight.shadow.camera.bottom = -8;
sunLight.shadow.camera.near = 1;
sunLight.shadow.camera.far = 30;
sunLight.shadow.bias = -0.0005;
scene.add(sunLight);

const fillLight = new THREE.DirectionalLight(0xeef4ff, 0.45);
fillLight.position.set(10, 8, 10);
scene.add(fillLight);

// Interior warm practical lights (boosted in dusk mode)
const warmLights = [];
function addWarmLight(x, y, z, intensity = 1.2, dist = 5.5) {
  const pl = new THREE.PointLight(0xffcb8c, intensity, dist, 1.6);
  pl.position.set(x, y, z);
  pl.userData.base = intensity;
  scene.add(pl);
  warmLights.push(pl);
  return pl;
}

// ============================================================
// 4. Geometry Helpers
// ============================================================
const root = new THREE.Group();
// Center apartment around (0, 0, 0) for pleasant orbiting
root.position.set(-X6 / 2, 0, -Z4 / 2);
scene.add(root);

function box(w, h, d, mat, x, y, z, parent = root, cast = true, recv = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = cast;
  m.receiveShadow = recv;
  parent.add(m);
  return m;
}

function cyl(rt, rb, h, mat, x, y, z, seg = 20, parent = root) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

// Wall segment with optional openings [{start, end, bottom, top, type}]
// Axis 'x' means wall runs along X at fixed z; axis 'z' means wall runs along Z at fixed x.
function buildWall(axis, fixedCoord, from, to, thickness, openings = [], height = H) {
  const g = new THREE.Group();
  const sorted = [...openings].sort((a, b) => a.start - b.start);
  let cur = from;

  const addSeg = (a, b, y0, y1) => {
    const len = b - a;
    const h = y1 - y0;
    if (len < 0.005 || h < 0.005) return;
    const mid = (a + b) / 2;
    const ym = (y0 + y1) / 2;
    const geo = axis === 'x' ? new THREE.BoxGeometry(len, h, thickness) : new THREE.BoxGeometry(thickness, h, len);
    const mats = [matWall, matWall, matWallCut, matWall, matWall, matWall];
    const m = new THREE.Mesh(geo, mats);
    m.position.set(axis === 'x' ? mid : fixedCoord, ym, axis === 'x' ? fixedCoord : mid);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  };

  for (const op of sorted) {
    if (op.start > cur) addSeg(cur, op.start, 0, height);
    if (op.bottom > 0) addSeg(op.start, op.end, 0, op.bottom);
    if (op.top < height) addSeg(op.start, op.end, op.top, height);
    addOpeningTrim(g, axis, fixedCoord, op, thickness);
    cur = op.end;
  }
  if (cur < to) addSeg(cur, to, 0, height);
  root.add(g);
  return g;
}

function addOpeningTrim(parent, axis, fixed, op, t) {
  const len = op.end - op.start;
  const h = op.top - op.bottom;
  const mid = (op.start + op.end) / 2;
  const ym = (op.bottom + op.top) / 2;
  const frameT = 0.045;
  const frameD = t + 0.025;

  const place = (along, y, wAlong, wH, d, mat) => {
    const x = axis === 'x' ? along : fixed;
    const z = axis === 'x' ? fixed : along;
    const bw = axis === 'x' ? wAlong : d;
    const bd = axis === 'x' ? d : wAlong;
    return box(bw, wH, bd, mat, x, y, z, parent, true, true);
  };

  // Oak jambs & header
  place(op.start + frameT / 2, ym, frameT, h, frameD, matOak);
  place(op.end - frameT / 2, ym, frameT, h, frameD, matOak);
  place(mid, op.top - frameT / 2, len, frameT, frameD, matOak);
  if (op.bottom > 0.05) {
    place(mid, op.bottom + frameT / 2, len + 0.04, frameT, frameD + 0.04, matOak);
  }

  if (op.type === 'window' || op.type === 'shoji-window') {
    place(mid, ym, len - frameT * 2, h - frameT * 2, 0.015, matGlass);
    if (op.type === 'shoji-window') {
      // Half-open shoji screen inside window for authentic Japanese feel
      const panelW = (len - frameT * 2) * 0.52;
      const pMid = op.start + frameT + panelW / 2;
      const innerOffset = op.innerOffset || 0;
      const fx = axis === 'x' ? fixed : fixed + innerOffset;
      const fz = axis === 'x' ? fixed + innerOffset : fixed;
      addShojiPanel(parent, axis, axis === 'x' ? fz : fx, pMid, op.bottom + frameT, panelW, h - frameT * 2, 3, 4);
    } else {
      // slim wooden mullion
      place(mid, ym, 0.03, h - frameT * 2, 0.04, matOakDark);
    }
  } else if (op.type === 'shoji-door') {
    const panelW = (len - frameT * 2) * 0.54;
    addShojiPanel(parent, axis, fixed - 0.02, op.start + frameT + panelW / 2, 0.01, panelW, h - frameT, 3, 6);
    addShojiPanel(parent, axis, fixed + 0.02, op.end - frameT - panelW / 2 - 0.18, 0.01, panelW, h - frameT, 3, 6);
  } else if (op.type === 'oak-door') {
    // Minimalist flush solid-oak hinged acoustic door (slightly ajar for 3D readability)
    const leafW = len - frameT * 2;
    const pivot = new THREE.Group();
    if (axis === 'x') {
      pivot.position.set(op.start + frameT, 0, fixed);
      pivot.rotation.y = op.swing || 0.22;
      box(leafW, h - frameT, 0.042, matOak, leafW / 2, ym, 0, pivot, true, true);
      box(0.11, 0.022, 0.085, matDarkMetal, leafW - 0.12, 1.02, 0, pivot);
    } else {
      pivot.position.set(fixed, 0, op.start + frameT);
      pivot.rotation.y = op.swing || -0.22;
      box(0.042, h - frameT, leafW, matOak, 0, ym, leafW / 2, pivot, true, true);
      box(0.085, 0.022, 0.11, matDarkMetal, 0, 1.02, leafW - 0.12, pivot);
    }
    parent.add(pivot);
  } else if (op.type === 'entry-door') {
    place(mid, ym, len - frameT * 2, h - frameT, 0.055, matOakDark);
    place(op.start + 0.16, 1.0, 0.03, 0.14, 0.10, matDarkMetal);
  } else if (op.type === 'noren') {
    // Slim oak-frame glass sliding door (blocks cooking oil fumes) + indigo noren on living side
    const panelW = (len - frameT * 2) * 0.92;
    const pMid = op.start + frameT + panelW / 2;
    place(pMid, ym, panelW, h - frameT, 0.014, matGlass);
    place(op.start + frameT + 0.02, ym, 0.032, h - frameT, 0.034, matOak);
    place(op.start + frameT + panelW - 0.02, ym, 0.032, h - frameT, 0.034, matOak);
    place(pMid, op.top - frameT - 0.02, panelW, 0.035, 0.034, matOak);
    place(pMid, 0.03, panelW, 0.05, 0.034, matOak);
    // Indigo Japanese noren (3 split panels) hanging on west (living) side
    const norenH = 0.66;
    const topY = op.top - frameT;
    const off = -0.075;
    box(0.02, 0.02, len - 0.04, matOakDark, fixed + off, topY - 0.02, mid, parent);
    const nPanels = 3;
    const pw = (len - frameT * 2 - 0.04) / nPanels;
    for (let i = 0; i < nPanels; i++) {
      const pm = op.start + frameT + 0.02 + (i + 0.5) * pw;
      box(0.008, norenH, pw - 0.015, matIndigo, fixed + off, topY - norenH / 2 - 0.02, pm, parent);
    }
  }
}

function addShojiPanel(parent, axis, fixed, centerAlong, yBottom, width, height, cols, rows) {
  const g = new THREE.Group();
  const ym = yBottom + height / 2;
  const place = (along, y, wAlong, wH, d, mat) => {
    const x = axis === 'x' ? along : fixed;
    const z = axis === 'x' ? fixed : along;
    const bw = axis === 'x' ? wAlong : d;
    const bd = axis === 'x' ? d : wAlong;
    return box(bw, wH, bd, mat, x, y, z, g, false, true);
  };
  place(centerAlong, ym, width - 0.04, height - 0.04, 0.008, matShoji);
  // Outer stiles & rails
  const st = 0.035;
  place(centerAlong - width / 2 + st / 2, ym, st, height, 0.028, matHinoki);
  place(centerAlong + width / 2 - st / 2, ym, st, height, 0.028, matHinoki);
  place(centerAlong, yBottom + st / 2, width, st, 0.028, matHinoki);
  place(centerAlong, yBottom + height - st / 2, width, st, 0.028, matHinoki);
  // Kumiko lattice
  for (let c = 1; c < cols; c++) {
    place(centerAlong - width / 2 + (c * width) / cols, ym, 0.014, height - st * 2, 0.02, matHinoki);
  }
  for (let r = 1; r < rows; r++) {
    place(centerAlong, yBottom + (r * height) / rows, width - st * 2, 0.014, 0.02, matHinoki);
  }
  parent.add(g);
}

// ============================================================
// 5. Floors & Base Slab
// ============================================================
// Ground plinth under whole apartment
box(X6 + 1.2, 0.16, Z4 + 1.2, new THREE.MeshStandardMaterial({ color: 0xd8d0c3, roughness: 0.95 }), X6 / 2, -0.08, Z4 / 2, root, false, true);

// Main oak floors: Bedroom B, Bedroom A, Living Room
box(X3 - X1, 0.02, Z1 - Z0, matOakFloor, (X1 + X3) / 2, 0.01, (Z0 + Z1) / 2, root, false, true);
box(X5 - X3, 0.02, Z1 - Z0, matOakFloor, (X3 + X5) / 2, 0.01, (Z0 + Z1) / 2, root, false, true);
box(X4 - X1, 0.02, Z3 - Z1, matOakFloor, (X1 + X4) / 2, 0.01, (Z1 + Z3) / 2, root, false, true);
// Entrance hall upper half (oak) + flush stone dust-zone genkan (robot-vacuum friendly)
const genkanZ = Z4 - 1.08;
box(X4 - X2, 0.02, genkanZ - Z3, matOakFloor, (X2 + X4) / 2, 0.01, (Z3 + genkanZ) / 2, root, false, true);
box(X4 - X2, 0.02, Z4 - genkanZ, matGenkanStone, (X2 + X4) / 2, 0.008, (genkanZ + Z4) / 2, root, false, true);
// Flush oak transition strip between floor & genkan tile
box(X4 - X2, 0.022, 0.04, matOakDark, (X2 + X4) / 2, 0.011, genkanZ, root, false, true);

// Balcony hinoki wood deck (raised slightly as engawa)
box(X1 - X0, 0.06, Z1 - Z0, matHinoki, (X0 + X1) / 2, 0.03, (Z0 + Z1) / 2, root, false, true);
for (let z = Z0 + 0.15; z < Z1 - 0.1; z += 0.14) {
  box(X1 - X0 - 0.12, 0.004, 0.01, matOakDark, (X0 + X1) / 2, 0.062, z, root, false, true);
}

// Bathroom tile floor
box(X5 - X4, 0.02, Z2 - Z1, matBathTile, (X4 + X5) / 2, 0.01, (Z1 + Z2) / 2, root, false, true);

// Kitchen tile floor
box(X6 - X4, 0.02, Z4 - Z2, matKitchenTile, (X4 + X6) / 2, 0.01, (Z2 + Z4) / 2, root, false, true);

// ============================================================
// 6. Architectural Walls (exact plan layout)
// ============================================================
// North outer wall (Balcony, Bedroom B, Bedroom A)
buildWall('x', Z0, X0, X5, WALL_OUT, [
  { start: X0 + 0.14, end: X1 - 0.14, bottom: 0.90, top: 2.35, type: 'window' },
  { start: X1 + 0.90, end: X3 - 0.70, bottom: 0.85, top: 2.35, type: 'shoji-window', innerOffset: 0.08 },
  { start: X3 + 0.70, end: X5 - 0.65, bottom: 0.85, top: 2.35, type: 'shoji-window', innerOffset: 0.08 }
]);

// Balcony west outer wall (full panoramic window)
buildWall('z', X0, Z0, Z1, WALL_OUT, [
  { start: Z0 + 0.25, end: Z1 - 0.25, bottom: 0.90, top: 2.40, type: 'window' }
]);

// Balcony south short wall
buildWall('x', Z1, X0, X1, WALL_OUT, [
  { start: X0 + 0.15, end: X1 - 0.15, bottom: 0.90, top: 2.35, type: 'window' }
]);

// Balcony / Bedroom B wall (full-height shoji sliding doors!)
buildWall('z', X1, Z0, Z1, WALL_IN, [
  { start: Z0 + 0.65, end: Z1 - 0.65, bottom: 0.0, top: 2.30, type: 'shoji-door' }
]);

// Living room west outer wall (window above sofa)
buildWall('z', X1, Z1, Z3, WALL_OUT, [
  { start: Z1 + 0.35, end: Z1 + 1.85, bottom: 1.05, top: 2.35, type: 'shoji-window', innerOffset: 0.08 }
]);

// Living room south-west outer wall
buildWall('x', Z3, X1, X2, WALL_OUT, []);

// Entrance west outer wall
buildWall('z', X2, Z3, Z4, WALL_OUT, []);

// South outer wall (Entrance + Kitchen)
buildWall('x', Z4, X2, X6, WALL_OUT, [
  { start: X4 - 0.96, end: X4 - 0.08, bottom: 0.0, top: 2.18, type: 'entry-door' }
]);

// Bedroom A & Bath east outer wall
buildWall('z', X5, Z0, Z2, WALL_OUT, [
  { start: Z1 + 0.85, end: Z1 + 1.70, bottom: 1.15, top: 2.20, type: 'window' }
]);

// Kitchen north outer wall (east extension)
buildWall('x', Z2, X5, X6, WALL_OUT, [
  { start: X5 + 0.18, end: X6 - 0.18, bottom: 1.00, top: 2.25, type: 'window' }
]);

// Kitchen east outer wall
buildWall('z', X6, Z2, Z4, WALL_OUT, []);

// Interior partition: Bedroom B / Bedroom A
buildWall('z', X3, Z0, Z1, WALL_IN, []);

// Interior partition: Bedrooms south / Living & Bath north
buildWall('x', Z1, X1, X5, WALL_IN, [
  { start: X3 - 0.95, end: X3 - 0.12, bottom: 0.0, top: 2.15, type: 'oak-door' },
  { start: X3 + 0.12, end: X3 + 0.95, bottom: 0.0, top: 2.15, type: 'oak-door' }
]);

// Interior partition: Living & Entrance east / Bath & Kitchen west
buildWall('z', X4, Z1, Z4, WALL_IN, [
  { start: Z1 + 0.16, end: Z1 + 0.96, bottom: 0.0, top: 2.15, type: 'oak-door' },
  { start: Z2 + 0.18, end: Z2 + 1.10, bottom: 0.0, top: 2.15, type: 'noren' }
]);

// Interior partition: Bath south / Kitchen north
buildWall('x', Z2, X4, X5, WALL_IN, []);

// ============================================================
// 7. Ceiling & Oak Exposed Beams (toggleable)
// ============================================================
const ceilingGroup = new THREE.Group();
const addCeil = (xA, xB, zA, zB) => {
  box(xB - xA, 0.08, zB - zA, matCeil, (xA + xB) / 2, H + 0.04, (zA + zB) / 2, ceilingGroup, false, true);
};
addCeil(X0, X5, Z0, Z1);
addCeil(X1, X5, Z1, Z2);
addCeil(X1, X4, Z2, Z3);
addCeil(X2, X6, Z3, Z4);
addCeil(X4, X6, Z2, Z3);
// Living room decorative oak ceiling beams
for (let x = X1 + 0.7; x < X4 - 0.3; x += 0.95) {
  box(0.09, 0.12, Z3 - Z1 - 0.2, matOak, x, H - 0.06, (Z1 + Z3) / 2, ceilingGroup, true, true);
}
ceilingGroup.visible = false; // Start open for bird's-eye cutaway
root.add(ceilingGroup);

// ============================================================
// 8. Furniture Helpers & Japanese Solid-Wood Interiors
// ============================================================
function makePlant(x, y, z, scale = 1.0, parent = root) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  cyl(0.14 * scale, 0.11 * scale, 0.28 * scale, matCeramic, 0, 0.14 * scale, 0, 16, g);
  cyl(0.018 * scale, 0.025 * scale, 0.55 * scale, matOakDark, 0, 0.42 * scale, 0, 8, g);
  const pos = [
    [0, 0.78, 0, 0.22], [0.14, 0.65, 0.08, 0.16], [-0.14, 0.68, -0.06, 0.17],
    [0.08, 0.62, -0.14, 0.15], [-0.10, 0.72, 0.12, 0.16]
  ];
  pos.forEach(([px, py, pz, r], idx) => {
    const s = new THREE.Mesh(new THREE.DodecahedronGeometry(r * scale, 1), idx % 2 ? matLeaf : matLeafDark);
    s.position.set(px * scale, py * scale, pz * scale);
    s.castShadow = true;
    g.add(s);
  });
  parent.add(g);
}

function makeAkariPendant(x, y, z, r = 0.24) {
  const g = new THREE.Group();
  cyl(0.006, 0.006, H - y, matDarkMetal, x, (H + y) / 2, z, 8, g);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 16), matLampGlow);
  bulb.scale.set(1.15, 0.82, 1.15);
  bulb.position.set(x, y, z);
  g.add(bulb);
  // delicate bamboo ribs
  for (let i = -2; i <= 2; i++) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(r * 1.14 * Math.cos(i * 0.35), 0.003, 6, 28),
      matOakDark
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.set(x, y + i * r * 0.26, z);
    g.add(ring);
  }
  root.add(g);
  addWarmLight(x, y - 0.1, z, 1.3, 6.0);
}

function makeChair(x, z, rotY = 0) {
  const g = new THREE.Group();
  g.position.set(x, 0.02, z);
  g.rotation.y = rotY;
  // seat
  box(0.44, 0.035, 0.42, matOak, 0, 0.44, 0, g);
  box(0.40, 0.03, 0.38, matLinen, 0, 0.47, 0, g);
  // 4 tapered legs
  [[-0.18, -0.17], [0.18, -0.17], [-0.18, 0.17], [0.18, 0.17]].forEach(([lx, lz]) => {
    cyl(0.016, 0.012, 0.44, matOak, lx, 0.22, lz, 10, g);
  });
  // curved-style slatted backrest
  cyl(0.015, 0.015, 0.38, matOak, -0.18, 0.63, -0.18, 10, g);
  cyl(0.015, 0.015, 0.38, matOak, 0.18, 0.63, -0.18, 10, g);
  box(0.40, 0.07, 0.025, matOak, 0, 0.78, -0.18, g);
  box(0.36, 0.03, 0.018, matOak, 0, 0.62, -0.18, g);
  root.add(g);
}

// ---------- A. LIVING ROOM (15.7 m²) & GENKAN ----------
{
  const cx = X1 + 1.45, cz = Z1 + 1.48;
  // Woven rug
  box(2.05, 0.012, 2.35, matRug, cx + 0.12, 0.026, cz, root, false, true);

  // Low oak-frame linen sofa against west wall (facing east)
  const sx = X1 + 0.56, sz = cz;
  box(0.84, 0.12, 1.98, matOak, sx, 0.18, sz, root); // base frame
  [[-0.36, -0.92], [0.36, -0.92], [-0.36, 0.92], [0.36, 0.92]].forEach(([dx, dz]) => {
    cyl(0.025, 0.018, 0.14, matOakDark, sx + dx, 0.09, sz + dz);
  });
  // wooden slatted arms & back
  box(0.82, 0.42, 0.055, matOak, sx, 0.40, sz - 0.96, root);
  box(0.82, 0.42, 0.055, matOak, sx, 0.40, sz + 0.96, root);
  box(0.06, 0.54, 1.98, matOak, sx - 0.39, 0.48, sz, root);
  // seat cushions (3)
  for (let i = -1; i <= 1; i++) {
    box(0.72, 0.15, 0.60, matLinen, sx + 0.03, 0.31, sz + i * 0.62, root);
    box(0.18, 0.38, 0.56, matLinenWarm, sx - 0.24, 0.56, sz + i * 0.62, root);
  }
  // accent pillows
  const p1 = box(0.12, 0.32, 0.32, matLinenSage, sx - 0.10, 0.52, sz - 0.66, root);
  p1.rotation.z = -0.2;
  const p2 = box(0.12, 0.30, 0.30, matIndigo, sx - 0.10, 0.52, sz + 0.66, root);
  p2.rotation.z = -0.2;

  // Low solid-oak tea table (chabudai)
  const tx = X1 + 1.58, tz = cz;
  box(0.68, 0.04, 1.15, matOak, tx, 0.36, tz, root);
  [[-0.28, -0.48], [0.28, -0.48], [-0.28, 0.48], [0.28, 0.48]].forEach(([dx, dz]) => {
    box(0.045, 0.34, 0.045, matOakDark, tx + dx, 0.19, tz + dz, root);
  });
  // Tea tray + ceramic teapot & cups
  box(0.32, 0.015, 0.44, matOakDark, tx, 0.39, tz - 0.08, root);
  cyl(0.065, 0.075, 0.09, matCeramic, tx, 0.44, tz - 0.14, 16);
  cyl(0.032, 0.028, 0.055, matCeramic, tx + 0.06, 0.425, tz + 0.04, 12);
  cyl(0.032, 0.028, 0.055, matCeramic, tx - 0.06, 0.425, tz + 0.04, 12);

  // Low oak bookshelf / display credenza along south-west wall (Z3) — replaces perpendicular TV wall
  const credX = X1 + 1.15, credZ = Z3 - 0.28;
  box(1.75, 0.62, 0.36, matOak, credX, 0.42, credZ, root);
  box(1.77, 0.03, 0.38, matOakDark, credX, 0.74, credZ, root);
  [[-0.78, -0.12], [0.78, -0.12], [-0.78, 0.12], [0.78, 0.12]].forEach(([dx, dz]) => {
    cyl(0.02, 0.014, 0.12, matOakDark, credX + dx, 0.08, credZ + dz);
  });
  // Decor objects on credenza (books + ceramic bowl + framed art on wall)
  cyl(0.08, 0.06, 0.16, matCeramic, credX - 0.42, 0.84, credZ, 14);
  box(0.24, 0.16, 0.18, matLinenSage, credX + 0.10, 0.84, credZ, root);
  box(0.62, 0.82, 0.025, matOak, credX - 0.15, 1.48, Z3 - 0.10, root);
  box(0.54, 0.74, 0.03, matScroll, credX - 0.15, 1.48, Z3 - 0.105, root);

  // Japanese solid-oak easel swivel TV stand angled toward the sofa (SE living corner)
  const easel = new THREE.Group();
  easel.position.set(X2 - 0.25, 0.02, Z3 - 0.54);
  easel.rotation.y = -0.68; // angled directly toward the west-wall sofa!
  // tripod oak legs
  const leg1 = cyl(0.018, 0.014, 1.25, matOakDark, -0.34, 0.60, 0.06, 10, easel);
  leg1.rotation.z = -0.14;
  const leg2 = cyl(0.018, 0.014, 1.25, matOakDark, 0.34, 0.60, 0.06, 10, easel);
  leg2.rotation.z = 0.14;
  const leg3 = cyl(0.018, 0.014, 1.28, matOakDark, 0, 0.60, -0.24, 10, easel);
  leg3.rotation.x = 0.22;
  // minimalist framed TV on easel
  box(1.12, 0.64, 0.035, matDarkMetal, 0, 1.08, 0.04, easel);
  box(1.06, 0.58, 0.01, new THREE.MeshStandardMaterial({ color: 0x202428, roughness: 0.2 }), 0, 1.08, 0.062, easel);
  root.add(easel);

  // Compact Japanese dining nook (68cm deep) + tuck-under stools — leaves 1.3m+ clear hallway!
  const dx = X4 - 0.72, dz = Z1 + 1.56;
  box(0.68, 0.04, 1.06, matOak, dx, 0.74, dz, root);
  [[-0.28, -0.45], [0.28, -0.45], [-0.28, 0.45], [0.28, 0.45]].forEach(([ox, oz]) => {
    cyl(0.022, 0.016, 0.72, matOak, dx + ox, 0.38, dz + oz);
  });
  // Oak bench against east wall + 2 compact oak stools neatly tucked under west side
  box(0.32, 0.04, 0.96, matOak, X4 - 0.24, 0.44, dz, root);
  box(0.28, 0.42, 0.04, matOak, X4 - 0.24, 0.23, dz - 0.40, root);
  box(0.28, 0.42, 0.04, matOak, X4 - 0.24, 0.23, dz + 0.40, root);
  [-0.26, 0.26].forEach(oz => {
    box(0.34, 0.035, 0.34, matOak, dx - 0.28, 0.44, dz + oz, root);
    box(0.30, 0.025, 0.30, matLinen, dx - 0.28, 0.47, dz + oz, root);
    [[-0.12, -0.12], [0.12, -0.12], [-0.12, 0.12], [0.12, 0.12]].forEach(([sx0, sz0]) => {
      cyl(0.014, 0.011, 0.42, matOakDark, dx - 0.28 + sx0, 0.22, dz + oz + sz0);
    });
  });
  cyl(0.045, 0.06, 0.18, matCeramic, dx, 0.85, dz, 14);

  // Relocated embedded Japanese white fridge right beside kitchen sliding door (frees full 2.55m kitchen counter!)
  const frX = X4 - 0.36, frZ = Z2 - 0.18;
  box(0.58, 1.82, 0.62, matCeramic, frX, 0.93, frZ, root);
  box(0.60, 2.45, 0.04, matOak, frX, 1.245, frZ - 0.33, root); // oak side enclosure panel
  box(0.60, 0.60, 0.64, matOak, frX, 2.17, frZ, root); // overhead storage cabinet above fridge

  // Floor-to-ceiling floating oak shoe cabinet in Genkan (with middle key niche + robot vacuum dock)
  const gx = X2 + 0.26, gz = Z3 + 0.72;
  box(0.36, 0.78, 1.22, matOak, gx, 0.59, gz, root);          // lower shoe cabinet (above 20cm floating gap)
  box(0.38, 0.03, 1.24, matOakDark, gx, 0.99, gz, root);      // middle niche countertop
  box(0.36, 1.02, 1.22, matOak, gx, 1.96, gz, root);          // upper ceiling-height storage cabinet
  box(0.04, 0.48, 1.22, matOak, X2 + 0.10, 1.22, gz, root);   // niche back panel
  // Warm LED strips (under cabinet + inside key niche)
  box(0.28, 0.015, 1.14, matLampGlow, gx, 0.19, gz, root, false, false);
  box(0.28, 0.015, 1.14, matLampGlow, gx, 1.44, gz, root, false, false);
  // Robot vacuum parked in floating under-cabinet bay
  cyl(0.16, 0.16, 0.08, matCeramic, gx + 0.02, 0.06, gz - 0.35, 18);
  addWarmLight(gx + 0.25, 0.22, gz, 0.55, 2.2);
  // Slatted oak screen behind shoe cabinet separating living & genkan
  for (let i = 0; i < 5; i++) {
    box(0.035, 2.42, 0.05, matOak, X2 + 0.08 + i * 0.09, 1.23, Z3 + 0.06, root);
  }

  // Potted indoor plant in NW corner of living room
  makePlant(X1 + 0.36, 0.02, Z1 + 0.36, 1.25);
  // Wall-mounted AC unit high on north living wall
  box(0.86, 0.26, 0.20, matCeramic, X1 + 1.45, 2.40, Z1 + 0.16, root);
  // Akari rice-paper pendant above tea table
  makeAkariPendant(tx, 2.08, tz, 0.24);
  // Secondary pendant above dining table
  makeAkariPendant(dx, 2.04, dz, 0.17);
}

// ---------- B. MASTER BEDROOM A (10.8 m²) — FIXED BED/WARDROBE CLEARANCE ----------
{
  // Flush-edge solid-oak platform bed (1.94m long -> leaves 88cm clear walkway at foot of bed!)
  const bx = X5 - 1.09, bz = Z0 + 1.32;
  box(1.94, 0.18, 1.56, matOak, bx, 0.11, bz, root);
  box(0.06, 0.86, 1.60, matOak, X5 - 0.13, 0.45, bz, root);
  for (let i = -5; i <= 5; i++) {
    box(0.02, 0.42, 0.04, matOakDark, X5 - 0.17, 0.64, bz + i * 0.135, root);
  }
  box(1.88, 0.18, 1.48, matLinen, bx - 0.01, 0.29, bz, root);
  box(1.32, 0.20, 1.52, matLinenWarm, bx - 0.28, 0.31, bz, root);
  box(0.36, 0.14, 0.56, matLinen, X5 - 0.40, 0.44, bz - 0.35, root);
  box(0.36, 0.14, 0.56, matLinen, X5 - 0.40, 0.44, bz + 0.35, root);

  // Compact nightstands + Akari table lamp
  box(0.36, 0.36, 0.38, matOak, X5 - 0.30, 0.20, bz - 1.00, root);
  box(0.36, 0.36, 0.38, matOak, X5 - 0.30, 0.20, bz + 1.00, root);
  cyl(0.085, 0.10, 0.25, matLampGlow, X5 - 0.30, 0.50, bz + 1.00, 16);
  addWarmLight(X5 - 0.38, 0.72, bz + 1.00, 0.85, 4.2);

  // Relocated floor-to-ceiling oak wardrobe along SOUTH wall (east of entry door, clear of bed!)
  const wx = X5 - 0.90, wz = Z1 - 0.36;
  box(1.52, 2.48, 0.56, matOak, wx, 1.26, wz, root);
  box(0.02, 2.42, 0.02, matOakDark, wx, 1.26, wz - 0.29, root);
  box(0.02, 0.52, 0.025, matOakDark, wx - 0.08, 1.18, wz - 0.29, root);
  box(0.02, 0.52, 0.025, matOakDark, wx + 0.08, 1.18, wz - 0.29, root);

  // Slim oak writing/vanity desk along west wall (38cm deep, leaves 50cm+ clearance to bed foot)
  box(0.38, 0.04, 1.10, matOak, X3 + 0.27, 0.74, Z0 + 1.20, root);
  box(0.34, 0.72, 0.04, matOak, X3 + 0.27, 0.38, Z0 + 0.68, root);
  box(0.34, 0.72, 0.04, matOak, X3 + 0.27, 0.38, Z0 + 1.72, root);
  // Tuck-in oak stool
  box(0.32, 0.035, 0.32, matOak, X3 + 0.42, 0.44, Z0 + 1.20, root);
  box(0.28, 0.025, 0.28, matLinen, X3 + 0.42, 0.47, Z0 + 1.20, root);
  cyl(0.015, 0.012, 0.42, matOakDark, X3 + 0.32, 0.22, Z0 + 1.10);
  cyl(0.015, 0.012, 0.42, matOakDark, X3 + 0.52, 0.22, Z0 + 1.10);
  cyl(0.015, 0.012, 0.42, matOakDark, X3 + 0.32, 0.22, Z0 + 1.30);
  cyl(0.015, 0.012, 0.42, matOakDark, X3 + 0.52, 0.22, Z0 + 1.30);

  // Wall-mounted AC unit high on west wall
  box(0.20, 0.26, 0.80, matCeramic, X3 + 0.16, 2.40, Z0 + 2.55, root);
  makeAkariPendant((X3 + X5) / 2, 2.25, (Z0 + Z1) / 2, 0.20);
}

// ---------- C. BEDROOM B — DRAWER-PLATFORM WASHITSU (12.1 m²) ----------
{
  const platH = 0.34;
  // Raised oak-edged tatami platform with 3 large pull-out storage drawers on south front!
  const pX0 = X1 + 0.10, pX1 = X3 - 0.10;
  const pZ0 = Z0 + 0.10, pZ1 = Z0 + 2.55;
  const pw = pX1 - pX0, pd = pZ1 - pZ0;
  box(pw, platH, pd, matOak, (pX0 + pX1) / 2, platH / 2 + 0.02, (pZ0 + pZ1) / 2, root);
  // 3 front pull-out oak storage drawer faces + recessed pulls
  const dw = (pw - 0.12) / 3;
  for (let i = 0; i < 3; i++) {
    const dcx = pX0 + 0.06 + (i + 0.5) * dw;
    box(dw - 0.03, platH - 0.08, 0.022, matOak, dcx, platH / 2 + 0.03, pZ1 + 0.01, root);
    box(0.16, 0.025, 0.028, matOakDark, dcx, platH - 0.06, pZ1 + 0.015, root);
  }

  // 6 individual woven tatami mats on top of platform
  const cols = 2, rows = 3;
  const mw = (pw - 0.12) / cols, md = (pd - 0.12) / rows;
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      box(mw - 0.012, 0.035, md - 0.012, matTatami,
        pX0 + 0.06 + (c + 0.5) * mw, platH + 0.035, pZ0 + 0.06 + (r + 0.5) * md,
        root, false, true);
    }
  }
  box(pw - 0.1, 0.016, 0.02, matLampGlow, (pX0 + pX1) / 2, 0.035, pZ1 + 0.015, root, false, false);

  // Japanese Futon bedding on north half
  const fx = X3 - 1.15, fz = Z0 + 1.05;
  box(1.92, 0.12, 1.38, matLinen, fx, platH + 0.11, fz, root);
  box(1.32, 0.14, 1.42, matLinenSage, fx - 0.28, platH + 0.13, fz, root);
  box(0.34, 0.11, 0.52, matLinen, X3 - 0.42, platH + 0.22, fz - 0.32, root);
  box(0.34, 0.11, 0.52, matLinen, X3 - 0.42, platH + 0.22, fz + 0.32, root);

  // Low tatami tea table & zabuton cushions
  const ttx = X1 + 1.15, ttz = pZ1 - 0.56;
  box(0.75, 0.035, 0.55, matOakDark, ttx, platH + 0.32, ttz, root);
  [[-0.32, -0.22], [0.32, -0.22], [-0.32, 0.22], [0.32, 0.22]].forEach(([dx, dz]) => {
    box(0.035, 0.28, 0.035, matOakDark, ttx + dx, platH + 0.18, ttz + dz, root);
  });
  box(0.46, 0.06, 0.46, matLinenWarm, ttx - 0.62, platH + 0.08, ttz, root);
  box(0.46, 0.06, 0.46, matLinenWarm, ttx + 0.62, platH + 0.08, ttz, root);

  // Tokonoma alcove on east wall X3
  box(0.02, 1.05, 0.50, matScroll, X3 - 0.09, 1.55, pZ1 - 0.45, root);
  box(0.32, 0.06, 0.85, matOakDark, X3 - 0.26, platH + 0.08, pZ1 - 0.45, root);
  cyl(0.055, 0.075, 0.24, matCeramic, X3 - 0.26, platH + 0.23, pZ1 - 0.32, 14);
  const br = cyl(0.008, 0.012, 0.46, matOakDark, X3 - 0.26, platH + 0.46, pZ1 - 0.32, 8);
  br.rotation.x = 0.28;

  // Low oak storage cabinet along south-west wall of Bedroom B + AC unit
  box(1.45, 0.72, 0.38, matOak, X1 + 0.92, 0.38, Z1 - 0.28, root);
  makePlant(X1 + 0.34, 0.74, Z1 - 0.28, 0.65);
  box(0.80, 0.26, 0.20, matCeramic, X1 + 1.05, 2.40, Z1 - 0.16, root);

  makeAkariPendant((X1 + X3) / 2, 2.24, (Z0 + Z1) / 2, 0.22);
}

// ---------- D. BALCONY — ENGAWA + EMBEDDED LAUNDRY CABINET (4.4 m²) ----------
{
  const bx = (X0 + X1) / 2;
  // North-end floor-to-ceiling oak utility cabinet housing stacked washer + heat-pump dryer!
  const lz = Z0 + 0.44;
  box(0.86, 2.45, 0.64, matOak, bx, 1.28, lz, root);
  // Stacked white washer (lower) & dryer (upper) visible in front niche facing south
  box(0.62, 0.84, 0.58, matCeramic, bx, 0.48, lz + 0.04, root);
  box(0.62, 0.84, 0.58, matCeramic, bx, 1.34, lz + 0.04, root);
  const drum1 = cyl(0.22, 0.22, 0.03, matDarkMetal, bx, 0.50, lz + 0.33, 20);
  drum1.rotation.x = Math.PI / 2;
  const drum2 = cyl(0.22, 0.22, 0.03, matDarkMetal, bx, 1.36, lz + 0.33, 20);
  drum2.rotation.x = Math.PI / 2;

  // Central & south engawa relaxation area
  box(0.52, 0.08, 0.52, matLinenWarm, bx, 0.10, Z0 + 1.48, root);
  box(0.52, 0.08, 0.52, matLinenSage, bx, 0.10, Z0 + 2.75, root);
  cyl(0.22, 0.22, 0.28, matOak, bx, 0.20, Z0 + 2.12, 18);
  cyl(0.04, 0.05, 0.08, matCeramic, bx, 0.38, Z0 + 2.12, 12);
  makePlant(bx, 0.06, Z1 - 0.42, 1.05);

  // Stacked thermal honeycomb blind header along west window (fights afternoon west sun)
  box(0.07, 0.12, Z1 - Z0 - 0.6, matLinen, X0 + 0.14, 2.34, (Z0 + Z1) / 2, root);
}

// ---------- E. KITCHEN (4.9 m²) — FULL 2.55m UNINTERRUPTED COUNTER ----------
{
  // Full-length galley oak lower cabinets along south wall Z4 (fridge relocated outside!)
  const kw = X6 - X4 - 0.26;
  const kx = X4 + 0.13 + kw / 2;
  const kz = Z4 - 0.38;
  box(kw, 0.82, 0.58, matOak, kx, 0.43, kz, root);
  box(kw + 0.02, 0.04, 0.60, matQuartz, kx, 0.86, kz, root);
  box(kw, 0.72, 0.02, matSubwayTile, kx, 1.24, Z4 - 0.10, root, false, true);
  // Oak upper cabinets + open wooden shelves
  box(kw * 0.48, 0.65, 0.34, matOak, kx - kw * 0.24, 1.92, Z4 - 0.26, root);
  box(kw * 0.44, 0.03, 0.26, matOak, kx + kw * 0.24, 1.56, Z4 - 0.22, root);
  box(kw * 0.44, 0.03, 0.26, matOak, kx + kw * 0.24, 1.92, Z4 - 0.22, root);
  cyl(0.07, 0.05, 0.08, matCeramic, kx + kw * 0.18, 1.62, Z4 - 0.22, 12);
  cyl(0.06, 0.05, 0.11, matCeramic, kx + kw * 0.32, 1.63, Z4 - 0.22, 12);
  // Stainless sink & gooseneck faucet (west side)
  box(0.58, 0.02, 0.42, matChrome, X4 + 0.48, 0.885, kz, root);
  cyl(0.012, 0.014, 0.26, matChrome, X4 + 0.48, 1.01, kz + 0.20, 10);
  // Generous 1.15m prep counter in middle + wooden cutting board
  box(0.36, 0.025, 0.26, matOakDark, X4 + 1.28, 0.895, kz, root);
  // 2-burner stove (east side)
  box(0.66, 0.025, 0.42, matDarkMetal, X6 - 0.56, 0.89, kz, root);
  cyl(0.08, 0.08, 0.015, matChrome, X6 - 0.72, 0.91, kz, 16);
  cyl(0.09, 0.09, 0.015, matChrome, X6 - 0.40, 0.91, kz, 16);
  // Range hood
  box(0.76, 0.16, 0.46, matCeramic, X6 - 0.56, 1.64, Z4 - 0.34, root);
  box(0.28, 0.95, 0.26, matCeramic, X6 - 0.56, 2.20, Z4 - 0.24, root);
  addWarmLight((X4 + X6) / 2, 2.35, (Z2 + Z4) / 2, 0.95, 4.2);
}

// ---------- F. BATHROOM (4.0 m²) — 3-ZONE LINEAR WET/DRY SEPARATION ----------
{
  // Zone 1 (North-East, facing door): Floating oak vanity + ceramic vessel sink + round backlit mirror
  const vx = X5 - 0.30, vz = Z1 + 0.54;
  box(0.46, 0.48, 0.82, matOak, vx, 0.58, vz, root);
  box(0.48, 0.03, 0.84, matQuartz, vx, 0.84, vz, root);
  cyl(0.19, 0.15, 0.13, matCeramic, vx - 0.02, 0.92, vz, 20);
  const mir = cyl(0.32, 0.32, 0.02, new THREE.MeshStandardMaterial({ color: 0xdfe6ea, roughness: 0.08, metalness: 0.85 }), X5 - 0.09, 1.52, vz, 28);
  mir.rotation.z = Math.PI / 2;
  const glow = cyl(0.34, 0.34, 0.01, matLampGlow, X5 - 0.075, 1.52, vz, 28);
  glow.rotation.z = Math.PI / 2;

  // Zone 2 (Mid-West): Modern toilet against west wall X4 (90cm+ clear knee room!)
  const ttx = X4 + 0.38, ttz = Z1 + 1.32;
  box(0.18, 0.42, 0.38, matCeramic, X4 + 0.18, 0.56, ttz, root);
  cyl(0.19, 0.15, 0.40, matCeramic, ttx, 0.22, ttz, 18);

  // Zone 3 (South full-width 1.58m x 0.88m): Frameless glass walk-in shower + anti-slip limestone floor
  const shZ = Z2 - 0.88;
  // Slightly recessed anti-slip warm-grey limestone shower base (replaces mold-prone hinoki slats!)
  box(X5 - X4 - 0.16, 0.03, 0.82, matGenkanStone, (X4 + X5) / 2, 0.025, Z2 - 0.45, root, false, true);
  // Glass partition + top rail (leaves 62cm shower entry on west side)
  box(0.92, 2.05, 0.02, matGlass, X5 - 0.52, 1.05, shZ, root, false, false);
  box(X5 - X4 - 0.16, 0.025, 0.03, matDarkMetal, (X4 + X5) / 2, 2.07, shZ, root);
  // Rain shower column on east wall
  cyl(0.012, 0.012, 1.15, matChrome, X5 - 0.16, 1.55, Z2 - 0.45, 10);
  cyl(0.11, 0.11, 0.02, matChrome, X5 - 0.34, 2.10, Z2 - 0.45, 18);
  addWarmLight((X4 + X5) / 2, 2.35, (Z1 + Z2) / 2, 0.9, 3.8);
}

// ============================================================
// 9. Room Labels (shown in bird's-eye mode)
// ============================================================
const labelGroup = new THREE.Group();
const roomLabels = [
  ['阳台 · 缘侧\n4.4㎡', (X0 + X1) / 2, 0.5, (Z0 + Z1) / 2],
  ['卧室B · 和室\n12.1㎡', (X1 + X3) / 2, 0.9, (Z0 + Z1) / 2],
  ['卧室A · 主卧\n10.8㎡', (X3 + X5) / 2, 0.9, (Z0 + Z1) / 2],
  ['客厅 · 餐厅\n15.7㎡', (X1 + X4) / 2, 0.9, (Z1 + Z3) / 2],
  ['卫生间\n4.0㎡', (X4 + X5) / 2, 0.9, (Z1 + Z2) / 2],
  ['厨房\n4.9㎡', (X4 + X6) / 2, 0.9, (Z2 + Z4) / 2],
  ['玄关', (X2 + X4) / 2, 0.6, Z4 - 0.55]
];
roomLabels.forEach(([text, x, y, z]) => {
  const div = document.createElement('div');
  div.className = 'label';
  div.innerText = text;
  const obj = new CSS2DObject(div);
  obj.position.set(x, y, z);
  labelGroup.add(obj);
});
root.add(labelGroup);

// ============================================================
// 10. Camera Presets & UI
// ============================================================
const cx0 = -X6 / 2, cz0 = -Z4 / 2;
const P = (x, y, z) => new THREE.Vector3(x + cx0, y, z + cz0);

const VIEWS = [
  { id: 'overview', name: '全景鸟瞰', pos: P(3.0, 12.6, 14.8), target: P(4.1, 0.2, 4.1), ceil: false, labels: true },
  { id: 'living',   name: '客厅视角', pos: P(5.15, 1.50, 5.10), target: P(1.75, 0.88, 5.35), ceil: true, labels: false },
  { id: 'genkan',   name: '玄关/餐厅', pos: P(4.55, 1.50, 7.80), target: P(3.95, 1.00, 4.90), ceil: true, labels: false },
  { id: 'bedA',     name: '卧室A·主卧', pos: P(4.58, 1.48, 3.50), target: P(6.25, 0.85, 1.30), ceil: true, labels: false },
  { id: 'bedB',     name: '卧室B·和室', pos: P(3.98, 1.45, 3.50), target: P(1.80, 0.85, 1.50), ceil: true, labels: false },
  { id: 'balcony',  name: '阳台·缘侧', pos: P(0.60, 1.35, 3.55), target: P(0.55, 0.65, 1.00), ceil: true, labels: false },
  { id: 'kitchen',  name: '厨房',     pos: P(5.68, 1.62, 6.54), target: P(7.15, 0.95, 7.85), ceil: true, labels: false },
  { id: 'bath',     name: '卫生间',   pos: P(5.72, 1.72, 6.18), target: P(6.48, 0.95, 4.45), ceil: true, labels: false }
];

let animFrom = null, animTo = null, animT = 1;
const ceilBtn = document.getElementById('ceil');
const aoBtn = document.getElementById('ao');
const viewsEl = document.getElementById('views');

function setCeil(on) {
  ceilingGroup.visible = on;
  ceilBtn.textContent = '吊顶：' + (on ? '开' : '关');
}

function goView(v, instant = false) {
  document.querySelectorAll('#views button').forEach(b => b.classList.toggle('on', b.dataset.id === v.id));
  setCeil(v.ceil);
  labelGroup.visible = v.labels;
  if (instant) {
    camera.position.copy(v.pos);
    controls.target.copy(v.target);
    controls.update();
    animT = 1;
  } else {
    animFrom = { pos: camera.position.clone(), target: controls.target.clone() };
    animTo = { pos: v.pos.clone(), target: v.target.clone() };
    animT = 0;
  }
}

VIEWS.forEach(v => {
  const btn = document.createElement('button');
  btn.textContent = v.name;
  btn.dataset.id = v.id;
  btn.onclick = () => goView(v, false);
  viewsEl.appendChild(btn);
});

ceilBtn.onclick = () => setCeil(!ceilingGroup.visible);
let aoOn = true;
aoBtn.onclick = () => {
  aoOn = !aoOn;
  renderer.shadowMap.enabled = aoOn;
  aoBtn.textContent = '阴影：' + (aoOn ? '开' : '关');
};

function setLighting(mode) {
  const isDusk = mode === 'dusk';
  scene.background.setHex(isDusk ? 0x26211c : 0xeae4d9);
  sunLight.intensity = isDusk ? 0.35 : 1.65;
  sunLight.color.setHex(isDusk ? 0xff9b54 : 0xfff1dc);
  hemiLight.intensity = isDusk ? 0.32 : 0.95;
  fillLight.intensity = isDusk ? 0.15 : 0.45;
  matLampGlow.emissiveIntensity = isDusk ? 1.45 : 0.55;
  matShoji.emissiveIntensity = isDusk ? 0.25 : 0.08;
  warmLights.forEach(l => { l.intensity = l.userData.base * (isDusk ? 2.6 : 0.75); });
  document.getElementById('day').classList.toggle('on', !isDusk);
  document.getElementById('dusk').classList.toggle('on', isDusk);
}
document.getElementById('day').onclick = () => setLighting('day');
document.getElementById('dusk').onclick = () => setLighting('dusk');
const notesEl = document.getElementById('notes');
const toggleNotesBtn = document.getElementById('toggleNotes');
toggleNotesBtn.onclick = () => {
  const hidden = notesEl.classList.toggle('hidden');
  toggleNotesBtn.classList.toggle('on', !hidden);
};

// Support query params: ?view=overview&mode=day&shot=1
const params = new URLSearchParams(location.search);
if (params.get('shot') === '1') document.body.classList.add('shot');
const initView = VIEWS.find(v => v.id === params.get('view')) || VIEWS[0];
setLighting(params.get('mode') === 'dusk' ? 'dusk' : 'day');
goView(initView, true);

// Expose helper for programmatic inspection
window.__setView = (id, mode) => {
  if (mode) setLighting(mode);
  const v = VIEWS.find(x => x.id === id);
  if (v) goView(v, true);
};

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  labelRenderer.setSize(window.innerWidth, window.innerHeight);
});

function animate() {
  requestAnimationFrame(animate);
  if (animT < 1 && animFrom && animTo) {
    animT = Math.min(1, animT + 0.045);
    const e = 1 - Math.pow(1 - animT, 3);
    camera.position.lerpVectors(animFrom.pos, animTo.pos, e);
    controls.target.lerpVectors(animFrom.target, animTo.target, e);
  }
  controls.update();
  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);
}
animate();
