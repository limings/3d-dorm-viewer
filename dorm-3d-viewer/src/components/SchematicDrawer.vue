<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { X, ZoomIn, ZoomOut, Maximize2 } from 'lucide-vue-next';
import { useViewerStore } from '../stores/viewerStore';

const store = useViewerStore();
const scale = ref(1);
const tx = ref(0);
const ty = ref(0);
const dragging = ref(false);
let startX = 0;
let startY = 0;

const activeItem = computed(() =>
  store.manifest?.schematics.find((s) => s.id === store.activeSchematicId) ?? store.manifest?.schematics[0] ?? null
);

watch(
  () => store.activeSchematicId,
  () => resetView()
);

function resetView() {
  scale.value = 1;
  tx.value = 0;
  ty.value = 0;
}

function onWheel(e: WheelEvent) {
  const factor = e.deltaY < 0 ? 1.18 : 0.85;
  scale.value = Math.min(8, Math.max(0.4, scale.value * factor));
}

function onDown(e: PointerEvent) {
  dragging.value = true;
  startX = e.clientX - tx.value;
  startY = e.clientY - ty.value;
}

function onMove(e: PointerEvent) {
  if (!dragging.value) return;
  tx.value = e.clientX - startX;
  ty.value = e.clientY - startY;
}

function onUp() {
  dragging.value = false;
}
</script>

<template>
  <div v-if="store.schematicOpen" class="modal-backdrop" @click.self="store.schematicOpen = false">
    <div class="modal glass-panel">
      <div class="modal-head">
        <div class="sheet-tabs">
          <button
            v-for="s in store.manifest?.schematics || []"
            :key="s.id"
            class="sheet-tab"
            :class="{ active: activeItem?.id === s.id }"
            @click="store.activeSchematicId = s.id"
          >
            <b>{{ s.id }}</b> {{ s.title }}
          </button>
        </div>
        <div class="modal-tools">
          <button title="放大" @click="scale = Math.min(8, scale * 1.25)"><ZoomIn :size="15" /></button>
          <button title="缩小" @click="scale = Math.max(0.4, scale * 0.8)"><ZoomOut :size="15" /></button>
          <button title="复位" @click="resetView"><Maximize2 :size="15" /></button>
          <button title="关闭" @click="store.schematicOpen = false"><X :size="16" /></button>
        </div>
      </div>
      <div
        class="svg-stage"
        @wheel.prevent="onWheel"
        @pointerdown="onDown"
        @pointermove="onMove"
        @pointerup="onUp"
        @pointerleave="onUp"
      >
        <img
          v-if="activeItem"
          :src="activeItem.file"
          :alt="activeItem.title"
          draggable="false"
          :style="{ transform: `translate(${tx}px, ${ty}px) scale(${scale})` }"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 50;
  background: rgba(3, 9, 15, 0.72);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
}

.modal {
  width: min(1240px, 94vw);
  height: min(820px, 88vh);
  border-radius: 14px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.16);
}

.sheet-tabs {
  display: flex;
  gap: 6px;
  overflow-x: auto;
}

.sheet-tab {
  white-space: nowrap;
  padding: 5px 10px;
  border-radius: 7px;
  border: 1px solid rgba(148, 163, 184, 0.2);
  background: rgba(15, 31, 46, 0.55);
  color: var(--text-muted);
  font-size: 11.5px;
  cursor: pointer;
}

.sheet-tab.active {
  background: rgba(20, 184, 166, 0.24);
  border-color: rgba(45, 212, 191, 0.65);
  color: #f0fdfa;
}

.modal-tools {
  display: flex;
  gap: 6px;
  flex-shrink: 0;
}

.modal-tools button {
  padding: 6px;
  border-radius: 6px;
  border: 1px solid rgba(148, 163, 184, 0.22);
  background: rgba(15, 31, 46, 0.7);
  cursor: pointer;
}

.svg-stage {
  flex: 1;
  overflow: hidden;
  background: #0c1720;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: grab;
}

.svg-stage:active {
  cursor: grabbing;
}

.svg-stage img {
  max-width: 96%;
  max-height: 96%;
  transform-origin: center center;
  transition: transform 0.04s linear;
}
</style>
