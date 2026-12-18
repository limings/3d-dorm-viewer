<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { SYSTEM_IDS, useViewerStore } from './stores/viewerStore';
import { BuildingEngine } from './three/BuildingEngine';
import TopToolbar from './components/TopToolbar.vue';
import FloorElevationBar from './components/FloorElevationBar.vue';
import LeftExplorer from './components/LeftExplorer.vue';
import InspectorPanel from './components/InspectorPanel.vue';
import SchematicDrawer from './components/SchematicDrawer.vue';
import type { ResolvedDevice, ResolvedEntrance, ResolvedRoom } from './types/building';

const store = useViewerStore();
const stageRef = ref<HTMLElement | null>(null);
let engine: BuildingEngine | null = null;

function syncEngine() {
  if (!engine) return;
  engine.setState(
    store.viewMode,
    store.activeFloor,
    { ...store.visibleSystems },
    { ...store.visibleArch },
    { ...store.labelFlags }
  );
}

onMounted(async () => {
  await store.loadAllData();
  if (store.error || !store.manifest || !stageRef.value) return;

  engine = new BuildingEngine(stageRef.value, {
    onProgress(pct, msg) {
      store.loadingProgress = pct;
      store.loadingMessage = msg;
    },
    onReady() {
      store.loading = false;
      syncEngine();
    },
    onSelect(entity) {
      store.selected = entity;
    },
    onFloorClick(floor) {
      store.selectFloor(floor);
    },
  });

  await engine.loadBuilding(
    store.manifest,
    store.floorTemplates,
    store.allRooms,
    store.allEntrances,
    store.allDevices
  );
});

watch(
  [
    () => store.viewMode,
    () => store.activeFloor,
    () => ({ ...store.visibleSystems }),
    () => ({ ...store.visibleArch }),
    () => ({ ...store.labelFlags }),
  ],
  () => syncEngine(),
  { deep: true }
);

function handleToggleProjection() {
  store.cameraProjection = store.cameraProjection === 'perspective' ? 'ortho' : 'perspective';
  engine?.setProjection(store.cameraProjection);
}

function handlePreset(preset: 'iso' | 'top' | 'south' | 'north') {
  engine?.setCameraPreset(preset);
}

function handleResetCamera() {
  engine?.resetCamera(true);
}

function handleFocusRoom(room: ResolvedRoom) {
  setTimeout(() => engine?.focusRoom(room), 40);
}

function handleFocusEntrance(ent: ResolvedEntrance) {
  setTimeout(() => engine?.focusEntrance(ent), 40);
}

function handleFocusDevice(dev: ResolvedDevice) {
  store.selectFloor(dev.floor);
  setTimeout(() => engine?.focusDevice(dev), 40);
}

onBeforeUnmount(() => {
  engine?.dispose();
  engine = null;
});
</script>

<template>
  <div class="app-shell">
    <div ref="stageRef" class="stage" aria-label="金科学生宿舍三维数字孪生画布" />

    <TopToolbar
      @camera-preset="handlePreset"
      @reset-camera="handleResetCamera"
      @toggle-projection="handleToggleProjection"
    />

    <LeftExplorer @focus-room="handleFocusRoom" @focus-entrance="handleFocusEntrance" />

    <FloorElevationBar />

    <InspectorPanel @focus-device="handleFocusDevice" />

    <SchematicDrawer />

    <!-- Bottom status & system legend bar -->
    <footer class="bottom-bar glass-panel">
      <div class="legend-items">
        <span v-for="sysId in SYSTEM_IDS" :key="sysId" class="legend-chip">
          <i :style="{ background: store.manifest?.systems[sysId]?.color }" />
          {{ store.manifest?.systems[sysId]?.short }}
        </span>
        <span class="legend-chip"><i style="background: #6366f1" /> 弱电桥架/竖井</span>
      </div>
      <div class="hint-text">
        左键旋转 · 右键平移 · 滚轮缩放 · 点击建筑/房间/设备/进出口查看 CAD 溯源
      </div>
    </footer>

    <!-- Loading / Error Overlay -->
    <div v-if="store.loading || store.error" class="loading-overlay">
      <div class="loading-card glass-panel">
        <div class="loading-title">金科学生宿舍 · 全建筑 3D 模型加载</div>
        <div v-if="store.error" class="error-msg">{{ store.error }}</div>
        <template v-else>
          <div class="progress-track">
            <div class="progress-fill" :style="{ width: store.loadingProgress + '%' }" />
          </div>
          <div class="loading-sub">{{ store.loadingMessage }} ({{ store.loadingProgress }}%)</div>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.app-shell {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
}

.stage {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.bottom-bar {
  position: fixed;
  left: 12px;
  right: 12px;
  bottom: 8px;
  height: 30px;
  z-index: 20;
  border-radius: 8px;
  padding: 0 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11px;
  color: var(--text-muted);
}

.legend-items {
  display: flex;
  align-items: center;
  gap: 12px;
  overflow-x: auto;
}

.legend-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}

.legend-chip i {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  display: inline-block;
}

.hint-text {
  white-space: nowrap;
  margin-left: 12px;
}

.loading-overlay {
  position: fixed;
  inset: 0;
  z-index: 80;
  background: rgba(6, 14, 22, 0.85);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
}

.loading-card {
  width: 380px;
  padding: 22px 24px;
  border-radius: 14px;
  text-align: center;
}

.loading-title {
  font-size: 15px;
  font-weight: 700;
  margin-bottom: 14px;
}

.progress-track {
  height: 7px;
  border-radius: 99px;
  background: rgba(148, 163, 184, 0.18);
  overflow: hidden;
  margin-bottom: 10px;
}

.progress-fill {
  height: 100%;
  background: linear-gradient(90deg, #14b8a6, #38bdf8);
  transition: width 0.2s ease;
}

.loading-sub {
  font-size: 12px;
  color: var(--text-muted);
}

.error-msg {
  color: #f87171;
  font-size: 13px;
}
</style>
