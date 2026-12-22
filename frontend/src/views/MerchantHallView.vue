<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, onUpdated, ref, watch } from 'vue';
import { api } from '../lib/api.js';
import { fmtDateTime } from '../lib/ui.js';
import { analyzeLayout, countLayout, deepClone } from '../lib/layout.js';
import { showToast } from '../stores/toast.js';
import AppIcon from '../components/AppIcon.vue';
import EmptyState from '../components/EmptyState.vue';
import LayoutEditor from '../components/LayoutEditor.vue';
import LoadingBlock from '../components/LoadingBlock.vue';
import NoticeBox from '../components/NoticeBox.vue';
import PageHeading from '../components/PageHeading.vue';

const loading = ref(true);
const loadError = ref('');
const hall = ref(null);
const savedLayout = ref(null);
const editorKey = ref(0);
const editorRef = ref(null);
const editorMount = ref(null);
const editorState = ref(null);
const tableInput = ref('');
const chairInput = ref('');
const saving = ref(false);
const saveError = ref('');
const locked = ref(false);
let disposed = false;

const counts = computed(() => editorState.value?.counts || { tables: 0, chairs: 0 });
const analysis = computed(() => editorState.value?.analysis || { outOfBounds: [], overlaps: [], severeOverlaps: [] });
const stocks = computed(() => {
  const t = Number(tableInput.value);
  const c = Number(chairInput.value);
  return { t, c, valid: Number.isInteger(t) && Number.isInteger(c) && t >= 0 && t <= 100 && c >= 0 && c <= 200 };
});
const canvasWidth = computed(() => Number(hall.value?.width) || 0);
const canvasHeight = computed(() => Number(hall.value?.height) || 0);
const outCount = computed(() => (analysis.value.outOfBounds || []).length);
const severeCount = computed(() => (analysis.value.severeOverlaps || []).length);
const lightCount = computed(() => (analysis.value.overlaps || []).length - severeCount.value);
const tableOver = computed(() => stocks.value.t < counts.value.tables);
const chairOver = computed(() => stocks.value.c < counts.value.chairs);
const tableStockDisplay = computed(() => (Number.isFinite(stocks.value.t) ? stocks.value.t : '—'));
const chairStockDisplay = computed(() => (Number.isFinite(stocks.value.c) ? stocks.value.c : '—'));
const stockOk = computed(() => stocks.value.valid && counts.value.tables <= stocks.value.t && counts.value.chairs <= stocks.value.c);
const geometryOk = computed(() => outCount.value === 0 && severeCount.value === 0);
const canSave = computed(() => geometryOk.value && stockOk.value);
const stockText = computed(() => {
  if (stockOk.value) return '桌椅数量未超过库存：' + counts.value.tables + ' 桌 / ' + counts.value.chairs + ' 椅';
  if (stocks.value.valid) return '当前布局需要 ' + counts.value.tables + ' 桌、' + counts.value.chairs + ' 椅，已超过库存';
  return '库存必须填写允许范围内的整数';
});
const feedbackText = computed(() => {
  if (locked.value) return '';
  if (saveError.value) return saveError.value;
  if (!canSave.value) {
    return !geometryOk.value
      ? '请先移回越界或严重重叠的元素，再保存基准布局。'
      : '请先调高库存，或减少桌椅数量后再保存。';
  }
  return '';
});

function onEditorChange(nextState) {
  editorState.value = nextState;
  saveError.value = '';
}

watch([tableInput, chairInput], () => {
  saveError.value = '';
  locked.value = false;
});

async function resetLayout() {
  if (!hall.value || !savedLayout.value) return;
  tableInput.value = Number(hall.value.hall_table_stock);
  chairInput.value = Number(hall.value.hall_chair_stock);
  saveError.value = '';
  locked.value = false;
  const layout = deepClone(savedLayout.value);
  editorState.value = {
    layout: deepClone(layout),
    counts: countLayout(layout),
    analysis: analyzeLayout(layout, canvasWidth.value, canvasHeight.value)
  };
  // LayoutEditor copies its layout prop once on setup；重挂载即可丢弃未保存的改动与选中状态。
  editorKey.value += 1;
  showToast('已恢复到上次保存的基准布局和库存。', 'info');
}

async function saveLayout() {
  if (!editorState.value || saving.value) return;
  const s = stocks.value;
  if (!s.valid) { saveError.value = '库存必须是 0–100 的桌子和 0–200 的椅子整数。'; return; }
  const current = editorState.value;
  if ((current.analysis.outOfBounds || []).length || (current.analysis.severeOverlaps || []).length) {
    saveError.value = '布局仍有越界或严重重叠，请先调整。';
    return;
  }
  if (current.counts.tables > s.t || current.counts.chairs > s.c) {
    saveError.value = '桌椅数量超过库存，请先调整库存或删除部分元素。';
    return;
  }
  saving.value = true;
  locked.value = true;
  saveError.value = '';
  try {
    const updated = await api('/api/merchant/hall/layout', {
      method: 'PUT',
      body: { layout: current.layout, hall_table_stock: s.t, hall_chair_stock: s.c }
    });
    if (disposed) return;
    hall.value = updated;
    savedLayout.value = deepClone(updated.layout);
    tableInput.value = Number(updated.hall_table_stock);
    chairInput.value = Number(updated.hall_chair_stock);
    locked.value = false;
    saveError.value = '';
    showToast('大厅基准布局与库存已保存，新的游客预约将使用这份起点。', 'success', 5200);
  } catch (err) {
    if (disposed) return;
    locked.value = false;
    saveError.value = err.message || '保存失败，请稍后重试。';
    showToast(err.message || '保存失败，请稍后重试。', 'error', 6000);
  } finally {
    if (!disposed) saving.value = false;
  }
}

/*
 * 商家端可以删除基准元素，LayoutEditor 的旧图例文案却是“只可移动/旋转”。
 * 旧页面同样在挂载后把该图例改成“基准元素（可自由编辑）”；这里保持相同的文案。
 */
function syncLegend() {
  const label = editorMount.value?.querySelector('.legend-swatch--base')?.parentElement;
  const tail = label?.lastChild;
  if (tail && tail.nodeType === 3 && tail.textContent !== '基准元素（可自由编辑）') {
    tail.textContent = '基准元素（可自由编辑）';
  }
}
onUpdated(syncLegend);

async function load() {
  loading.value = true;
  loadError.value = '';
  try {
    const data = await api('/api/hall/layout');
    if (disposed) return;
    hall.value = data;
    savedLayout.value = deepClone(data.layout);
    tableInput.value = Number(data.hall_table_stock);
    chairInput.value = Number(data.hall_chair_stock);
    saveError.value = '';
    locked.value = false;
    saving.value = false;
    const layout = deepClone(data.layout);
    editorState.value = { layout, counts: countLayout(layout), analysis: analyzeLayout(layout, Number(data.width), Number(data.height)) };
    editorKey.value += 1;
  } catch (err) {
    if (disposed) return;
    loadError.value = err.message || '请稍后再试';
  } finally {
    if (!disposed) loading.value = false;
  }
}

onMounted(load);
onBeforeUnmount(() => { disposed = true; });
</script>
<template>
  <div v-if="loading" class="page">
    <LoadingBlock text="正在读取大厅基准布局…" />
  </div>

  <div v-else-if="loadError" class="page">
    <EmptyState icon-name="alert" title="大厅基准布局没有加载出来" :text="loadError">
      <button type="button" class="btn btn--primary" data-retry-hall-layout @click="load"><AppIcon name="refresh" :size="17" />重新加载</button>
    </EmptyState>
  </div>

  <div v-else-if="hall && savedLayout" class="page page--wide">
    <PageHeading
      eyebrow="HALL BASE LAYOUT"
      title="大厅基准布局"
      lead="这份布局是每次游客大厅预约的起稿。游客会在副本上拖动、旋转和自行添加桌椅，提交心仪摆放偏好；你在这里维护起点和库存。"
    >
      <template #actions>
        <RouterLink class="btn btn--ghost" to="/merchant"><AppIcon name="arrowLeft" :size="17" />返回工作台</RouterLink>
      </template>
    </PageHeading>

    <NoticeBox
      tone="info"
      title="保存后立即影响新的大厅预约"
      text="修改基准布局或库存不会改动已经提交的预约快照。游客不能删除基准元素，只能移动、旋转或自行添加。若降低库存，请确保不低于其他待确认预约同时段的占用。"
    />

    <div class="booking-shell" style="margin-top:18px;">
      <div class="booking-main">
        <div class="card card--pad">
          <div class="section-title-sm"><AppIcon name="layout" :size="19" /> 编辑可用的桌椅起点</div>
          <p class="help-text">从工具栏添加圆桌、方桌、长桌或椅子；拖动元素移动（10px 网格吸附；方向键微调），拖圆点旋转（15° 吸附，按住 Shift 自由旋转），Delete 可删除选中的元素。此页面可删除任意元素，保存后所有元素都会成为新的基准元素。</p>
        </div>

        <div id="merchant-hall-editor-mount" ref="editorMount" class="mt-2">
          <LayoutEditor
            :key="editorKey"
            ref="editorRef"
            :layout="savedLayout"
            :width="canvasWidth"
            :height="canvasHeight"
            theme="hall"
            :grid="10"
            :preserve-base-deletes="false"
            new-origin="base"
            :max-items="120"
            aria-label="大厅基准布局编辑画布"
            @change="onEditorChange"
          />
        </div>

        <div class="card card--pad mt-2">
          <div class="section-title-sm"><AppIcon name="info" :size="19" /> 使用时会发生什么</div>
          <div class="detail-grid mt-2">
            <div><strong>游客编辑器</strong><p class="help-text">自动复制此基准布局，基准元素锁定不可删除；游客可添加自己的桌椅。库存与桌椅数量会在后端强制校验。</p></div>
            <div><strong>工作人员摆放单</strong><p class="help-text">你确认大厅预约后生成，包含该预约的布局快照、桌椅数量与备注。</p></div>
          </div>
        </div>
      </div>

      <aside class="booking-summary">
        <div class="summary-card">
          <div class="summary-title"><AppIcon name="chart" :size="18" /> 库存与校验</div>
          <div class="stock-boxes">
            <div class="stock-box" id="hall-stock-table-box" :class="{ 'is-over': tableOver }">
              <div class="stock-box__label">桌子库存</div>
              <div class="stock-box__value"><span id="hall-used-tables">{{ counts.tables }}</span><small> / <span id="hall-stock-tables">{{ tableStockDisplay }}</span> 张</small></div>
            </div>
            <div class="stock-box" id="hall-stock-chair-box" :class="{ 'is-over': chairOver }">
              <div class="stock-box__label">椅子库存</div>
              <div class="stock-box__value"><span id="hall-used-chairs">{{ counts.chairs }}</span><small> / <span id="hall-stock-chairs">{{ chairStockDisplay }}</span> 把</small></div>
            </div>
          </div>
          <div class="form-grid mt-2">
            <label class="field">
              <span class="field__label">可用桌子库存</span>
              <input id="hall-stock-table-input" v-model="tableInput" class="input input--sm" type="number" min="0" max="100" step="1">
              <span class="field__hint">0–100 张</span>
            </label>
            <label class="field">
              <span class="field__label">可用椅子库存</span>
              <input id="hall-stock-chair-input" v-model="chairInput" class="input input--sm" type="number" min="0" max="200" step="1">
              <span class="field__hint">0–200 把</span>
            </label>
          </div>
          <div id="hall-layout-checklist" class="checklist mt-2">
            <li :class="outCount === 0 ? 'is-ok' : 'is-bad'">
              <AppIcon :name="outCount === 0 ? 'check' : 'alert'" :size="16" />{{ outCount === 0 ? '所有元素都在场地边界内' : outCount + ' 个元素超出场地边界，无法保存' }}
            </li>
            <li :class="severeCount === 0 ? 'is-ok' : 'is-bad'">
              <AppIcon :name="severeCount === 0 ? 'check' : 'alert'" :size="16" />{{ severeCount === 0 ? '没有严重重叠的元素' : severeCount + ' 组元素严重重叠（≥ 50%），无法保存' }}
            </li>
            <li v-if="lightCount > 0" class="is-warn">
              <AppIcon name="alert" :size="16" />{{ lightCount }} 组轻微重叠提醒（可保存，但建议留出间隔）
            </li>
            <li :class="stockOk ? 'is-ok' : 'is-bad'">
              <AppIcon :name="stockOk ? 'check' : 'alert'" :size="16" />{{ stockText }}
            </li>
          </div>
          <p class="help-text" id="hall-layout-time-info">营业时间 {{ hall.open_time }}–{{ hall.close_time }} · 场地 {{ hall.width }} × {{ hall.height }}</p>
          <p class="help-text" id="hall-layout-updated">上次保存：{{ fmtDateTime(hall.updated_at) }}</p>
          <div id="hall-layout-feedback" aria-live="polite">
            <div v-if="feedbackText" class="form-error" role="alert"><AppIcon name="alert" :size="18" /><span>{{ feedbackText }}</span></div>
          </div>
          <div class="summary-actions">
            <button type="button" class="btn btn--primary btn--block" id="save-hall-layout" :disabled="!canSave || saving" :aria-busy="saving ? 'true' : undefined" :title="canSave ? '' : '请先处理清单中标红的问题'" @click="saveLayout">
              <span v-if="saving" class="spinner spinner--sm" aria-hidden="true"></span><AppIcon v-else name="check" :size="17" />{{ saving ? '处理中…' : '保存基准布局与库存' }}
            </button>
            <button type="button" class="btn btn--ghost btn--block" id="reset-hall-layout" @click="resetLayout"><AppIcon name="refresh" :size="17" />恢复到上次保存</button>
          </div>
          <p class="help-text">“恢复到上次保存”只会撤销本次尚未保存的改动。</p>
        </div>
      </aside>
    </div>
  </div>
</template>
