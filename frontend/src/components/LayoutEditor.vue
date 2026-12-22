<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { typeIcon } from '../lib/icons.js';
import { typeLabel } from '../lib/ui.js';
import {
  analyzeLayout, clampToBounds, deepClone, findFreeSpot, layoutSvgInner,
  overlapIdSets, rotatedAABB
} from '../lib/layout.js';
import { showToast } from '../stores/toast.js';
import AppIcon from './AppIcon.vue';

const ITEM_DEFAULTS = {
  table_round: { width: 88, height: 88, seats: 4, prefix: 'tr', label: '圆桌' },
  table_square: { width: 76, height: 76, seats: 4, prefix: 'ts', label: '方桌' },
  table_long: { width: 140, height: 60, seats: 6, prefix: 'tl', label: '长桌' },
  chair: { width: 36, height: 36, prefix: 'ch', label: '椅子' }
};
const TYPE_ORDER = ['table_round', 'table_square', 'table_long', 'chair'];
const ROTATE_STEP = 15;

const props = defineProps({
  layout: { type: Object, default: () => ({ width: 640, height: 460, items: [] }) },
  width: { type: Number, default: 0 },
  height: { type: Number, default: 0 },
  grid: { type: Number, default: 10 },
  theme: { type: String, default: 'forest' },
  preserveBaseDeletes: { type: Boolean, default: false },
  newOrigin: { type: String, default: 'added' },
  maxItems: { type: Number, default: 120 },
  interactive: { type: Boolean, default: true },
  ariaLabel: { type: String, default: '桌椅布局编辑画布' }
});
const emit = defineEmits(['change']);

const canvasWidth = Number(props.width || props.layout?.width || 640);
const canvasHeight = Number(props.height || props.layout?.height || 460);
const layoutState = deepClone(props.layout || { width: canvasWidth, height: canvasHeight, items: [] });
layoutState.width = canvasWidth;
layoutState.height = canvasHeight;
layoutState.items = Array.isArray(layoutState.items) ? layoutState.items : [];

const rootEl = ref(null);
const svgEl = ref(null);
const selectedId = ref(null);
const analysis = ref(analyzeLayout(layoutState, canvasWidth, canvasHeight));
let drag = null;
let idSeq = 0;

const tools = TYPE_ORDER.map((type) => ({
  type, label: ITEM_DEFAULTS[type].label, icon: typeIcon(type, 18)
}));

function findItem(id) {
  return layoutState.items.find((item) => item.id === id) || null;
}
const selectedItem = computed(() => selectedId.value ? findItem(selectedId.value) : null);
const selectedLabel = computed(() => selectedItem.value ? typeLabel(selectedItem.value.type) : '');
const deleteDisabled = computed(() => !selectedItem.value || !canDelete(selectedItem.value));
const clearDisabled = computed(() => !selectedId.value);

const statusText = computed(() => {
  void analysis.value;
  const item = selectedItem.value;
  if (item) {
    return '已选中：' + typeLabel(item.type) + ' · 坐标 (' + Math.round(item.x) + ', ' + Math.round(item.y) + ') · ' + Math.round(item.rotation || 0) + '°' + (item.origin === 'base' ? ' · 基准元素' : '');
  }
  if (!layoutState.items.length) return '画布还是空的，从上方工具栏添加第一张桌椅吧';
  return '点击或拖动桌椅以编辑';
});

const warningInfo = computed(() => {
  const { outOfBounds, overlaps, severeOverlaps } = analysis.value;
  const messages = [];
  if (outOfBounds.length) messages.push(outOfBounds.length + ' 个元素超出场地边界');
  if (severeOverlaps.length) messages.push(severeOverlaps.length + ' 组严重重叠（重叠面积 ≥ 50%）');
  if (!severeOverlaps.length && overlaps.length) messages.push(overlaps.length + ' 组重叠提醒（可调整，严重重叠无法提交）');
  return { text: messages.join('；'), danger: Boolean(outOfBounds.length || severeOverlaps.length) };
});

function canDelete(item) {
  if (!item) return false;
  if (props.preserveBaseDeletes && item.origin === 'base') return false;
  return true;
}

function snap(value) {
  if (!(props.grid > 0)) return Math.round(value * 100) / 100;
  return Math.round(value / props.grid) * props.grid;
}

function nextId(type) {
  const prefix = ITEM_DEFAULTS[type]?.prefix || 'el';
  let id = '';
  do { id = prefix + '-' + Date.now().toString(36) + '-' + (++idSeq).toString(36); }
  while (layoutState.items.some((item) => item.id === id));
  return id;
}

function getState() {
  const item = selectedItem.value;
  return {
    layout: deepClone(layoutState),
    counts: {
      tables: layoutState.items.filter((it) => ['table_round', 'table_square', 'table_long'].includes(it.type)).length,
      chairs: layoutState.items.filter((it) => it.type === 'chair').length
    },
    analysis: analysis.value,
    selected: item ? { ...item } : null,
    canDeleteSelected: canDelete(item),
    itemCount: layoutState.items.length
  };
}

function paint() {
  const svg = svgEl.value;
  if (!svg) return;
  const sets = overlapIdSets(analysis.value);
  svg.innerHTML = layoutSvgInner(layoutState, {
    analysis: analysis.value,
    overlapIds: sets.overlapIds,
    severeIds: sets.severeIds,
    interactive: props.interactive,
    selectedId: selectedId.value,
    showGrid: true
  });
}

function refresh(emitChange = true) {
  analysis.value = analyzeLayout(layoutState, canvasWidth, canvasHeight);
  paint();
  if (emitChange) emit('change', getState());
}

function addItem(type) {
  if (!props.interactive) return;
  const defaults = ITEM_DEFAULTS[type];
  if (!defaults) return;
  if (layoutState.items.length >= props.maxItems) {
    showToast('最多可放置 ' + props.maxItems + ' 个桌椅元素，已达到上限。', 'warning');
    return;
  }
  const base = { type, width: defaults.width, height: defaults.height, rotation: 0 };
  if (defaults.seats != null) base.seats = defaults.seats;
  const spot = findFreeSpot(layoutState, base, props.grid);
  const item = { id: nextId(type), ...base, x: spot.x, y: spot.y, origin: props.newOrigin };
  layoutState.items.push(item);
  selectedId.value = item.id;
  refresh();
  if (!spot.free) showToast('场地内没有找到足够空位，新元素已放在中央，请手动移开重叠。', 'warning');
  return item;
}

function deleteSelected() {
  const item = selectedItem.value;
  if (!item) return;
  if (!canDelete(item)) {
    showToast('大厅基准布局中的桌椅不可删除，只能移动、旋转或自行添加新的桌椅。', 'warning');
    return;
  }
  layoutState.items = layoutState.items.filter((it) => it.id !== item.id);
  selectedId.value = null;
  refresh();
}

function clearSelection() {
  if (!selectedId.value) return;
  selectedId.value = null;
  refresh();
}

function rotateSelected(delta) {
  const item = selectedItem.value;
  if (!item) return;
  const rotation = Math.round((((Number(item.rotation || 0) + delta) % 360) + 360) % 360 * 100) / 100;
  const bounded = clampToBounds({ ...item, rotation }, canvasWidth, canvasHeight, props.grid);
  item.rotation = rotation;
  item.x = bounded.x;
  item.y = bounded.y;
  refresh();
}

function eventPoint(event) {
  const svg = svgEl.value;
  if (!svg) return { x: NaN, y: NaN };
  const ctm = svg.getScreenCTM();
  if (!ctm) return { x: NaN, y: NaN };
  const point = svg.createSVGPoint();
  point.x = event.clientX;
  point.y = event.clientY;
  const local = point.matrixTransform(ctm.inverse());
  return { x: local.x, y: local.y };
}

function onPointerDown(event) {
  if (!props.interactive) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  if (drag) return;
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;
  const group = target.closest('[data-item-id]');
  if (!group || !svgEl.value?.contains(group)) {
    if (selectedId.value) { selectedId.value = null; refresh(); }
    return;
  }
  const item = findItem(group.dataset.itemId);
  if (!item) return;
  const isHandle = Boolean(target.closest('[data-role="rotate"]'));
  const point = eventPoint(event);
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
  selectedId.value = item.id;
  if (isHandle) {
    drag = { kind: 'rotate', pointerId: event.pointerId, id: item.id };
  } else {
    drag = {
      kind: 'move', pointerId: event.pointerId, id: item.id,
      offsetX: point.x - Number(item.x), offsetY: point.y - Number(item.y), moved: false
    };
  }
  refresh();
  try { svgEl.value.setPointerCapture(event.pointerId); } catch { /* pointer capture is best-effort */ }
  svgEl.value.focus({ preventScroll: true });
  event.preventDefault();
}

function onPointerMove(event) {
  if (!drag || event.pointerId !== drag.pointerId) return;
  const item = findItem(drag.id);
  if (!item) return;
  const point = eventPoint(event);
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
  let changed = false;
  if (drag.kind === 'move') {
    const nextX = snap(point.x - drag.offsetX);
    const nextY = snap(point.y - drag.offsetY);
    const bounded = clampToBounds({ ...item, x: nextX, y: nextY }, canvasWidth, canvasHeight, props.grid);
    if (bounded.x !== item.x || bounded.y !== item.y) { item.x = bounded.x; item.y = bounded.y; drag.moved = true; changed = true; }
  } else if (drag.kind === 'rotate') {
    let angle = Math.atan2(point.y - Number(item.y), point.x - Number(item.x)) * 180 / Math.PI + 90;
    angle = ((angle % 360) + 360) % 360;
    if (!event.shiftKey) angle = Math.round(angle / ROTATE_STEP) * ROTATE_STEP;
    angle = Math.round((angle % 360) * 100) / 100;
    const bounded = clampToBounds({ ...item, rotation: angle }, canvasWidth, canvasHeight, props.grid);
    if (item.rotation !== angle || bounded.x !== item.x || bounded.y !== item.y) {
      item.rotation = angle; item.x = bounded.x; item.y = bounded.y; changed = true;
    }
  }
  if (changed) refresh();
  event.preventDefault();
}

function onPointerUp(event) {
  if (!drag || event.pointerId !== drag.pointerId) return;
  drag = null;
  try {
    if (svgEl.value?.hasPointerCapture(event.pointerId)) svgEl.value.releasePointerCapture(event.pointerId);
  } catch { /* already released */ }
}

function onLostPointerCapture(event) {
  if (drag && event.pointerId === drag.pointerId) drag = null;
}

function onKeyDown(event) {
  if (!props.interactive) return;
  const item = selectedItem.value;
  if (!item) return;
  const key = event.key;
  if (key === 'Escape') { clearSelection(); event.preventDefault(); return; }
  if (key === 'Delete' || key === 'Backspace') { event.preventDefault(); deleteSelected(); return; }
  if (key === 'r' || key === 'R') { event.preventDefault(); rotateSelected(event.shiftKey ? -ROTATE_STEP : ROTATE_STEP); return; }
  let dx = 0; let dy = 0;
  if (key === 'ArrowLeft') dx = -props.grid;
  else if (key === 'ArrowRight') dx = props.grid;
  else if (key === 'ArrowUp') dy = -props.grid;
  else if (key === 'ArrowDown') dy = props.grid;
  if (!dx && !dy) return;
  event.preventDefault();
  const bounded = clampToBounds({ ...item, x: item.x + dx, y: item.y + dy }, canvasWidth, canvasHeight, props.grid);
  if (bounded.x !== item.x || bounded.y !== item.y) { item.x = bounded.x; item.y = bounded.y; refresh(); }
}

onMounted(() => {
  paint();
  emit('change', getState());
});
onBeforeUnmount(() => { drag = null; });

defineExpose({ getState, addItem, deleteSelected, clearSelection, rotateSelected });
</script>
<template>
  <div ref="rootEl" class="layout-editor">
    <div class="editor-toolbar" role="toolbar" aria-label="布局工具栏">
      <div class="editor-toolbar__group">
        <span class="editor-toolbar__label">添加</span>
        <button v-for="tool in tools" :key="tool.type" type="button" class="tool-btn" :data-add-type="tool.type" :title="'添加' + tool.label" @click="addItem(tool.type)">
          <span class="type-icon-wrap" v-html="tool.icon"></span><span>{{ tool.label }}</span>
        </button>
      </div>
      <div class="editor-toolbar__group editor-toolbar__group--end">
        <button type="button" class="tool-btn tool-btn--quiet" data-editor-action="delete" :title="selectedItem && !canDelete(selectedItem) ? '大厅基准布局中的桌椅不可删除，只能移动或旋转' : '删除选中的自增元素'" :disabled="deleteDisabled" @click="deleteSelected">
          <AppIcon name="trash" :size="17" /><span>删除选中</span>
        </button>
        <button type="button" class="tool-btn tool-btn--quiet" data-editor-action="clear" :disabled="clearDisabled" @click="clearSelection">
          <AppIcon name="x" :size="17" /><span>取消选择</span>
        </button>
      </div>
    </div>
    <div class="editor-statusbar">
      <span class="editor-status" data-editor-status aria-live="polite">{{ statusText }}</span>
      <span class="editor-hint">网格 {{ grid }}px · 旋转 {{ ROTATE_STEP }}° 吸附（Shift 自由旋转）</span>
    </div>
    <div class="editor-warning" :class="{ 'editor-warning--danger': warningInfo.danger }" data-editor-warning role="status" :hidden="!warningInfo.text">
      <AppIcon name="alert" :size="18" /><span>{{ warningInfo.text }}</span>
    </div>
    <div class="editor-stage">
      <svg
        ref="svgEl"
        class="layout-svg"
        :class="['theme-' + theme, { 'is-interactive': interactive }]"
        :viewBox="'0 0 ' + canvasWidth + ' ' + canvasHeight"
        :width="canvasWidth"
        :height="canvasHeight"
        preserveAspectRatio="xMidYMid meet"
        :role="interactive ? 'application' : 'img'"
        :aria-label="ariaLabel"
        :tabindex="interactive ? 0 : undefined"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerUp"
        @lostpointercapture="onLostPointerCapture"
        @keydown="onKeyDown"
      ></svg>
    </div>
    <div class="editor-legend">
      <span class="editor-legend__item"><span class="legend-swatch legend-swatch--base"></span>基准元素（只可移动/旋转）</span>
      <span class="editor-legend__item"><span class="legend-swatch legend-swatch--added"></span>自行添加</span>
      <span class="editor-legend__item"><span class="legend-swatch legend-swatch--overlap"></span>重叠提醒</span>
      <span class="editor-legend__tip">拖动移动 · 拖橙色圆点旋转 · 方向键微调 · R 旋转 · Delete 删除</span>
    </div>
  </div>
</template>
