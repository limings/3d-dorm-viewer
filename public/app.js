import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const $ = id => document.getElementById(id);
const host = $('canvasHost');
const scene = new THREE.Scene();
scene.background = new THREE.Color('#10272e');
scene.add(new THREE.HemisphereLight(0xe6fff8, 0x3f626c, 2.25));
const day = new THREE.DirectionalLight(0xfff3e0, 2.05);
day.position.set(65, 90, -45);
scene.add(day);
const camera = new THREE.OrthographicCamera(-50, 50, 50, -50, .1, 1000);
const renderer = new THREE.WebGLRenderer({antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
host.append(renderer.domElement);
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true;
orbit.maxPolarAngle = Math.PI * .485;
orbit.minZoom = .45;
orbit.maxZoom = 22;

const surface = color => new THREE.MeshStandardMaterial({color, roughness:.87, side:THREE.DoubleSide});
const basic = (color, extra={}) => new THREE.MeshBasicMaterial({color, side:THREE.DoubleSide, ...extra});
const materials = {
  facade:surface('#bbcbc7'), cap:surface('#9bb2ae'), trim:surface('#577782'),
  glass:surface('#325c69'), wall:surface('#90aaa7'), doors:surface('#b4a084'), window:surface('#76a5ad'),
  below:surface('#355159'), belowRoof:surface('#47626a'),
  room:basic('#23645f'), roomSelected:basic('#3b9b86'),
  plan:basic('#f1ae50'), tray:basic('#baaaef'), reference:basic('#68e2dc'),
  dimPlan:basic('#956d39'), dimTray:basic('#746a96'),
  selected:basic('#fff1aa', {depthTest:false, depthWrite:false})
};

const root = new THREE.Group();
scene.add(root);
const frames = [];
const gltfLoader = new GLTFLoader();
const raycaster = new THREE.Raycaster();
const selectedMeshes = new THREE.Group();
scene.add(selectedMeshes);

const placement = floor => floor === 0 ? -5.4 : (floor - 1) * 3.6;
const floorName = floor => floor === 0 ? '地下一层' : floor === 10 ? '屋顶层' : floor + ' 层';
const floorChip = floor => floor === 0 ? 'B1' : floor === 10 ? '屋顶' : floor + 'F';
const world = (p, y=0) => new THREE.Vector3(p[0], y, -p[1]);
const titleOf = room => room.type + ' · ' + room.label;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let frame = null;
let room = null;
let motion = null;
let selectedRoute = null;
let roomTags = [];
let roomListButtons = new Map();
let width = 1, height = 1, half = 45;

async function load(url, format) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(url + ' HTTP ' + res.status);
  return res[format]();
}
function setStatus(message) {
  $('message').textContent = message;
  $('message').hidden = !message;
}
function geom(points) {
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
}
function resize() {
  width = Math.max(1, host.clientWidth);
  height = Math.max(1, host.clientHeight);
  renderer.setSize(width, height, false);
  updateProjection();
}
function updateProjection() {
  const aspect = width / height;
  Object.assign(camera, {left:-half*aspect, right:half*aspect, top:half, bottom:-half});
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(host);

function ribbon(points, path, y, width) {
  for (let i=1; i<path.length; i++) {
    const [x,v] = path[i-1], [u,w] = path[i];
    const length = Math.hypot(u-x, w-v);
    if (length < .001) continue;
    const dx = (w-v)*width/(2*length), dz = (u-x)*width/(2*length);
    points.push(x+dx,y,-v+dz, x-dx,y,-v-dz, u+dx,y,-w+dz,
                x-dx,y,-v-dz, u-dx,y,-w-dz, u+dx,y,-w+dz);
  }
}
function shapeGeometry(ring) {
  const shape = new THREE.Shape(ring.map(([x,y])=>new THREE.Vector2(x,y)));
  return new THREE.ShapeGeometry(shape).rotateX(-Math.PI/2);
}
function putRibbons(group, paths, y, thickness, material) {
  if (!paths.length) return null;
  const points = [];
  for (const path of paths) ribbon(points, path, y, thickness);
  const mesh = new THREE.Mesh(geom(points), material);
  mesh.renderOrder = material === materials.selected ? 4 : 1;
  group.add(mesh);
  return mesh;
}

function facadeGeometry(data, floor) {
  const buckets = {facade:[], cap:[], trim:[], glass:[]};
  const h = floor === 10 ? 1.55 : floor === 0 ? 5.4 : 3.6;
  const walls = buckets.facade, bands = buckets.trim;
  for (const ring of data.outline ?? data.slabs) {
    if (ring.length < 4) continue;
    buckets.cap.push(shapeGeometry(ring).translate(0,h,0));
    for (let i=1; i<ring.length; i++) {
      const [x,y] = ring[i-1], [u,v] = ring[i];
      const span = Math.hypot(u-x, v-y);
      if (span < .03) continue;
      const angle = Math.atan2(v-y, u-x);
      const wall = new THREE.PlaneGeometry(span, h-.16)
        .rotateY(angle).translate((x+u)/2, (h-.16)/2, -(y+v)/2);
      const stripe = new THREE.PlaneGeometry(span, .16)
        .rotateY(angle).translate((x+u)/2, h-.08, -(y+v)/2);
      walls.push(wall);
      bands.push(stripe);
    }
  }
  if (floor !== 0) {
    for (const [[x,y],[u,v]] of data.facadeWindows ?? []) {
      const face = new THREE.PlaneGeometry(Math.hypot(u-x,v-y), floor === 10 ? .55 : 1.25)
        .rotateY(Math.atan2(v-y,u-x)).translate((x+u)/2, floor === 10 ? .86 : 1.72, -(y+v)/2);
      buckets.glass.push(face);
    }
  }
  return Object.fromEntries(Object.entries(buckets).flatMap(([name, pieces]) => {
    if (!pieces.length) return [];
    const merged = mergeGeometries(pieces);
    for (const part of pieces) part.dispose();
    return [[name,merged]];
  }));
}

function group(parent) {
  const node = new THREE.Group();
  parent.add(node);
  return node;
}
function createFrame(meta, f, source) {
  const {data, raw, model} = source;
  const node = group(root);
  const shell = group(node);
  const cut = group(node);
  const item = {meta, f, shell, cut, data, rooms:[], routeMeshes:[], pickRooms:[], pickWires:[]};
  node.position.y = placement(f);
  if (!source.facade) source.facade = facadeGeometry(data, f);
  for (const [kind, geometry] of Object.entries(source.facade)) {
    const mesh = new THREE.Mesh(geometry, materials[kind]);
    mesh.userData.frame = item;
    mesh.userData.surface = kind;
    shell.add(mesh);
  }
  for (const mesh of model.children) {
    const kind = mesh.userData.category;
    const section = mesh.clone();
    if (kind === 'wall') {
      section.scale.y *= .53;
      section.material = materials.wall;
    } else if (kind === 'door' || kind === 'window') {
      section.scale.y *= .49;
      section.material = materials[kind === 'door' ? 'doors' : 'window'];
    }
    cut.add(section);
  }
  const byArea = new Map();
  const sorted = [...data.rooms].sort((a,b)=>a.area.localeCompare(b.area,'zh') || b.p[1]-a.p[1] || a.p[0]-b.p[0]);
  for (const entry of sorted) {
    const room = {...entry};
    const number = (byArea.get(room.area)??0) + 1;
    byArea.set(room.area, number);
    room.label = String(number).padStart(2, '0');
    if (entry.outline) {
      const plate = new THREE.Mesh(shapeGeometry(entry.outline), materials.room);
      plate.position.y = .022;
      plate.userData.room = room;
      room.plate = plate;
      cut.add(plate);
      item.pickRooms.push(plate);
    }
    item.rooms.push(room);
  }
  const paths = {plan:[], tray:[]};
  for (const route of data.routes) {
    paths.plan.push(route.p);
    const hit = new THREE.Line(new THREE.BufferGeometry().setFromPoints(route.p.map(p=>world(p,1.61))));
    hit.visible = false;
    hit.userData.route = route;
    cut.add(hit);
    item.pickWires.push(hit);
  }
  let cursor = 0;
  for (const [kind,count] of Object.entries(data.layers)) {
    if (kind === 'tray') {
      for (let i=cursor; i<cursor+count*4; i+=4) {
        paths.tray.push([[raw[i],raw[i+1]],[raw[i+2],raw[i+3]]]);
      }
    }
    cursor += count*4;
  }
  for (const kind of ['tray','plan']) {
    const mesh = putRibbons(cut, paths[kind], kind==='tray'?1.56:1.62, .21, materials[kind]);
    if (mesh) item.routeMeshes.push({kind, mesh});
  }
  shell.visible = f !== 0;
  cut.visible = false;
  return item;
}

function fitBox(box, direction, animate = true, padding = 1.15) {
  if (box.isEmpty()) return;
  const center = box.getCenter(new THREE.Vector3());
  const target = center.clone().addScaledVector(direction.clone().normalize(), 135);
  const probe = camera.clone();
  probe.position.copy(target);
  probe.lookAt(center);
  probe.updateMatrixWorld(true);
  let xSpan=0, ySpan=0;
  for (const x of [box.min.x,box.max.x]) for (const y of [box.min.y,box.max.y]) for (const z of [box.min.z,box.max.z]) {
    const v = new THREE.Vector3(x,y,z).applyMatrix4(probe.matrixWorldInverse);
    xSpan = Math.max(xSpan,Math.abs(v.x));
    ySpan = Math.max(ySpan,Math.abs(v.y));
  }
  const size = Math.max(2.6, xSpan*height/width, ySpan)*padding;
  if (!animate || reducedMotion.matches) {
    motion = null;
    orbit.target.copy(center);
    camera.position.copy(target);
    camera.zoom = 1;
    half = size;
    updateProjection();
    orbit.update();
    return;
  }
  motion = {
    start:performance.now(), pos:camera.position.clone(), target, focus:orbit.target.clone(),
    center, initial:half/camera.zoom, size
  };
}
function refit(animate = true) {
  if (!frames.length) return;
  root.updateMatrixWorld(true);
  if (!frame) {
    const box = new THREE.Box3();
    for (const entry of frames) if (entry.f > 0) box.union(new THREE.Box3().setFromObject(entry.shell));
    fitBox(box, new THREE.Vector3(.72,.85,1), animate);
  } else if (!room) {
    fitBox(new THREE.Box3().setFromObject(frame.cut), new THREE.Vector3(.26,1,.61), animate);
  } else {
    const box = new THREE.Box3();
    for (const p of room.outline ?? [room.p]) box.expandByPoint(world(p,placement(frame.f)));
    box.expandByScalar(.84);
    box.max.y += 1.7;
    fitBox(box, new THREE.Vector3(.22,1,.39), animate, 1.35);
  }
}

function updateGeometry() {
  for (const entry of frames) {
    entry.shell.visible = frame ? entry.f < frame.f && entry.f !== 0 : entry.f !== 0;
    entry.cut.visible = entry === frame;
    for (const mesh of entry.shell.children) {
      const part = mesh.userData.surface;
      mesh.material = frame ? (part==='cap'?materials.belowRoof:materials.below) : materials[part];
      if (part === 'cap') mesh.position.y = frame ? -.065 : 0;
    }
  }
  if (frame) {
    for (const entry of frame.rooms) if (entry.plate) entry.plate.material = entry === room ? materials.roomSelected : materials.room;
    for (const {kind,mesh} of frame.routeMeshes) {
      mesh.material = room ? materials['dim'+kind[0].toUpperCase()+kind.slice(1)] : materials[kind];
    }
  }
  updateHighlights();
}
function updateHighlights() {
  for (const mesh of [...selectedMeshes.children]) {
    selectedMeshes.remove(mesh);
    mesh.geometry.dispose();
  }
  if (!frame) return;
  const base = placement(frame.f);
  selectedMeshes.position.y = base;
  if (room) {
    putRibbons(selectedMeshes, room.wires?.flatMap(w=>w.parts) ?? [], 1.66, .10, materials.plan);
    putRibbons(selectedMeshes, room.reference?.routes.map(r=>r.p) ?? [], 1.72, .09, materials.reference);
  }
  if (selectedRoute) putRibbons(selectedMeshes, [selectedRoute.p], 1.78, .115, materials.selected);
}
function node(tag,text,cls) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (cls) el.className = cls;
  return el;
}
function showInspector(title, values, note) {
  const box = $('inspector');
  const close = node('button','×');
  close.setAttribute('aria-label','关闭详情');
  close.onclick = ()=>{box.hidden=true; selectedRoute=null; updateHighlights();};
  const dl = node('dl');
  for (const [key,value] of values) dl.append(node('dt',key),node('dd',value));
  box.replaceChildren(close,node('strong',title),dl);
  if (note) box.append(node('p',note));
  box.hidden = false;
}
function showRoom() {
  const values = [['位置',room.area+' · '+floorName(frame.f)],['图纸',frame.meta.sheet]];
  if (room.wires?.length) values.push(['总图线段',room.wires.length+' 条穿过房间范围']);
  if (room.reference) values.push(['房型走线',room.reference.title+' · '+new Set(room.reference.routes.map(r=>r.id)).size+' 个线段来源']);
  const note = room.reference ? '青色线按同房型 CAD 大样投影到房间，供查看设计走线。'
    : room.wires?.length ? '金色显示楼层总图中穿过房间轮廓的线段。'
    : room.outline ? '楼层总图在房间范围内没有可提取的走线。' : '该标注可定位，房间边界和室内走线待核。';
  showInspector(titleOf(room),values,note);
}
function showRoute(route) {
  selectedRoute = route;
  updateHighlights();
  const length = route.p.slice(1).reduce((total,p,i)=>total+Math.hypot(p[0]-route.p[i][0],p[1]-route.p[i][1]),0);
  showInspector(route.reference?'房型大样线段':'楼层布线线段', [
    ['来源',frame.meta.sheet + (route.reference ? ' · '+room.reference.title : ' · '+floorName(frame.f))],
    ['CAD 句柄',route.id],['图层',route.layer],['显示段长度',length.toFixed(2)+' m']
  ]);
}

function tagRoom(entry) {
  const btn = node('button',entry.type.includes('四人间')?entry.label:entry.type,'room-tag');
  btn.hidden = true;
  btn.title = entry.area + ' · ' + titleOf(entry);
  btn.setAttribute('aria-label',btn.title);
  btn.onclick = ()=>focusRoom(entry);
  $('tags').append(btn);
  return {entry, btn};
}
function rebuildTags() {
  $('tags').replaceChildren();
  roomTags = (frame?.rooms ?? []).map(tagRoom);
}
function renderRoomList() {
  const list = $('roomList');
  list.replaceChildren();
  roomListButtons = new Map();
  if (!frame) return;
  const q = $('roomSearch').value.trim().toLowerCase();
  const areas = new Map();
  const entries = frame.rooms.filter(r=>[r.label,r.type,r.area].some(v=>v.toLowerCase().includes(q)));
  entries.sort((a,b)=>a.area.localeCompare(b.area,'zh') || roomRank(a)-roomRank(b));
  $('roomCount').textContent = entries.length + ' 项标注';
  for (const entry of entries) {
    if (!areas.has(entry.area)) {
      const part = node('div',null,'room-section');
      part.append(node('h3',entry.area));
      list.append(part);
      areas.set(entry.area,part);
    }
    const btn = node('button',null,'room-row');
    btn.append(node('span',entry.label,'num'),node('span',entry.type));
    if (entry.wires?.length || entry.reference){
      const dot = node('span',null,'route-dot'+(entry.wires?.length?'':' reference'));
      dot.title = entry.wires?.length?'楼层总图有线段':'可查看房型大样';
      btn.append(dot);
    }
    btn.dataset.room = entry.key;
    btn.classList.toggle('active',entry===room);
    btn.onclick = ()=>focusRoom(entry);
    areas.get(entry.area).append(btn);
    roomListButtons.set(entry, btn);
  }
  if (!entries.length) list.append(node('p','没有匹配的房间标注。','empty'));
}
function roomRank(entry) {
  if (entry.type.includes('宿舍')) return 0;
  return entry.type === '阳台' ? 2 : 1;
}
function updateLabels() {
  $('floorCrumb').hidden = !frame;
  $('roomCrumb').hidden = !room;
  $('upFloor').textContent = frame ? floorName(frame.f) : '';
  $('roomName').textContent = room ? room.area+' · '+titleOf(room) : '';
  $('home').toggleAttribute('aria-current',!frame);
  $('roomPanel').hidden = !frame;
  $('roomHint').hidden = Boolean(frame);
  $('legend').hidden = !frame;
  $('legend').querySelector('.detail').hidden = !room?.reference;
  $('summary').textContent = room ? '房间布线'
    : frame ? (frame.meta.sheet+' · '+frame.meta.routes+' 个布线实体')
    : '地下一层 · 地上九层 · 屋顶';
  $('source').textContent = frame ? ('CAD 视口 '+frame.data.viewport+' · 高度示意') : 'CAD 轴网 2 / C · 竖向示意';
  for (const btn of $('floorList').children) {
    const active = btn.dataset.floor === (frame ? String(frame.f):'all');
    btn.classList.toggle('active',active);
    btn.setAttribute('aria-pressed',String(active));
  }
  for (const [entry,btn] of roomListButtons) btn.classList.toggle('active',entry===room);
}
function focusFloor(entry) {
  frame = entry;
  room = null;
  selectedRoute = null;
  $('inspector').hidden = true;
  $('roomSearch').value = '';
  renderRoomList();
  rebuildTags();
  updateGeometry();
  updateLabels();
  refit();
}
function focusRoom(entry) {
  room = entry;
  selectedRoute = null;
  updateGeometry();
  updateLabels();
  showRoom();
  roomListButtons.get(entry)?.scrollIntoView({block:'nearest',inline:'nearest'});
  refit();
}

function updateRoomTags() {
  if (!frame) return;
  const placed = [];
  const order = room ? roomTags.filter(t=>t.entry===room) : roomTags;
  if (room) for (const tag of roomTags) tag.btn.hidden = tag.entry!==room;
  for (const {entry,btn} of order) {
    if (!room && entry.type==='阳台') {btn.hidden=true;continue;}
    const p = world(entry.p,placement(frame.f)+.24).project(camera);
    const x = (p.x+1)*width/2, y = (1-p.y)*height/2;
    const w = btn.textContent.length*6+6, h = 9;
    btn.hidden = p.z<-1 || p.z>1 || x<w || x>width-w || y<32 || y>height-35 ||
      placed.some(([u,v,k])=>Math.abs(x-u)<w+k && Math.abs(y-v)<2*h);
    if (!btn.hidden) {
      placed.push([x,y,w]);
      btn.style.left = x+'px';
      btn.style.top = y+'px';
      btn.classList.toggle('selected',room===entry);
    }
  }
}
function draw(t) {
  if (motion) {
    const fraction = Math.min(1,(t-motion.start)/430);
    const step = 1-Math.pow(1-Math.max(0,fraction),3);
    camera.position.lerpVectors(motion.pos,motion.target,step);
    orbit.target.lerpVectors(motion.focus,motion.center,step);
    camera.zoom = 1;
    half = THREE.MathUtils.lerp(motion.initial,motion.size,step);
    updateProjection();
    if (fraction===1) motion = null;
  }
  orbit.update();
  renderer.render(scene,camera);
  updateRoomTags();
}
renderer.setAnimationLoop(draw);
orbit.addEventListener('start',()=>{motion=null;});
let down = null;
host.addEventListener('pointerdown',e=>{down=[e.clientX,e.clientY];});
host.addEventListener('pointerup',e=>{
  if (!down || Math.hypot(e.clientX-down[0],e.clientY-down[1])>5 || e.button!==0) return;
  const box = host.getBoundingClientRect();
  const mx = (e.clientX-box.left)/width*2-1;
  const my = 1-(e.clientY-box.top)/height*2;
  raycaster.setFromCamera({x:mx,y:my},camera);
  if (frame) {
    const tolerance = half*2/height/camera.zoom*5;
    raycaster.params.Line.threshold = tolerance;
    if (room?.reference) {
      const hitPoint = raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0),-(placement(frame.f)+1.72)), new THREE.Vector3());
      if (hitPoint) {
        const px = new THREE.Vector3(hitPoint.x,0,hitPoint.z);
        let nearest, distance = tolerance;
        for (const route of room.reference.routes) for (let i=1;i<route.p.length;i++) {
          const segment = new THREE.Line3(world(route.p[i-1]),world(route.p[i]));
          const d = segment.closestPointToPoint(px,true,new THREE.Vector3()).distanceTo(px);
          if (d<distance) {nearest=route;distance=d;}
        }
        if (nearest) {showRoute({...nearest,reference:true});return;}
      }
    }
    const wireHit = raycaster.intersectObjects(frame.pickWires,false)[0];
    if (wireHit) {showRoute(wireHit.object.userData.route);return;}
    const roomHit = raycaster.intersectObjects(frame.pickRooms,false)[0];
    if (roomHit) {focusRoom(roomHit.object.userData.room);return;}
  }
  const shells = frames.filter(item=>item.shell.visible).flatMap(item=>item.shell.children);
  const hit = raycaster.intersectObjects(shells,false)[0];
  if (hit) focusFloor(hit.object.userData.frame);
});

function changeZoom(factor) {
  motion = null;
  camera.zoom = THREE.MathUtils.clamp(camera.zoom*factor,orbit.minZoom,orbit.maxZoom);
  camera.updateProjectionMatrix();
}
$('zoomIn').onclick = ()=>changeZoom(1.28);
$('zoomOut').onclick = ()=>changeZoom(1/1.28);
$('fit').onclick = ()=>refit();
$('home').onclick = ()=>focusFloor(null);
$('upFloor').onclick = ()=>focusFloor(frame);
$('roomSearch').oninput = renderRoomList;

try {
  const manifest = await load('/data/index.json','json');
  const plans = manifest.views.filter(view=>!view.detail);
  const sources = await Promise.all(plans.map(async meta=>{
    const url = '/data/'+meta.key;
    const [data, raw, gltf] = await Promise.all([
      load(url+'.json','json'),load(url+'.bin','arrayBuffer'),gltfLoader.loadAsync(url+'.glb')
    ]);
    return {meta, data, raw:new Float32Array(raw), model:gltf.scene};
  }));
  for (const source of sources) for (const f of source.meta.floors) frames.push(createFrame(source.meta,f,source));
  const all = node('button','整栋');
  all.dataset.floor = 'all';
  all.onclick = ()=>focusFloor(null);
  $('floorList').append(all);
  for (const entry of frames) {
    const button = node('button',floorChip(entry.f));
    button.dataset.floor = entry.f;
    button.title = floorName(entry.f);
    button.onclick = ()=>focusFloor(entry);
    $('floorList').append(button);
  }
  resize();
  updateGeometry();
  updateLabels();
  refit(false);
  setStatus('');
} catch (error) {
  setStatus('模型加载失败，请刷新后重试。');
  console.error(error);
}

