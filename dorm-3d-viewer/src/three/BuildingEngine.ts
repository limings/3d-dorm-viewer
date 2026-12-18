import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type {
  CameraProjection,
  FloorData,
  FloorLevel,
  Manifest,
  ResolvedDevice,
  ResolvedEntrance,
  ResolvedRoom,
  SelectedEntity,
  SystemId,
  ViewMode,
} from '../types/building';
import { ENTRANCE_CATEGORY_META, SYSTEM_IDS } from '../stores/viewerStore';

export function cadToThree(x: number, y: number, z = 0): THREE.Vector3 {
  return new THREE.Vector3(x, z, -y);
}

interface FloorAssembly {
  level: FloorLevel;
  group: THREE.Group;
  baseY: number;
  currentY: number;
  targetY: number;
  meshesByCategory: Map<string, THREE.Mesh[]>;
  roomMeshes: THREE.Mesh[];
  deviceInstanced: THREE.InstancedMesh[];
  cctvFovGroup: THREE.Group;
  entranceBeacons: THREE.Group;
}

interface CameraTween {
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  startTarget: THREE.Vector3;
  endTarget: THREE.Vector3;
  startTime: number;
  duration: number;
}

interface LabelEntry {
  obj: CSS2DObject;
  el: HTMLElement;
  floor: number;
  category: 'room' | 'entrance' | 'core' | 'device';
  priority: number;
  worldPos: THREE.Vector3;
}

export interface EngineCallbacks {
  onProgress: (pct: number, msg: string) => void;
  onReady: () => void;
  onSelect: (entity: SelectedEntity | null) => void;
  onFloorClick: (floor: number) => void;
}

export class BuildingEngine {
  private container: HTMLElement;
  private scene: THREE.Scene;
  private renderer: THREE.WebGLRenderer;
  private labelRenderer: CSS2DRenderer;
  private perspCamera: THREE.PerspectiveCamera;
  private orthoCamera: THREE.OrthographicCamera;
  private activeCamera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  private controls: OrbitControls;
  private loader = new GLTFLoader();
  private raycaster = new THREE.Raycaster();
  private pointerDownPos = new THREE.Vector2();

  private buildingRoot = new THREE.Group();
  private exteriorGroup = new THREE.Group();
  private risersGroup = new THREE.Group();
  private highlightGroup = new THREE.Group();
  private labelGroup = new THREE.Group();

  private floorAssemblies = new Map<number, FloorAssembly>();
  private exteriorMeshesByFloor = new Map<number, THREE.Mesh[]>();
  private siteMeshes: THREE.Mesh[] = [];
  private devicePrototypes = new Map<string, { geometry: THREE.BufferGeometry; material: THREE.Material }>();
  private origMaterials = new WeakMap<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private labels: LabelEntry[] = [];

  private manifest: Manifest | null = null;
  private floorTemplates: Record<string, FloorData> = {};
  private roomsByUid = new Map<string, ResolvedRoom>();
  private entrancesByUid = new Map<string, ResolvedEntrance>();
  private devicesByUid = new Map<string, ResolvedDevice>();

  private viewMode: ViewMode = 'exterior';
  private activeFloor: number | null = null;
  private labelFlags = { rooms: true, entrances: true, devices: false, verticalCores: true, cctvFov: false };
  private visibleSystems: Record<string, boolean> = {};
  private visibleArch: Record<string, boolean> = {};

  private tween: CameraTween | null = null;
  private rafId = 0;
  private resizeObs: ResizeObserver;
  private callbacks: EngineCallbacks;
  private disposed = false;
  private centerOffset = new THREE.Vector3(42, 14, -44);

  // Shared special materials for X-ray, dimmed below floors, and highlights
  private xrayExteriorMat = new THREE.MeshPhysicalMaterial({
    color: '#6ec4d8',
    transparent: true,
    opacity: 0.13,
    roughness: 0.25,
    metalness: 0.1,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  private xrayWallMat = new THREE.MeshStandardMaterial({
    color: '#93b8c4',
    transparent: true,
    opacity: 0.22,
    roughness: 0.8,
    depthWrite: false,
  });
  private dimmedMat = new THREE.MeshStandardMaterial({
    color: '#253844',
    roughness: 0.92,
    metalness: 0.05,
    transparent: true,
    opacity: 0.55,
  });
  private roomIdleMat = new THREE.MeshBasicMaterial({
    color: '#1b5e63',
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  private roomSelectedMat = new THREE.MeshBasicMaterial({
    color: '#2dd4bf',
    transparent: true,
    opacity: 0.48,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  private fovConeMat = new THREE.MeshBasicMaterial({
    color: '#38bdf8',
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0b1620');
    this.scene.fog = new THREE.FogExp2('#0b1620', 0.0018);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.labelRenderer = new CSS2DRenderer();
    this.labelRenderer.setSize(w, h);
    this.labelRenderer.domElement.style.position = 'absolute';
    this.labelRenderer.domElement.style.inset = '0';
    this.labelRenderer.domElement.style.pointerEvents = 'none';
    this.labelRenderer.domElement.style.overflow = 'hidden';
    container.appendChild(this.labelRenderer.domElement);

    this.perspCamera = new THREE.PerspectiveCamera(42, w / h, 0.2, 1200);
    const aspect = w / h;
    const frustum = 62;
    this.orthoCamera = new THREE.OrthographicCamera(
      -frustum * aspect,
      frustum * aspect,
      frustum,
      -frustum,
      -300,
      1200
    );
    this.activeCamera = this.perspCamera;

    this.controls = new OrbitControls(this.activeCamera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.minDistance = 4;
    this.controls.maxDistance = 320;

    // Architectural studio lighting
    const hemi = new THREE.HemisphereLight('#e0f4ff', '#1e3240', 1.25);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight('#fff6e5', 1.75);
    sun.position.set(110, 145, 75);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 360;
    const d = 110;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    const fill = new THREE.DirectionalLight('#7dd3fc', 0.55);
    fill.position.set(-90, 65, -110);
    this.scene.add(fill);

    // Subtle ground grid
    const grid = new THREE.GridHelper(260, 52, '#224154', '#132735');
    grid.position.set(42, -0.52, -44);
    this.scene.add(grid);

    this.scene.add(this.buildingRoot);
    this.buildingRoot.add(this.exteriorGroup);
    this.buildingRoot.add(this.risersGroup);
    this.buildingRoot.add(this.highlightGroup);
    this.buildingRoot.add(this.labelGroup);

    this.resetCamera(false);

    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.addEventListener('pointerup', this.handlePointerUp);

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(container);

    this.animate();
  }

  private resize() {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const aspect = w / h;
    this.perspCamera.aspect = aspect;
    this.perspCamera.updateProjectionMatrix();
    const frustum = 62;
    this.orthoCamera.left = -frustum * aspect;
    this.orthoCamera.right = frustum * aspect;
    this.orthoCamera.top = frustum;
    this.orthoCamera.bottom = -frustum;
    this.orthoCamera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.labelRenderer.setSize(w, h);
  }

  private normalizeCategory(obj: THREE.Object3D): string {
    const cat = obj.userData?.category;
    if (typeof cat === 'string' && cat.length > 0) return cat;
    return obj.name.replace(/\.\d+$/, '');
  }

  async loadBuilding(
    manifest: Manifest,
    floorTemplates: Record<string, FloorData>,
    allRooms: ResolvedRoom[],
    allEntrances: ResolvedEntrance[],
    allDevices: ResolvedDevice[]
  ) {
    this.manifest = manifest;
    this.floorTemplates = floorTemplates;
    this.roomsByUid.clear();
    allRooms.forEach((r) => this.roomsByUid.set(r.uid, r));
    this.entrancesByUid.clear();
    allEntrances.forEach((e) => this.entrancesByUid.set(e.uid, e));
    this.devicesByUid.clear();
    allDevices.forEach((d) => this.devicesByUid.set(d.uid, d));

    this.callbacks.onProgress(42, '正在加载 3D 设备原型库、建筑外立面与弱电竖井…');

    const [devGltf, extGltf, riserGltf] = await Promise.all([
      this.loader.loadAsync('/models/device_library.glb'),
      this.loader.loadAsync('/models/site_exterior.glb'),
      this.loader.loadAsync('/models/risers.glb'),
    ]);

    // Extract device prototypes
    devGltf.scene.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        const kind = child.userData?.device_kind || child.name.replace(/^Device_/, '').replace(/\.\d+$/, '');
        this.devicePrototypes.set(kind, { geometry: child.geometry, material: child.material as THREE.Material });
      }
    });

    // Place site & exterior meshes grouped by floor
    extGltf.scene.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        this.origMaterials.set(child, child.material);
        child.castShadow = child.name !== 'SiteGround';
        child.receiveShadow = true;
        const fl = child.userData?.floor;
        if (typeof fl === 'number') {
          child.userData.pickKind = 'exterior_floor';
          child.userData.floor = fl;
          const arr = this.exteriorMeshesByFloor.get(fl) ?? [];
          arr.push(child);
          this.exteriorMeshesByFloor.set(fl, arr);
        } else {
          this.siteMeshes.push(child);
        }
      }
    });
    this.exteriorGroup.add(extGltf.scene);

    // Place multi-floor vertical risers
    riserGltf.scene.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.userData.pickKind = 'riser';
        child.userData.riserId = child.name.replace(/\.\d+$/, '');
      }
    });
    this.risersGroup.add(riserGltf.scene);

    // Load all 7 floor template GLBs in parallel
    const tplKeys = Array.from(new Set(manifest.levels.map((l) => l.template)));
    const tplScenes: Record<string, THREE.Group> = {};
    let loadedCount = 0;
    await Promise.all(
      tplKeys.map(async (k) => {
        const g = await this.loader.loadAsync(`/models/floor_${k}.glb`);
        tplScenes[k] = g.scene;
        loadedCount += 1;
        this.callbacks.onProgress(
          48 + Math.round((loadedCount / tplKeys.length) * 44),
          `正在构建 Blender 三维楼层网格 (${loadedCount}/${tplKeys.length})…`
        );
      })
    );

    this.callbacks.onProgress(94, '正在装配 11 层完整楼宇、房间号标牌与全专业设备…');

    // Assemble all 11 floors
    for (const lv of manifest.levels) {
      const floorGroup = new THREE.Group();
      floorGroup.name = `Floor_${lv.code}`;
      floorGroup.position.y = lv.z;

      const cloned = tplScenes[lv.template].clone(true);
      const meshesByCategory = new Map<string, THREE.Mesh[]>();

      cloned.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          const cat = this.normalizeCategory(child);
          this.origMaterials.set(child, child.material);
          child.userData.category = cat;
          child.userData.floor = lv.floor;
          child.castShadow = cat === 'Wall' || cat === 'Column';
          child.receiveShadow = cat === 'Slab' || cat === 'Wall';
          const list = meshesByCategory.get(cat) ?? [];
          list.push(child);
          meshesByCategory.set(cat, list);
        }
      });
      floorGroup.add(cloned);

      // Build clickable room polygon overlays for this floor
      const floorRooms = allRooms.filter((r) => r.floor === lv.floor);
      const roomMeshes: THREE.Mesh[] = [];
      for (const rm of floorRooms) {
        if (rm.outline && rm.outline.length >= 3) {
          const shape = new THREE.Shape(rm.outline.map(([x, y]) => new THREE.Vector2(x, y)));
          const geo = new THREE.ShapeGeometry(shape);
          geo.rotateX(-Math.PI / 2);
          const m = new THREE.Mesh(geo, this.roomIdleMat.clone());
          m.position.y = 0.03;
          m.userData = { pickKind: 'room', uid: rm.uid, floor: lv.floor };
          floorGroup.add(m);
          roomMeshes.push(m);
        }
        // Room 3D label
        const isCore = /楼梯|电梯|弱电|机房|强电|门厅/.test(rm.type);
        this.addLabel(
          floorGroup,
          cadToThree(rm.center[0], rm.center[1], 1.45),
          lv.floor,
          isCore ? 'core' : 'room',
          isCore ? 80 : rm.type.includes('宿舍') ? 40 : 55,
          `<span class="lbl-code">${rm.code}</span><span class="lbl-name">${rm.type}</span>`,
          isCore ? 'cad-label cad-label--core' : 'cad-label cad-label--room',
          () => this.selectRoomByUid(rm.uid)
        );
      }

      // Build entrance 3D beacons & badges
      const entranceBeacons = new THREE.Group();
      const floorEntrances = allEntrances.filter((e) => e.floor === lv.floor);
      for (const ent of floorEntrances) {
        const meta = ENTRANCE_CATEGORY_META[ent.category];
        const beaconGeo = new THREE.CylinderGeometry(0.18, 0.34, 2.6, 12);
        const beaconMat = new THREE.MeshBasicMaterial({
          color: meta.color,
          transparent: true,
          opacity: 0.42,
        });
        const beacon = new THREE.Mesh(beaconGeo, beaconMat);
        beacon.position.copy(cadToThree(ent.p[0], ent.p[1], 1.3));
        beacon.userData = { pickKind: 'entrance', uid: ent.uid, floor: lv.floor };
        entranceBeacons.add(beacon);

        this.addLabel(
          floorGroup,
          cadToThree(ent.p[0], ent.p[1], 2.9),
          lv.floor,
          'entrance',
          100,
          `<span class="lbl-dot" style="background:${meta.color}"></span><span>${meta.short} · ${ent.label}</span>`,
          'cad-label cad-label--entrance',
          () => this.selectEntranceByUid(ent.uid)
        );
      }
      floorGroup.add(entranceBeacons);

      // Build InstancedMesh 3D devices & CCTV FOV cones
      const floorDevices = allDevices.filter((d) => d.floor === lv.floor);
      const byKind = new Map<string, ResolvedDevice[]>();
      for (const dev of floorDevices) {
        const key = this.devicePrototypes.has(dev.kind) ? dev.kind : 'outlet';
        const list = byKind.get(key) ?? [];
        list.push(dev);
        byKind.set(key, list);
      }

      const deviceInstanced: THREE.InstancedMesh[] = [];
      const cctvFovGroup = new THREE.Group();
      const dummy = new THREE.Object3D();

      for (const [kind, devs] of byKind.entries()) {
        const proto = this.devicePrototypes.get(kind);
        if (!proto) continue;
        const inst = new THREE.InstancedMesh(proto.geometry, proto.material, devs.length);
        const sysIds = new Set<SystemId>();
        devs.forEach((dev, idx) => {
          sysIds.add(dev.system);
          const localZ = dev.worldZ - lv.z;
          dummy.position.copy(cadToThree(dev.p[0], dev.p[1], localZ));
          dummy.rotation.set(0, THREE.MathUtils.degToRad(dev.rot), 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          inst.setMatrixAt(idx, dummy.matrix);

          // Optional CCTV FOV cone
          if (dev.system === 'cctv') {
            const isDome = dev.kind === 'dome_cam';
            const coneGeo = new THREE.ConeGeometry(isDome ? 3.8 : 2.6, isDome ? 3.0 : 8.5, 16, 1, true);
            const cone = new THREE.Mesh(coneGeo, this.fovConeMat);
            if (isDome) {
              cone.position.copy(cadToThree(dev.p[0], dev.p[1], localZ - 1.5));
            } else {
              coneGeo.translate(0, -4.25, 0);
              coneGeo.rotateZ(Math.PI / 2);
              cone.position.copy(cadToThree(dev.p[0], dev.p[1], localZ - 0.15));
              cone.rotation.y = THREE.MathUtils.degToRad(dev.rot);
              cone.rotation.z = -0.22;
            }
            cctvFovGroup.add(cone);
          }

          // Device label for key devices (racks, APs, cameras, turnstiles)
          if (['ap', 'ap_outdoor', 'server_rack', 'rack', 'turnstile', 'face_cam', 'bullet_cam'].includes(dev.kind)) {
            this.addLabel(
              floorGroup,
              cadToThree(dev.p[0], dev.p[1], localZ + 0.55),
              lv.floor,
              'device',
              30,
              `<span>${dev.type}</span>`,
              'cad-label cad-label--device',
              () => this.selectDeviceByUid(dev.uid)
            );
          }
        });
        inst.instanceMatrix.needsUpdate = true;
        inst.userData = {
          pickKind: 'device_inst',
          devices: devs,
          systems: Array.from(sysIds),
          floor: lv.floor,
        };
        floorGroup.add(inst);
        deviceInstanced.push(inst);
      }
      cctvFovGroup.visible = false;
      floorGroup.add(cctvFovGroup);

      this.buildingRoot.add(floorGroup);
      this.floorAssemblies.set(lv.floor, {
        level: lv,
        group: floorGroup,
        baseY: lv.z,
        currentY: lv.z,
        targetY: lv.z,
        meshesByCategory,
        roomMeshes,
        deviceInstanced,
        cctvFovGroup,
        entranceBeacons,
      });
    }

    // Compute accurate building center from exterior
    const box = new THREE.Box3().setFromObject(this.exteriorGroup);
    if (!box.isEmpty()) {
      box.getCenter(this.centerOffset);
    }

    this.applySceneState();
    this.resetCamera(false);
    this.callbacks.onProgress(100, '三维模型装配完成');
    this.callbacks.onReady();
  }

  private addLabel(
    parent: THREE.Object3D,
    localPos: THREE.Vector3,
    floor: number,
    category: LabelEntry['category'],
    priority: number,
    html: string,
    className: string,
    onClick: () => void
  ) {
    const el = document.createElement('button');
    el.className = className;
    el.innerHTML = html;
    el.style.pointerEvents = 'auto';
    el.addEventListener('click', (ev) => {
      ev.stopPropagation();
      onClick();
    });
    const obj = new CSS2DObject(el);
    obj.position.copy(localPos);
    parent.add(obj);
    this.labels.push({
      obj,
      el,
      floor,
      category,
      priority,
      worldPos: new THREE.Vector3(),
    });
  }

  setState(
    viewMode: ViewMode,
    activeFloor: number | null,
    visibleSystems: Record<string, boolean>,
    visibleArch: Record<string, boolean>,
    labelFlags: { rooms: boolean; entrances: boolean; devices: boolean; verticalCores: boolean; cctvFov: boolean }
  ) {
    const prevMode = this.viewMode;
    const prevFloor = this.activeFloor;
    this.viewMode = viewMode;
    this.activeFloor = activeFloor;
    this.visibleSystems = { ...visibleSystems };
    this.visibleArch = { ...visibleArch };
    this.labelFlags = { ...labelFlags };
    this.applySceneState();

    // Smart camera transitions when mode or active floor changes
    if (viewMode === 'slice' && activeFloor !== null && (prevMode !== 'slice' || prevFloor !== activeFloor)) {
      const asm = this.floorAssemblies.get(activeFloor);
      if (asm) {
        const target = new THREE.Vector3(this.centerOffset.x, asm.baseY + 1.5, this.centerOffset.z);
        this.flyTo(target, new THREE.Vector3(38, 62, 58));
      }
    } else if (viewMode === 'exploded' && prevMode !== 'exploded') {
      const target = new THREE.Vector3(this.centerOffset.x, 42, this.centerOffset.z);
      this.flyTo(target, new THREE.Vector3(98, 72, 118));
    } else if ((viewMode === 'exterior' || viewMode === 'xray') && (prevMode === 'slice' || prevMode === 'exploded')) {
      this.resetCamera(true);
    }
  }

  setProjection(proj: CameraProjection) {
    const pos = this.activeCamera.position.clone();
    const target = this.controls.target.clone();
    if (proj === 'ortho' && this.activeCamera !== this.orthoCamera) {
      this.orthoCamera.position.copy(pos);
      const dist = pos.distanceTo(target);
      this.orthoCamera.zoom = THREE.MathUtils.clamp(95 / Math.max(10, dist), 0.35, 8);
      this.orthoCamera.updateProjectionMatrix();
      this.activeCamera = this.orthoCamera;
    } else if (proj === 'perspective' && this.activeCamera !== this.perspCamera) {
      this.perspCamera.position.copy(pos);
      this.activeCamera = this.perspCamera;
    }
    this.controls.object = this.activeCamera;
    this.controls.target.copy(target);
    this.controls.update();
  }

  private applySceneState() {
    const mode = this.viewMode;
    const af = this.activeFloor;

    // 1. Exterior visibility & X-ray material
    const showExterior = this.visibleArch.exterior !== false && (mode === 'exterior' || mode === 'xray');
    this.exteriorGroup.visible = true;
    for (const sMesh of this.siteMeshes) {
      sMesh.visible = mode !== 'exploded';
    }
    for (const [, meshes] of this.exteriorMeshesByFloor.entries()) {
      for (const m of meshes) {
        m.visible = showExterior;
        if (mode === 'xray') {
          m.material = this.xrayExteriorMat;
        } else {
          const orig = this.origMaterials.get(m);
          if (orig) m.material = orig;
        }
      }
    }

    // 2. Vertical risers
    this.risersGroup.visible = this.visibleSystems.risers !== false && mode !== 'exterior';

    // 3. Per-floor assemblies
    const archKeyMap: Record<string, keyof typeof this.visibleArch> = {
      Wall: 'wall',
      Column: 'column',
      Slab: 'slab',
      Door: 'door',
      FireDoor: 'fire_door',
      Window: 'window',
      Stair: 'stair',
      Elevator: 'elevator',
      Rail: 'rail',
      Interior: 'interior',
    };

    for (const [fnum, asm] of this.floorAssemblies.entries()) {
      // Target Y (exploded spacing vs true CAD elevation)
      if (mode === 'exploded') {
        asm.targetY = fnum * 9.5 - 6.0;
      } else {
        asm.targetY = asm.baseY;
      }

      const isFloorVisible =
        mode === 'xray' ||
        mode === 'exploded' ||
        (mode === 'slice' && af !== null && fnum <= af) ||
        (mode === 'exterior' && fnum === 1); // show 1F entrances/lobby subtly even in exterior mode
      asm.group.visible = isFloorVisible;
      if (!isFloorVisible) continue;

      const isBelowSlice = mode === 'slice' && af !== null && fnum < af;
      const isActiveFocus = mode === 'slice' && af === fnum;

      // Apply architectural + wiring category visibility & materials
      for (const [cat, meshes] of asm.meshesByCategory.entries()) {
        let vis = true;
        if (cat in archKeyMap) {
          vis = this.visibleArch[archKeyMap[cat]] !== false;
          if (mode === 'exterior') vis = false; // exterior mode uses exterior shell
        } else if (cat === 'Tray_Smart') {
          vis = this.visibleSystems.tray_smart !== false && !isBelowSlice && mode !== 'exterior';
        } else if (cat === 'Tray_ISP') {
          vis = this.visibleSystems.tray_isp !== false && !isBelowSlice && mode !== 'exterior';
        } else if (cat === 'Wire_projected') {
          vis = this.visibleSystems.projected !== false && isActiveFocus;
        } else if (cat.startsWith('Wire_')) {
          const sys = cat.slice(5);
          vis = this.visibleSystems[sys] !== false && !isBelowSlice && mode !== 'exterior';
        }

        for (const m of meshes) {
          m.visible = vis;
          if (!vis) continue;
          if (isBelowSlice) {
            m.material = this.dimmedMat;
          } else if (mode === 'xray' && (cat === 'Wall' || cat === 'Column' || cat === 'Slab' || cat === 'Interior')) {
            m.material = this.xrayWallMat;
          } else {
            const orig = this.origMaterials.get(m);
            if (orig) m.material = orig;
          }
        }
      }

      // Clickable room polygons only on active sliced floor or exploded
      for (const rmMesh of asm.roomMeshes) {
        rmMesh.visible = isActiveFocus || mode === 'exploded';
      }

      // 3D Instanced devices
      for (const inst of asm.deviceInstanced) {
        const systems: SystemId[] = inst.userData.systems || [];
        const anySysOn = systems.some((s) => this.visibleSystems[s] !== false);
        inst.visible = anySysOn && !isBelowSlice && mode !== 'exterior';
      }

      // CCTV FOV cones
      asm.cctvFovGroup.visible =
        this.labelFlags.cctvFov && this.visibleSystems.cctv !== false && (isActiveFocus || mode === 'xray');

      // Entrance beacons
      asm.entranceBeacons.visible =
        this.labelFlags.entrances && (isActiveFocus || mode === 'exterior' || mode === 'xray' || mode === 'exploded');
    }
  }

  focusRoom(room: ResolvedRoom) {
    const asm = this.floorAssemblies.get(room.floor);
    const y = asm ? asm.targetY : room.z;
    const target = cadToThree(room.center[0], room.center[1], y + 1.0);
    this.flyTo(target, new THREE.Vector3(10, 14, 12));
    this.highlightRoom(room);
  }

  focusEntrance(ent: ResolvedEntrance) {
    const asm = this.floorAssemblies.get(ent.floor);
    const y = asm ? asm.targetY : ent.z;
    const target = cadToThree(ent.p[0], ent.p[1], y + 1.4);
    this.flyTo(target, new THREE.Vector3(12, 14, 14));
    this.highlightPoint(cadToThree(ent.p[0], ent.p[1], y + 1.4), ENTRANCE_CATEGORY_META[ent.category].color);
  }

  focusDevice(dev: ResolvedDevice) {
    const asm = this.floorAssemblies.get(dev.floor);
    const baseY = asm ? asm.targetY : dev.floor;
    const localZ = dev.worldZ - (asm ? asm.baseY : 0);
    const target = cadToThree(dev.p[0], dev.p[1], baseY + localZ);
    this.flyTo(target, new THREE.Vector3(8, 9, 10));
    const col = this.manifest?.systems[dev.system]?.color || '#38bdf8';
    this.highlightPoint(target, col);
  }

  setCameraPreset(preset: 'iso' | 'top' | 'south' | 'north') {
    const c = this.centerOffset.clone();
    if (this.viewMode === 'slice' && this.activeFloor !== null) {
      const asm = this.floorAssemblies.get(this.activeFloor);
      if (asm) c.y = asm.baseY + 1.5;
    }
    const offsets: Record<typeof preset, THREE.Vector3> = {
      iso: new THREE.Vector3(88, 66, 94),
      top: new THREE.Vector3(0.1, 138, 12),
      south: new THREE.Vector3(0, 26, 128),
      north: new THREE.Vector3(0, 26, -128),
    };
    this.flyTo(c, offsets[preset]);
  }

  resetCamera(animate = true) {
    const target = this.centerOffset.clone();
    const pos = target.clone().add(new THREE.Vector3(88, 66, 94));
    if (!animate) {
      this.activeCamera.position.copy(pos);
      this.controls.target.copy(target);
      this.controls.update();
    } else {
      this.flyTo(target, new THREE.Vector3(88, 66, 94));
    }
  }

  private flyTo(target: THREE.Vector3, offset: THREE.Vector3) {
    this.tween = {
      startPos: this.activeCamera.position.clone(),
      endPos: target.clone().add(offset),
      startTarget: this.controls.target.clone(),
      endTarget: target.clone(),
      startTime: performance.now(),
      duration: 680,
    };
  }

  private clearHighlight() {
    while (this.highlightGroup.children.length) {
      const c = this.highlightGroup.children[0];
      this.highlightGroup.remove(c);
    }
    for (const asm of this.floorAssemblies.values()) {
      for (const m of asm.roomMeshes) {
        m.material = this.roomIdleMat;
      }
    }
  }

  private highlightRoom(room: ResolvedRoom) {
    this.clearHighlight();
    const asm = this.floorAssemblies.get(room.floor);
    if (!asm) return;
    for (const m of asm.roomMeshes) {
      if (m.userData.uid === room.uid) {
        m.material = this.roomSelectedMat;
      }
    }
    if (room.outline && room.outline.length >= 3) {
      const pts = room.outline.map(([x, y]) => cadToThree(x, y, asm.targetY + 0.14));
      pts.push(pts[0].clone());
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: '#5eead4' }));
      this.highlightGroup.add(line);
    }
  }

  private highlightPoint(pos: THREE.Vector3, color: string) {
    this.clearHighlight();
    const ringGeo = new THREE.RingGeometry(0.45, 0.72, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    );
    ring.position.copy(pos);
    this.highlightGroup.add(ring);

    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 14, 10),
      new THREE.MeshBasicMaterial({ color: '#ffffff' })
    );
    sphere.position.copy(pos);
    this.highlightGroup.add(sphere);
  }

  private selectRoomByUid(uid: string) {
    const rm = this.roomsByUid.get(uid);
    if (!rm) return;
    const devicesInside: ResolvedDevice[] = [];
    if (rm.outline && rm.outline.length >= 3) {
      for (const d of this.devicesByUid.values()) {
        if (d.floor !== rm.floor) continue;
        if (pointInPoly(d.p, rm.outline)) devicesInside.push(d);
      }
    }
    const tpl = this.floorTemplates[this.manifest?.levels.find((l) => l.floor === rm.floor)?.template || ''];
    let routeCount = 0;
    if (tpl && rm.outline) {
      for (const r of tpl.routes) {
        if (r.p.some((pt) => pointInPoly(pt, rm.outline!))) routeCount += 1;
      }
    }
    this.highlightRoom(rm);
    this.callbacks.onSelect({ kind: 'room', data: rm, devicesInside, routeCount });
  }

  private selectEntranceByUid(uid: string) {
    const ent = this.entrancesByUid.get(uid);
    if (!ent) return;
    this.focusEntrance(ent);
    this.callbacks.onSelect({ kind: 'entrance', data: ent });
  }

  private selectDeviceByUid(uid: string) {
    const dev = this.devicesByUid.get(uid);
    if (!dev) return;
    this.focusDevice(dev);
    this.callbacks.onSelect({ kind: 'device', data: dev });
  }

  private handlePointerDown = (e: PointerEvent) => {
    this.pointerDownPos.set(e.clientX, e.clientY);
  };

  private handlePointerUp = (e: PointerEvent) => {
    if (Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y) > 5) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.activeCamera);

    // 1. In exterior mode, clicking facade selects that floor!
    if (this.viewMode === 'exterior') {
      const extMeshes = Array.from(this.exteriorMeshesByFloor.values()).flat();
      const hits = this.raycaster.intersectObjects(extMeshes, false);
      if (hits.length > 0 && typeof hits[0].object.userData.floor === 'number') {
        this.callbacks.onFloorClick(hits[0].object.userData.floor);
        return;
      }
    }

    // 2. Pick devices, entrances, risers, rooms on visible floors
    const targets: THREE.Object3D[] = [];
    if (this.risersGroup.visible) targets.push(...this.risersGroup.children);
    for (const asm of this.floorAssemblies.values()) {
      if (!asm.group.visible) continue;
      if (this.viewMode === 'slice' && this.activeFloor !== null && asm.level.floor !== this.activeFloor) continue;
      for (const inst of asm.deviceInstanced) {
        if (inst.visible) targets.push(inst);
      }
      if (asm.entranceBeacons.visible) targets.push(...asm.entranceBeacons.children);
      for (const rm of asm.roomMeshes) {
        if (rm.visible) targets.push(rm);
      }
    }

    const hits = this.raycaster.intersectObjects(targets, true);
    if (hits.length === 0) {
      this.clearHighlight();
      this.callbacks.onSelect(null);
      return;
    }

    const hit = hits[0];
    const ud = hit.object.userData;
    if (ud.pickKind === 'device_inst' && typeof hit.instanceId === 'number') {
      const dev: ResolvedDevice | undefined = ud.devices?.[hit.instanceId];
      if (dev) this.selectDeviceByUid(dev.uid);
    } else if (ud.pickKind === 'entrance' && ud.uid) {
      this.selectEntranceByUid(ud.uid);
    } else if (ud.pickKind === 'room' && ud.uid) {
      this.selectRoomByUid(ud.uid);
    } else if (ud.pickKind === 'riser' && ud.riserId && this.manifest) {
      const riser = this.manifest.risers.find((r) => r.id === ud.riserId);
      if (riser) {
        this.highlightPoint(cadToThree(riser.p[0], riser.p[1], 14), '#6366f1');
        this.callbacks.onSelect({ kind: 'riser', data: riser });
      }
    }
  };

  private updateLabels() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const camPos = this.activeCamera.position;
    const placed: Array<[number, number, number, number]> = [];
    const projVec = new THREE.Vector3();

    // Sort by priority descending so entrances & cores always win over dense dorm labels
    const candidates: Array<{ entry: LabelEntry; sx: number; sy: number; dist: number }> = [];

    for (const entry of this.labels) {
      const asm = this.floorAssemblies.get(entry.floor);
      if (!asm || !asm.group.visible) {
        entry.obj.visible = false;
        continue;
      }

      let allowed = false;
      if (entry.category === 'entrance') {
        allowed =
          this.labelFlags.entrances &&
          (this.viewMode === 'exterior' ||
            this.viewMode === 'xray' ||
            this.viewMode === 'exploded' ||
            (this.viewMode === 'slice' && this.activeFloor === entry.floor));
      } else if (entry.category === 'core') {
        allowed =
          this.labelFlags.verticalCores &&
          ((this.viewMode === 'slice' && this.activeFloor === entry.floor) ||
            (this.viewMode === 'exploded' && entry.floor <= 1));
      } else if (entry.category === 'room') {
        allowed = this.labelFlags.rooms && this.viewMode === 'slice' && this.activeFloor === entry.floor;
      } else if (entry.category === 'device') {
        allowed = this.labelFlags.devices && this.viewMode === 'slice' && this.activeFloor === entry.floor;
      }

      if (!allowed) {
        entry.obj.visible = false;
        continue;
      }

      entry.obj.getWorldPosition(entry.worldPos);
      projVec.copy(entry.worldPos).project(this.activeCamera);
      if (projVec.z < -1 || projVec.z > 1) {
        entry.obj.visible = false;
        continue;
      }
      const sx = (projVec.x * 0.5 + 0.5) * w;
      const sy = (-projVec.y * 0.5 + 0.5) * h;
      if (sx < -60 || sx > w + 60 || sy < -30 || sy > h + 30) {
        entry.obj.visible = false;
        continue;
      }
      candidates.push({ entry, sx, sy, dist: camPos.distanceTo(entry.worldPos) });
    }

    candidates.sort((a, b) => b.entry.priority - a.entry.priority || a.dist - b.dist);

    const maxVisible = this.viewMode === 'slice' ? 75 : 22;
    let shown = 0;

    for (const c of candidates) {
      if (shown >= maxVisible) {
        c.entry.obj.visible = false;
        continue;
      }
      const bw = c.entry.category === 'entrance' ? 112 : c.entry.category === 'device' ? 76 : 98;
      const bh = 22;
      const box: [number, number, number, number] = [c.sx - bw / 2, c.sy - bh / 2, c.sx + bw / 2, c.sy + bh / 2];
      const overlaps = placed.some((p) => !(box[2] < p[0] || box[0] > p[2] || box[3] < p[1] || box[1] > p[3]));
      if (overlaps) {
        c.entry.obj.visible = false;
      } else {
        c.entry.obj.visible = true;
        placed.push(box);
        shown += 1;
      }
    }
  }

  private animate = () => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.animate);

    // Smooth floor explosion/stack interpolation
    for (const asm of this.floorAssemblies.values()) {
      const diff = asm.targetY - asm.currentY;
      if (Math.abs(diff) > 0.01) {
        asm.currentY += diff * 0.14;
        asm.group.position.y = asm.currentY;
      }
    }

    // Smooth camera fly-to tween
    if (this.tween) {
      const t = Math.min(1, (performance.now() - this.tween.startTime) / this.tween.duration);
      const ease = 1 - Math.pow(1 - t, 3);
      this.activeCamera.position.lerpVectors(this.tween.startPos, this.tween.endPos, ease);
      this.controls.target.lerpVectors(this.tween.startTarget, this.tween.endTarget, ease);
      if (t >= 1) this.tween = null;
    }

    this.controls.update();
    this.updateLabels();
    this.renderer.render(this.scene, this.activeCamera);
    this.labelRenderer.render(this.scene, this.activeCamera);
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.resizeObs.disconnect();
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.removeEventListener('pointerup', this.handlePointerUp);
    this.controls.dispose();
    this.renderer.dispose();
  }
}

function pointInPoly(pt: [number, number], poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect = yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}
