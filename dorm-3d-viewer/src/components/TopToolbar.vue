<script setup lang="ts">
import {
  Building2,
  ScanEye,
  Layers,
  Scissors,
  Box,
  Compass,
  Tag,
  DoorOpen,
  Cpu,
  Video,
  FileCode2,
  RotateCcw,
  PanelLeft,
} from 'lucide-vue-next';
import { useViewerStore } from '../stores/viewerStore';
import type { ViewMode } from '../types/building';

const emit = defineEmits<{
  (e: 'camera-preset', preset: 'iso' | 'top' | 'south' | 'north'): void;
  (e: 'reset-camera'): void;
  (e: 'toggle-projection'): void;
}>();

const store = useViewerStore();

const modes: Array<{ id: ViewMode; label: string; icon: any }> = [
  { id: 'exterior', label: '整栋外观', icon: Building2 },
  { id: 'xray', label: 'X光透视', icon: ScanEye },
  { id: 'exploded', label: '楼层展开', icon: Layers },
  { id: 'slice', label: '单层剖切', icon: Scissors },
];
</script>

<template>
  <header class="toolbar glass-panel">
    <div class="brand">
      <button class="icon-btn" title="折叠/展开左侧导航" @click="store.leftPanelOpen = !store.leftPanelOpen">
        <PanelLeft :size="17" />
      </button>
      <div class="brand-dot" />
      <div>
        <div class="brand-title">金科学生宿舍 · 全建筑 3D 孪生</div>
        <div class="brand-sub">B1 ~ 9F + 屋顶 · 六大智能化系统</div>
      </div>
    </div>

    <div class="seg-group" role="tablist" aria-label="浏览模式">
      <button
        v-for="m in modes"
        :key="m.id"
        class="seg-btn"
        :class="{ active: store.viewMode === m.id }"
        @click="store.setViewMode(m.id)"
      >
        <component :is="m.icon" :size="14" />
        <span>{{ m.label }}</span>
      </button>
    </div>

    <div class="divider" />

    <div class="chip-group">
      <button
        class="chip-btn"
        :class="{ active: store.labelFlags.rooms }"
        title="切换 3D 房间号标牌"
        @click="store.labelFlags.rooms = !store.labelFlags.rooms"
      >
        <Tag :size="13" /> 房间号
      </button>
      <button
        class="chip-btn"
        :class="{ active: store.labelFlags.entrances }"
        title="切换进出口与安全出口标识"
        @click="store.labelFlags.entrances = !store.labelFlags.entrances"
      >
        <DoorOpen :size="13" /> 进出口
      </button>
      <button
        class="chip-btn"
        :class="{ active: store.labelFlags.devices }"
        title="切换关键设备标签"
        @click="store.labelFlags.devices = !store.labelFlags.devices"
      >
        <Cpu :size="13" /> 设备名
      </button>
      <button
        class="chip-btn"
        :class="{ active: store.labelFlags.cctvFov }"
        title="显示监控摄像机 3D 视场覆盖锥"
        @click="store.labelFlags.cctvFov = !store.labelFlags.cctvFov"
      >
        <Video :size="13" /> 监控视场
      </button>
    </div>

    <div class="divider" />

    <div class="action-group">
      <button class="chip-btn" title="切换透视 / 正交投影" @click="emit('toggle-projection')">
        <Box :size="13" /> {{ store.cameraProjection === 'perspective' ? '透视' : '正交' }}
      </button>
      <button class="chip-btn" title="顶视图" @click="emit('camera-preset', 'top')">
        <Compass :size="13" /> 顶视
      </button>
      <button class="chip-btn" title="复位视角" @click="emit('reset-camera')">
        <RotateCcw :size="13" />
      </button>
      <button class="primary-btn" @click="store.openSchematic()">
        <FileCode2 :size="14" /> 系统图 ({{ store.manifest?.schematics.length ?? 0 }})
      </button>
    </div>
  </header>
</template>

<style scoped>
.toolbar {
  position: fixed;
  top: 12px;
  left: 12px;
  right: 12px;
  z-index: 30;
  height: 52px;
  border-radius: 12px;
  padding: 0 12px;
  display: flex;
  align-items: center;
  gap: 10px;
  overflow-x: auto;
}

.brand {
  display: flex;
  align-items: center;
  gap: 9px;
  flex-shrink: 0;
  margin-right: 4px;
}

.brand-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #14b8a6;
  box-shadow: 0 0 10px #14b8a6;
}

.brand-title {
  font-size: 13.5px;
  font-weight: 700;
  letter-spacing: 0.2px;
}

.brand-sub {
  font-size: 10.5px;
  color: var(--text-muted);
}

.seg-group {
  display: inline-flex;
  background: rgba(6, 14, 22, 0.7);
  border: 1px solid rgba(148, 163, 184, 0.16);
  border-radius: 9px;
  padding: 3px;
  gap: 2px;
  flex-shrink: 0;
}

.seg-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-muted);
  font-size: 12px;
  cursor: pointer;
  transition: all 0.15s;
}

.seg-btn:hover {
  color: var(--text);
}

.seg-btn.active {
  background: linear-gradient(135deg, rgba(20, 184, 166, 0.32), rgba(56, 189, 248, 0.28));
  color: #f0fdfa;
  font-weight: 600;
  box-shadow: inset 0 0 0 1px rgba(45, 212, 191, 0.45);
}

.divider {
  width: 1px;
  height: 22px;
  background: rgba(148, 163, 184, 0.18);
  flex-shrink: 0;
}

.chip-group,
.action-group {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.action-group {
  margin-left: auto;
}

.icon-btn,
.chip-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 5px 9px;
  border-radius: 7px;
  border: 1px solid rgba(148, 163, 184, 0.2);
  background: rgba(15, 31, 46, 0.65);
  color: var(--text-muted);
  font-size: 11.5px;
  cursor: pointer;
  transition: all 0.15s;
}

.icon-btn {
  padding: 6px;
}

.icon-btn:hover,
.chip-btn:hover {
  color: var(--text);
  border-color: rgba(56, 189, 248, 0.45);
}

.chip-btn.active {
  background: rgba(20, 184, 166, 0.2);
  border-color: rgba(45, 212, 191, 0.6);
  color: #99f6e4;
}

.primary-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 11px;
  border-radius: 7px;
  border: 1px solid rgba(56, 189, 248, 0.55);
  background: linear-gradient(135deg, rgba(14, 116, 144, 0.8), rgba(15, 118, 110, 0.8));
  color: #f0fdfa;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: filter 0.15s;
}

.primary-btn:hover {
  filter: brightness(1.15);
}
</style>
