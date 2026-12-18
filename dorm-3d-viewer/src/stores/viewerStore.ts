import { defineStore } from 'pinia';
import { computed, ref, reactive } from 'vue';
import type {
  CameraProjection,
  FloorData,
  Manifest,
  ResolvedDevice,
  ResolvedEntrance,
  ResolvedRoom,
  SelectedEntity,
  SystemId,
  ViewMode,
} from '../types/building';

export const SYSTEM_IDS: SystemId[] = ['pds', 'wlan', 'cctv', 'access', 'alarm', 'pa'];

export const ENTRANCE_CATEGORY_META: Record<
  ResolvedEntrance['category'],
  { label: string; color: string; short: string }
> = {
  main_entrance: { label: '主入口 / 门厅', color: '#14b8a6', short: '主入口' },
  access_gate: { label: '摆闸通行通道', color: '#f97316', short: '摆闸' },
  access_door: { label: '门禁受控出入口', color: '#fb7185', short: '门禁' },
  fire_exit: { label: '消防安全出口', color: '#22c55e', short: '安全出口' },
  civil_exit: { label: '人防疏散出入口', color: '#eab308', short: '人防口' },
};

export const useViewerStore = defineStore('viewer', () => {
  const manifest = ref<Manifest | null>(null);
  const floorTemplates = reactive<Record<string, FloorData>>({});
  const loading = ref(true);
  const loadingMessage = ref('正在加载建筑清单元数据…');
  const loadingProgress = ref(0);
  const error = ref<string | null>(null);

  const viewMode = ref<ViewMode>('exterior');
  const activeFloor = ref<number | null>(null);
  const cameraProjection = ref<CameraProjection>('perspective');

  const visibleSystems = reactive<Record<SystemId | 'projected' | 'tray_smart' | 'tray_isp' | 'risers', boolean>>({
    pds: true,
    wlan: true,
    cctv: true,
    access: true,
    alarm: true,
    pa: true,
    projected: true,
    tray_smart: true,
    tray_isp: true,
    risers: true,
  });

  const visibleArch = reactive({
    exterior: true,
    wall: true,
    column: true,
    slab: true,
    door: true,
    fire_door: true,
    window: true,
    stair: true,
    elevator: true,
    rail: true,
    interior: true,
  });

  const labelFlags = reactive({
    rooms: true,
    entrances: true,
    devices: false,
    verticalCores: true,
    cctvFov: false,
  });

  const selected = ref<SelectedEntity | null>(null);
  const schematicOpen = ref(false);
  const activeSchematicId = ref<string>('');
  const leftPanelOpen = ref(true);
  const leftTab = ref<'rooms' | 'entrances' | 'layers'>('rooms');
  const searchQuery = ref('');
  const zoneFilter = ref<string>('全部');
  const entranceFilter = ref<string>('全部');

  // Expanded per-floor rooms across all 11 floors (4F~8F get distinct floor-prefixed room codes!)
  const allRooms = computed<ResolvedRoom[]>(() => {
    if (!manifest.value) return [];
    const list: ResolvedRoom[] = [];
    for (const lv of manifest.value.levels) {
      const tpl = floorTemplates[lv.template];
      if (!tpl) continue;
      for (let i = 0; i < tpl.rooms.length; i++) {
        const r = tpl.rooms[i];
        const code = r.codeTemplate.includes('{F}') ? r.codeTemplate.replaceAll('{F}', String(lv.floor)) : r.code;
        list.push({
          ...r,
          code,
          floor: lv.floor,
          floorCode: lv.code,
          floorName: lv.name,
          z: lv.z,
          uid: `${lv.floor}:${code}:${i}`,
        });
      }
    }
    return list;
  });

  const allEntrances = computed<ResolvedEntrance[]>(() => {
    if (!manifest.value) return [];
    const list: ResolvedEntrance[] = [];
    for (const lv of manifest.value.levels) {
      const tpl = floorTemplates[lv.template];
      if (!tpl) continue;
      for (let i = 0; i < tpl.entrances.length; i++) {
        const e = tpl.entrances[i];
        list.push({
          ...e,
          floor: lv.floor,
          floorCode: lv.code,
          floorName: lv.name,
          z: lv.z,
          uid: `${lv.floor}:${e.id}:${i}`,
        });
      }
    }
    return list;
  });

  const allDevices = computed<ResolvedDevice[]>(() => {
    if (!manifest.value) return [];
    const list: ResolvedDevice[] = [];
    for (const lv of manifest.value.levels) {
      const tpl = floorTemplates[lv.template];
      if (!tpl) continue;
      const wallH = lv.floor === 9 ? 3.5 : lv.floor === 10 ? 2.95 : Math.max(2.8, lv.height - 0.18);
      for (let i = 0; i < tpl.devices.length; i++) {
        const d = tpl.devices[i];
        const dz = Math.min(d.z + (lv.floor === 0 && d.z > 2.0 ? 1.3 : 0.0), wallH - 0.05);
        list.push({
          ...d,
          floor: lv.floor,
          floorCode: lv.code,
          floorName: lv.name,
          worldZ: lv.z + dz,
          uid: `${lv.floor}:${d.id}:${i}`,
        });
      }
    }
    return list;
  });

  const systemStats = computed(() => {
    const counts: Record<SystemId, { devices: number; routes: number; lengthM: number }> = {
      pds: { devices: 0, routes: 0, lengthM: 0 },
      wlan: { devices: 0, routes: 0, lengthM: 0 },
      cctv: { devices: 0, routes: 0, lengthM: 0 },
      access: { devices: 0, routes: 0, lengthM: 0 },
      alarm: { devices: 0, routes: 0, lengthM: 0 },
      pa: { devices: 0, routes: 0, lengthM: 0 },
    };
    if (!manifest.value) return counts;
    const targetFloors =
      activeFloor.value !== null
        ? manifest.value.levels.filter((l) => l.floor === activeFloor.value)
        : manifest.value.levels;

    for (const lv of targetFloors) {
      const tpl = floorTemplates[lv.template];
      if (!tpl) continue;
      for (const d of tpl.devices) {
        if (counts[d.system]) counts[d.system].devices += 1;
      }
      for (const r of tpl.routes) {
        if (!counts[r.system]) continue;
        counts[r.system].routes += 1;
        let len = 0;
        for (let i = 1; i < r.p.length; i++) {
          len += Math.hypot(r.p[i][0] - r.p[i - 1][0], r.p[i][1] - r.p[i - 1][1]);
        }
        counts[r.system].lengthM += len;
      }
    }
    for (const id of SYSTEM_IDS) {
      counts[id].lengthM = Math.round(counts[id].lengthM);
    }
    return counts;
  });

  function setViewMode(mode: ViewMode) {
    viewMode.value = mode;
    if (mode !== 'slice') {
      activeFloor.value = null;
    } else if (activeFloor.value === null) {
      activeFloor.value = 1;
    }
  }

  function selectFloor(floor: number | null) {
    activeFloor.value = floor;
    if (floor !== null) {
      viewMode.value = 'slice';
    } else if (viewMode.value === 'slice') {
      viewMode.value = 'exterior';
    }
  }

  function toggleAllSystems(on: boolean) {
    for (const k of Object.keys(visibleSystems) as Array<keyof typeof visibleSystems>) {
      visibleSystems[k] = on;
    }
  }

  function openSchematic(id?: string) {
    if (id) activeSchematicId.value = id;
    else if (!activeSchematicId.value && manifest.value?.schematics.length) {
      activeSchematicId.value = manifest.value.schematics[0].id;
    }
    schematicOpen.value = true;
  }

  async function loadAllData() {
    try {
      loading.value = true;
      loadingProgress.value = 5;
      loadingMessage.value = '正在读取全楼宇清单与标高数据…';
      const res = await fetch('/data/manifest.json');
      if (!res.ok) throw new Error(`manifest.json HTTP ${res.status}`);
      const m: Manifest = await res.json();
      manifest.value = m;
      if (m.schematics.length) activeSchematicId.value = m.schematics[0].id;

      const tplKeys = Array.from(new Set(m.levels.map((l) => l.template)));
      let done = 0;
      await Promise.all(
        tplKeys.map(async (k) => {
          const r = await fetch(`/data/${k}.json`);
          if (!r.ok) throw new Error(`${k}.json HTTP ${r.status}`);
          floorTemplates[k] = await r.json();
          done += 1;
          loadingProgress.value = 5 + Math.round((done / tplKeys.length) * 35);
          loadingMessage.value = `已载入楼层空间数据 (${done}/${tplKeys.length})…`;
        })
      );
    } catch (e: unknown) {
      error.value = e instanceof Error ? e.message : String(e);
      loading.value = false;
    }
  }

  return {
    manifest,
    floorTemplates,
    loading,
    loadingMessage,
    loadingProgress,
    error,
    viewMode,
    activeFloor,
    cameraProjection,
    visibleSystems,
    visibleArch,
    labelFlags,
    selected,
    schematicOpen,
    activeSchematicId,
    leftPanelOpen,
    leftTab,
    searchQuery,
    zoneFilter,
    entranceFilter,
    allRooms,
    allEntrances,
    allDevices,
    systemStats,
    setViewMode,
    selectFloor,
    toggleAllSystems,
    openSchematic,
    loadAllData,
  };
});
