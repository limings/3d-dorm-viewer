<script setup lang="ts">
import { X, Crosshair } from 'lucide-vue-next';
import { ENTRANCE_CATEGORY_META, useViewerStore } from '../stores/viewerStore';
import type { ResolvedDevice } from '../types/building';

const emit = defineEmits<{
  (e: 'focus-device', dev: ResolvedDevice): void;
}>();

const store = useViewerStore();
</script>

<template>
  <section v-if="store.selected" class="inspector glass-panel">
    <div class="ins-head">
      <div class="ins-title">
        <template v-if="store.selected.kind === 'room'">
          <span class="ins-tag">空间房间</span>
          <strong>{{ store.selected.data.code }} · {{ store.selected.data.type }}</strong>
        </template>
        <template v-else-if="store.selected.kind === 'entrance'">
          <span class="ins-tag" :style="{ background: ENTRANCE_CATEGORY_META[store.selected.data.category].color }">
            进出口
          </span>
          <strong>{{ store.selected.data.label }}</strong>
        </template>
        <template v-else-if="store.selected.kind === 'device'">
          <span
            class="ins-tag"
            :style="{ background: store.manifest?.systems[store.selected.data.system]?.color || '#38bdf8' }"
          >
            {{ store.manifest?.systems[store.selected.data.system]?.short }}
          </span>
          <strong>{{ store.selected.data.type }}</strong>
        </template>
        <template v-else-if="store.selected.kind === 'riser'">
          <span class="ins-tag" style="background: #6366f1">弱电竖井</span>
          <strong>{{ store.selected.data.name }}</strong>
        </template>
      </div>
      <button class="close-btn" @click="store.selected = null"><X :size="15" /></button>
    </div>

    <div class="ins-body">
      <template v-if="store.selected.kind === 'room'">
        <div class="kv-grid">
          <div><span>所属楼层</span><b>{{ store.selected.data.floorCode }} ({{ store.selected.data.floorName }})</b></div>
          <div><span>楼栋分区</span><b>{{ store.selected.data.zone }}</b></div>
          <div><span>拟合面积</span><b>{{ store.selected.data.area ? store.selected.data.area + ' m²' : '开放区域' }}</b></div>
          <div><span>建筑标高</span><b>{{ store.selected.data.z.toFixed(2) }} m</b></div>
          <div><span>房内布线</span><b>{{ store.selected.routeCount }} 条干支线</b></div>
          <div><span>大样投影</span><b>{{ store.selected.data.hasProjectedWiring ? '已匹配户内走线' : '无' }}</b></div>
        </div>
        <div v-if="store.selected.devicesInside.length" class="sub-list">
          <div class="sub-title">房间内智能化设备 ({{ store.selected.devicesInside.length }})</div>
          <button
            v-for="d in store.selected.devicesInside"
            :key="d.uid"
            class="sub-item"
            @click="emit('focus-device', d)"
          >
            <span class="dot" :style="{ background: store.manifest?.systems[d.system]?.color }" />
            <span>{{ d.type }}</span>
            <Crosshair :size="12" class="ml-auto" />
          </button>
        </div>
      </template>

      <template v-else-if="store.selected.kind === 'entrance'">
        <div class="kv-grid">
          <div><span>进出口类别</span><b>{{ ENTRANCE_CATEGORY_META[store.selected.data.category].label }}</b></div>
          <div><span>所属楼层</span><b>{{ store.selected.data.floorCode }}</b></div>
          <div><span>原图图号</span><b>{{ store.selected.data.sheet }}</b></div>
          <div><span>CAD 布局</span><b>{{ store.selected.data.layout }}</b></div>
          <div><span>CAD 图层</span><b>{{ store.selected.data.layer }}</b></div>
          <div><span>CAD 句柄</span><code>{{ store.selected.data.id }}</code></div>
        </div>
      </template>

      <template v-else-if="store.selected.kind === 'device'">
        <div class="kv-grid">
          <div><span>所属专业</span><b>{{ store.manifest?.systems[store.selected.data.system]?.name }}</b></div>
          <div><span>所属楼层</span><b>{{ store.selected.data.floorCode }} (H={{ store.selected.data.worldZ.toFixed(2) }}m)</b></div>
          <div><span>原图图号</span><b>{{ store.selected.data.sheet }}</b></div>
          <div><span>CAD 图层</span><b>{{ store.selected.data.layer }}</b></div>
          <div><span>图块名称</span><code>{{ store.selected.data.block }}</code></div>
          <div><span>CAD 句柄</span><code>{{ store.selected.data.id }}</code></div>
        </div>
      </template>

      <template v-else-if="store.selected.kind === 'riser'">
        <div class="kv-grid">
          <div><span>竖井编号</span><code>{{ store.selected.data.id }}</code></div>
          <div><span>贯通标高</span><b>{{ store.selected.data.zMin }}m ~ {{ store.selected.data.zMax }}m</b></div>
          <div><span>覆盖楼层</span><b>{{ store.selected.data.floors.length }} 层</b></div>
          <div><span>CAD 依据</span><b>{{ store.selected.data.sources.join(' / ') }}</b></div>
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.inspector {
  position: fixed;
  right: 136px;
  bottom: 48px;
  width: 310px;
  z-index: 26;
  border-radius: 12px;
  overflow: hidden;
}

.ins-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 9px 11px;
  background: rgba(8, 20, 32, 0.72);
  border-bottom: 1px solid rgba(148, 163, 184, 0.14);
}

.ins-title {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 13px;
}

.ins-tag {
  font-size: 10px;
  font-weight: 700;
  color: #06131a;
  background: #2dd4bf;
  padding: 2px 6px;
  border-radius: 4px;
}

.close-btn {
  background: transparent;
  border: none;
  color: var(--text-muted);
  cursor: pointer;
  padding: 2px;
}

.close-btn:hover {
  color: var(--text);
}

.ins-body {
  padding: 10px 12px;
}

.kv-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px 10px;
  font-size: 11.5px;
}

.kv-grid div {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.kv-grid span {
  font-size: 10px;
  color: var(--text-muted);
}

.kv-grid b,
.kv-grid code {
  font-size: 11.5px;
  color: var(--text);
  word-break: break-all;
}

.kv-grid code {
  color: #7dd3fc;
  font-family: ui-monospace, Consolas, monospace;
}

.sub-list {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid rgba(148, 163, 184, 0.14);
  max-height: 140px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.sub-title {
  font-size: 10.5px;
  color: var(--text-muted);
  margin-bottom: 2px;
}

.sub-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 7px;
  border-radius: 6px;
  border: 1px solid rgba(148, 163, 184, 0.14);
  background: rgba(15, 31, 46, 0.55);
  font-size: 11.5px;
  cursor: pointer;
}

.sub-item:hover {
  border-color: #38bdf8;
}

.dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
}

.ml-auto {
  margin-left: auto;
  color: var(--text-muted);
}
</style>
