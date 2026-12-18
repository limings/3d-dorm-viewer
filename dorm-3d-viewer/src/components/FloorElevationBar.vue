<script setup lang="ts">
import { computed } from 'vue';
import { useViewerStore } from '../stores/viewerStore';

const store = useViewerStore();

const levelsTopDown = computed(() => {
  if (!store.manifest) return [];
  return [...store.manifest.levels].sort((a, b) => b.floor - a.floor);
});

function formatElev(z: number) {
  if (Math.abs(z) < 0.001) return '±0.00m';
  return `${z > 0 ? '+' : ''}${z.toFixed(2)}m`;
}
</script>

<template>
  <aside class="elev-bar glass-panel" aria-label="楼层标高导航">
    <div class="elev-head">
      <span>楼层标高</span>
      <button v-if="store.activeFloor !== null" class="all-btn" @click="store.selectFloor(null)">整栋</button>
    </div>
    <div class="elev-list">
      <button
        v-for="lv in levelsTopDown"
        :key="lv.floor"
        class="elev-item"
        :class="{ active: store.activeFloor === lv.floor }"
        :title="`${lv.name} (${formatElev(lv.z)}) · ${lv.roomCount}空间 · ${lv.deviceCount}设备`"
        @click="store.selectFloor(store.activeFloor === lv.floor ? null : lv.floor)"
      >
        <span class="elev-code">{{ lv.code }}</span>
        <span class="elev-z">{{ formatElev(lv.z) }}</span>
      </button>
    </div>
  </aside>
</template>

<style scoped>
.elev-bar {
  position: fixed;
  top: 76px;
  right: 12px;
  z-index: 25;
  width: 112px;
  border-radius: 11px;
  padding: 8px 7px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.elev-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11px;
  color: var(--text-muted);
  padding: 0 3px 4px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.14);
}

.all-btn {
  border: 1px solid rgba(45, 212, 191, 0.45);
  background: rgba(20, 184, 166, 0.16);
  color: #99f6e4;
  border-radius: 4px;
  font-size: 10px;
  padding: 1px 5px;
  cursor: pointer;
}

.elev-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.elev-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 5px 7px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: rgba(15, 31, 46, 0.48);
  cursor: pointer;
  transition: all 0.14s;
}

.elev-item:hover {
  background: var(--panel-hover);
  border-color: rgba(56, 189, 248, 0.35);
}

.elev-item.active {
  background: linear-gradient(90deg, rgba(20, 184, 166, 0.35), rgba(56, 189, 248, 0.25));
  border-color: rgba(45, 212, 191, 0.7);
}

.elev-code {
  font-size: 12px;
  font-weight: 700;
  color: var(--text);
}

.elev-z {
  font-size: 10px;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.elev-item.active .elev-z {
  color: #ccfbf1;
}
</style>
