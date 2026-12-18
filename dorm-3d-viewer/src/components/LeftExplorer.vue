<script setup lang="ts">
import { computed } from 'vue';
import { Search, DoorOpen, Layers, Home } from 'lucide-vue-next';
import { ENTRANCE_CATEGORY_META, SYSTEM_IDS, useViewerStore } from '../stores/viewerStore';
import type { ResolvedEntrance, ResolvedRoom } from '../types/building';

const emit = defineEmits<{
  (e: 'focus-room', room: ResolvedRoom): void;
  (e: 'focus-entrance', entrance: ResolvedEntrance): void;
}>();

const store = useViewerStore();

const zones = ['全部', '南楼', '北楼', '门厅连廊', '地下室', '屋顶机房'];

const filteredRooms = computed(() => {
  const q = store.searchQuery.trim().toLowerCase();
  return store.allRooms.filter((r) => {
    if (store.activeFloor !== null && r.floor !== store.activeFloor) return false;
    if (store.zoneFilter !== '全部' && r.zone !== store.zoneFilter) return false;
    if (!q) return true;
    return (
      r.code.toLowerCase().includes(q) ||
      r.type.toLowerCase().includes(q) ||
      r.floorCode.toLowerCase().includes(q) ||
      r.zone.toLowerCase().includes(q)
    );
  });
});

const entranceCategories = [
  { id: '全部', label: '全部' },
  { id: 'main_entrance', label: '主入口' },
  { id: 'access_gate', label: '摆闸' },
  { id: 'access_door', label: '门禁' },
  { id: 'fire_exit', label: '安全出口' },
  { id: 'civil_exit', label: '人防口' },
];

const filteredEntrances = computed(() => {
  return store.allEntrances.filter((e) => {
    if (store.activeFloor !== null && e.floor !== store.activeFloor) return false;
    if (store.entranceFilter !== '全部' && e.category !== store.entranceFilter) return false;
    return true;
  });
});

const archItems: Array<{ key: keyof typeof store.visibleArch; label: string }> = [
  { key: 'exterior', label: '建筑外立面与屋顶' },
  { key: 'wall', label: '实体墙体 / 人防墙' },
  { key: 'column', label: '结构柱' },
  { key: 'slab', label: '楼板与挑空洞口' },
  { key: 'door', label: '普通门' },
  { key: 'fire_door', label: '防火门 / 人防门' },
  { key: 'window', label: '窗框与玻璃' },
  { key: 'stair', label: '3D 楼梯间踏步' },
  { key: 'elevator', label: '电梯井与轿厢' },
  { key: 'rail', label: '阳台栏杆与空调位' },
  { key: 'interior', label: '室内家具与地下车位' },
];

function handleRoomClick(r: ResolvedRoom) {
  store.selectFloor(r.floor);
  emit('focus-room', r);
}

function handleEntranceClick(e: ResolvedEntrance) {
  store.selectFloor(e.floor);
  emit('focus-entrance', e);
}
</script>

<template>
  <aside v-if="store.leftPanelOpen" class="left-panel glass-panel">
    <div class="tabs">
      <button class="tab-btn" :class="{ active: store.leftTab === 'rooms' }" @click="store.leftTab = 'rooms'">
        <Home :size="14" /> 房间 ({{ filteredRooms.length }})
      </button>
      <button class="tab-btn" :class="{ active: store.leftTab === 'entrances' }" @click="store.leftTab = 'entrances'">
        <DoorOpen :size="14" /> 进出口 ({{ filteredEntrances.length }})
      </button>
      <button class="tab-btn" :class="{ active: store.leftTab === 'layers' }" @click="store.leftTab = 'layers'">
        <Layers :size="14" /> 系统图层
      </button>
    </div>

    <!-- TAB 1: ROOMS -->
    <div v-if="store.leftTab === 'rooms'" class="tab-body">
      <div class="search-box">
        <Search :size="14" class="search-icon" />
        <input v-model="store.searchQuery" type="search" placeholder="搜索房间号 (如 4N-406) 或名称 (如 弱电机房)..." />
      </div>
      <div class="filter-pills">
        <button
          v-for="z in zones"
          :key="z"
          class="pill"
          :class="{ active: store.zoneFilter === z }"
          @click="store.zoneFilter = z"
        >
          {{ z }}
        </button>
      </div>
      <div class="scroll-list">
        <button
          v-for="r in filteredRooms.slice(0, 260)"
          :key="r.uid"
          class="list-row"
          :class="{ selected: store.selected?.kind === 'room' && store.selected.data.uid === r.uid }"
          @click="handleRoomClick(r)"
        >
          <div class="row-main">
            <span class="room-code">{{ r.code }}</span>
            <span class="room-type">{{ r.type }}</span>
          </div>
          <div class="row-meta">
            <span>{{ r.floorCode }} · {{ r.zone }}</span>
            <span v-if="r.area">{{ r.area }} m²</span>
            <span v-if="r.hasProjectedWiring" class="wire-tag">大样布线</span>
          </div>
        </button>
        <div v-if="filteredRooms.length > 260" class="more-hint">
          共 {{ filteredRooms.length }} 个空间，请输入关键字或选择右侧楼层缩小范围
        </div>
        <div v-if="filteredRooms.length === 0" class="empty-hint">当前筛选条件下无匹配房间</div>
      </div>
    </div>

    <!-- TAB 2: ENTRANCES -->
    <div v-else-if="store.leftTab === 'entrances'" class="tab-body">
      <div class="filter-pills">
        <button
          v-for="c in entranceCategories"
          :key="c.id"
          class="pill"
          :class="{ active: store.entranceFilter === c.id }"
          @click="store.entranceFilter = c.id"
        >
          {{ c.label }}
        </button>
      </div>
      <div class="scroll-list">
        <button
          v-for="e in filteredEntrances"
          :key="e.uid"
          class="list-row"
          :class="{ selected: store.selected?.kind === 'entrance' && store.selected.data.uid === e.uid }"
          @click="handleEntranceClick(e)"
        >
          <div class="row-main">
            <span class="dot" :style="{ background: ENTRANCE_CATEGORY_META[e.category].color }" />
            <span class="room-type">{{ e.label }}</span>
            <span class="badge">{{ e.floorCode }}</span>
          </div>
          <div class="row-meta">
            <span>{{ ENTRANCE_CATEGORY_META[e.category].label }}</span>
            <span>{{ e.sheet }}</span>
          </div>
        </button>
        <div v-if="filteredEntrances.length === 0" class="empty-hint">当前楼层无该类别进出口记录</div>
      </div>
    </div>

    <!-- TAB 3: SYSTEMS & ARCH LAYERS -->
    <div v-else class="tab-body scroll-body">
      <div class="section-head">
        <span>六大智能化弱电系统</span>
        <div class="mini-actions">
          <button @click="store.toggleAllSystems(true)">全开</button>
          <button @click="store.toggleAllSystems(false)">全关</button>
        </div>
      </div>

      <label v-for="sysId in SYSTEM_IDS" :key="sysId" class="layer-row">
        <input v-model="store.visibleSystems[sysId]" type="checkbox" />
        <span class="dot" :style="{ background: store.manifest?.systems[sysId]?.color }" />
        <div class="layer-info">
          <div class="layer-name">{{ store.manifest?.systems[sysId]?.name }}</div>
          <div class="layer-sub">
            {{ store.systemStats[sysId].devices }} 设备 · 约 {{ store.systemStats[sysId].lengthM }}m 管线
          </div>
        </div>
      </label>

      <div class="section-head" style="margin-top: 10px">桥架、竖井与户内大样</div>
      <label class="layer-row">
        <input v-model="store.visibleSystems.tray_smart" type="checkbox" />
        <span class="dot" style="background: #6366f1" />
        <span class="layer-name">智能化水平桥架 (200×100)</span>
      </label>
      <label class="layer-row">
        <input v-model="store.visibleSystems.tray_isp" type="checkbox" />
        <span class="dot" style="background: #8b5cf6" />
        <span class="layer-name">运营商水平桥架 (200×100)</span>
      </label>
      <label class="layer-row">
        <input v-model="store.visibleSystems.risers" type="checkbox" />
        <span class="dot" style="background: #818cf8" />
        <span class="layer-name">弱电竖井贯通主干 ({{ store.manifest?.risers.length ?? 0 }} 处)</span>
      </label>
      <label class="layer-row">
        <input v-model="store.visibleSystems.projected" type="checkbox" />
        <span class="dot" style="background: #2dd4bf" />
        <span class="layer-name">宿舍大样户内走线投影</span>
      </label>

      <div class="section-head" style="margin-top: 10px">建筑三维实体构件</div>
      <label v-for="a in archItems" :key="a.key" class="layer-row compact">
        <input v-model="store.visibleArch[a.key]" type="checkbox" />
        <span class="layer-name">{{ a.label }}</span>
      </label>
    </div>
  </aside>
</template>

<style scoped>
.left-panel {
  position: fixed;
  top: 76px;
  left: 12px;
  bottom: 46px;
  width: 312px;
  z-index: 25;
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.tabs {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 3px;
  padding: 6px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.14);
}

.tab-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 7px 4px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--text-muted);
  font-size: 11.5px;
  cursor: pointer;
  transition: all 0.14s;
}

.tab-btn.active {
  background: rgba(20, 184, 166, 0.22);
  color: #f0fdfa;
  font-weight: 600;
}

.tab-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 10px;
  gap: 8px;
}

.scroll-body {
  overflow-y: auto;
  display: block;
}

.search-box {
  position: relative;
  display: flex;
  align-items: center;
}

.search-icon {
  position: absolute;
  left: 10px;
  color: var(--text-muted);
}

.search-box input {
  width: 100%;
  padding: 7px 10px 7px 30px;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.22);
  background: rgba(6, 15, 24, 0.72);
  font-size: 12px;
  outline: none;
}

.search-box input:focus {
  border-color: var(--accent);
}

.filter-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.pill {
  padding: 3px 8px;
  border-radius: 99px;
  border: 1px solid rgba(148, 163, 184, 0.2);
  background: rgba(15, 31, 46, 0.5);
  color: var(--text-muted);
  font-size: 11px;
  cursor: pointer;
}

.pill.active {
  background: rgba(20, 184, 166, 0.24);
  border-color: rgba(45, 212, 191, 0.65);
  color: #ccfbf1;
}

.scroll-list {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-right: 2px;
}

.list-row {
  text-align: left;
  padding: 7px 9px;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.1);
  background: rgba(13, 27, 40, 0.56);
  cursor: pointer;
  transition: all 0.14s;
}

.list-row:hover {
  background: var(--panel-hover);
  border-color: rgba(56, 189, 248, 0.35);
}

.list-row.selected {
  background: rgba(20, 184, 166, 0.22);
  border-color: rgba(45, 212, 191, 0.7);
}

.row-main {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12.5px;
}

.room-code {
  color: #5eead4;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.room-type {
  color: var(--text);
  font-weight: 500;
}

.badge {
  margin-left: auto;
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: 4px;
  background: rgba(56, 189, 248, 0.16);
  color: #bae6fd;
}

.row-meta {
  margin-top: 3px;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 10.5px;
  color: var(--text-muted);
}

.wire-tag {
  margin-left: auto;
  padding: 0 5px;
  border-radius: 3px;
  background: rgba(45, 212, 191, 0.18);
  color: #5eead4;
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11px;
  font-weight: 700;
  color: var(--text-muted);
  text-transform: uppercase;
  letter-spacing: 0.4px;
  margin-bottom: 6px;
  padding-bottom: 4px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.14);
}

.mini-actions {
  display: flex;
  gap: 5px;
}

.mini-actions button {
  padding: 1px 6px;
  border-radius: 4px;
  border: 1px solid rgba(148, 163, 184, 0.25);
  background: transparent;
  font-size: 10.5px;
  cursor: pointer;
}

.layer-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 6px;
  border-radius: 6px;
  cursor: pointer;
  margin-bottom: 2px;
}

.layer-row:hover {
  background: rgba(56, 189, 248, 0.08);
}

.layer-row.compact {
  padding: 4px 6px;
}

.layer-row input[type='checkbox'] {
  accent-color: #14b8a6;
}

.layer-info {
  flex: 1;
  min-width: 0;
}

.layer-name {
  font-size: 12px;
  color: var(--text);
}

.layer-sub {
  font-size: 10.5px;
  color: var(--text-muted);
}

.more-hint,
.empty-hint {
  text-align: center;
  font-size: 11px;
  color: var(--text-muted);
  padding: 10px 4px;
}
</style>
