<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { api, downloadWithAuth } from '../lib/api.js';
import { AREA_LABEL, fmtDate, fmtDateFull, fmtDateTime, fmtTimeRange } from '../lib/ui.js';
import { analyzeLayout, countLayout } from '../lib/layout.js';
import { auth } from '../stores/auth.js';
import { showToast } from '../stores/toast.js';
import { confirmDialog } from '../stores/confirm.js';
import AppIcon from '../components/AppIcon.vue';
import AppModal from '../components/AppModal.vue';
import EmptyState from '../components/EmptyState.vue';
import LayoutPreview from '../components/LayoutPreview.vue';
import LoadingBlock from '../components/LoadingBlock.vue';
import NoticeBox from '../components/NoticeBox.vue';
import PageHeading from '../components/PageHeading.vue';
import StatCard from '../components/StatCard.vue';
import StatusBadge from '../components/StatusBadge.vue';

const STATUS_OPTIONS = [
  ['', '全部状态'], ['pending_merchant', '待确认'], ['needs_adjust', '需游客调整'], ['confirmed', '已确认'],
  ['completed', '已完成'], ['rejected', '已拒绝'], ['cancelled', '已取消'], ['draft', '草稿']
];
const ACTION_CONFLICT_CODES = ['hall_stock_conflict', 'room_time_conflict', 'hall_table_stock_exceeded', 'hall_chair_stock_exceeded'];

const loading = ref(true);
const loadError = ref('');
const reservations = ref([]);
const orders = ref([]);
let disposed = false;

const filters = reactive({ status: '', area: '', keyword: '' });

function areaTitle(res) { return res.area_type === 'hall' ? '大厅 · 心仪摆放偏好' : (res.room_name || '包厢预约'); }
function themeFor(res) { return res.area_type === 'hall' ? 'hall' : (res.room_theme || 'forest'); }
function layoutOf(res) { return res.layout || res.layout_json || { width: 0, height: 0, items: [] }; }

const today = computed(() => fmtDateFull(new Date()));
const pendingCount = computed(() => reservations.value.filter((r) => r.status === 'pending_merchant').length);
const needsCount = computed(() => reservations.value.filter((r) => r.status === 'needs_adjust').length);
const confirmedCount = computed(() => reservations.value.filter((r) => r.status === 'confirmed').length);
const readyCount = computed(() => orders.value.filter((o) => o.status === 'ready').length);

const filteredReservations = computed(() => {
  const k = filters.keyword.trim().toLowerCase();
  return reservations.value.filter((r) => {
    if (filters.status && r.status !== filters.status) return false;
    if (filters.area && r.area_type !== filters.area) return false;
    if (k) {
      const hay = [r.id, r.username, r.room_name, r.template_name, r.note, r.merchant_note, r.status].filter(Boolean).join(' ').toLowerCase();
      if (!hay.includes(k)) return false;
    }
    return true;
  });
});

function resetFilters() { filters.status = ''; filters.area = ''; filters.keyword = ''; }

/* ---------- 布局快照弹窗 ---------- */
const snapshot = reactive({ open: false, res: null });
const snapshotCloseBtn = ref(null);
const snapshotLayout = computed(() => (snapshot.res ? layoutOf(snapshot.res) : { width: 0, height: 0, items: [] }));
const snapshotCounts = computed(() => countLayout(snapshotLayout.value));
const snapshotAnalysis = computed(() => analyzeLayout(snapshotLayout.value, snapshotLayout.value.width, snapshotLayout.value.height));
const snapshotIssues = computed(() => {
  const a = snapshotAnalysis.value;
  const issues = [];
  if (a.outOfBounds.length) issues.push(a.outOfBounds.length + ' 个元素越界');
  if (a.severeOverlaps.length) issues.push(a.severeOverlaps.length + ' 组严重重叠');
  else if (a.overlaps.length) issues.push(a.overlaps.length + ' 组轻微重叠');
  return issues;
});
const snapshotTitle = computed(() => (snapshot.res ? '布局快照 · ' + areaTitle(snapshot.res) + ' #' + snapshot.res.id : '布局快照'));

function openSnapshot(res) { snapshot.res = res; snapshot.open = true; }
watch(() => snapshot.open, async (open) => {
  if (!open) return;
  await nextTick();
  await nextTick();
  snapshotCloseBtn.value?.focus();
});

/* ---------- 预约状态操作弹窗 ---------- */
const actionModal = reactive({ open: false, res: null, target: '', note: '', error: '', busy: false });
const noteInput = ref(null);
const actionIsConfirm = computed(() => actionModal.target === 'confirmed');
const actionIsAdjust = computed(() => actionModal.target === 'needs_adjust');
const actionTitle = computed(() => (actionIsConfirm.value ? '确认预约并生成摆放单' : actionIsAdjust.value ? '要求游客调整' : '拒绝这条预约'));
const actionIntro = computed(() => {
  const res = actionModal.res;
  if (!res) return '';
  if (actionIsConfirm.value) return '确认后预约 #' + res.id + ' 的时段将被占用，系统会生成“工作人员摆放单”。可附一句到店提醒（选填）。';
  if (actionIsAdjust.value) return '预约 #' + res.id + ' 会变为“需调整”。请写清要游客改什么（必填），游客修改并重新提交后会再回到待确认。';
  return '预约 #' + res.id + ' 会变为“已拒绝”。拒绝原因会显示给游客（选填）。';
});
const actionPlaceholder = computed(() => (actionIsConfirm.value
  ? '例如：请提前 10 分钟到店，桌游区员工会协助按图摆放。'
  : actionIsAdjust.value
    ? '例如：请将圆桌向左移动一些，并与椅子保持间隔；或把时段改到 18:00 之后。'
    : '例如：该时段大厅已被其他团体使用，请改选其他时段。'));
const actionSubmitLabel = computed(() => (actionIsConfirm.value ? '确认预约并生成摆放单' : actionIsAdjust.value ? '发送调整要求' : '确认拒绝'));
const actionSubmitClass = computed(() => (actionIsAdjust.value || actionIsConfirm.value ? 'btn--primary' : 'btn--danger'));

function openStatusModal(res, target) {
  Object.assign(actionModal, { open: true, res, target, note: '', error: '', busy: false });
}
watch(() => actionModal.open, async (open) => {
  if (!open) return;
  await nextTick();
  await nextTick();
  noteInput.value?.focus();
});

async function submitAction() {
  const res = actionModal.res;
  const target = actionModal.target;
  if (!res || !target || actionModal.busy) return;
  const note = actionModal.note.trim();
  if (actionIsAdjust.value && !note) {
    actionModal.error = '请填写需要游客调整的具体内容，方便游客修改后重新提交。';
    noteInput.value?.focus();
    return;
  }
  actionModal.busy = true;
  actionModal.error = '';
  try {
    await api('/api/merchant/reservations/' + res.id + '/status', { method: 'PATCH', body: { status: target, note } });
    if (disposed) return;
    actionModal.open = false;
    showToast(actionIsConfirm.value ? '已确认预约，工作人员摆放单已生成。' : actionIsAdjust.value ? '已发送调整要求，等待游客修改。' : '已拒绝该预约。', 'success');
    await reloadData();
  } catch (err) {
    if (disposed) return;
    actionModal.busy = false;
    actionModal.error = err.message || '操作没有完成，请稍后重试。';
    if (ACTION_CONFLICT_CODES.includes(err.code)) showToast(err.message, 'error', 6000);
  }
}

/* ---------- 错误提示弹窗 ---------- */
const errorDialog = reactive({ open: false, title: '', message: '' });
function showError(title, message) { errorDialog.title = title; errorDialog.message = message; errorDialog.open = true; }

/* ---------- 预约操作 ---------- */
const completedBusyId = ref(null);
async function completeReservation(res) {
  if (completedBusyId.value === res.id) return;
  const ok = await confirmDialog({
    title: '登记为已完成？',
    message: '预约 #' + res.id + '（' + areaTitle(res) + '）将变为“已完成”。完成仅用于记录历史，不会释放已确认的时段。',
    confirmLabel: '确认已完成',
    cancelLabel: '取消'
  });
  if (!ok || disposed) return;
  completedBusyId.value = res.id;
  try {
    await api('/api/merchant/reservations/' + res.id + '/status', { method: 'PATCH', body: { status: 'completed', note: '' } });
    if (disposed) return;
    showToast('已登记为完成。', 'success');
    await reloadData();
  } catch (err) {
    if (disposed) return;
    showError('无法登记完成', err.message || '请稍后重试。');
  } finally {
    if (completedBusyId.value === res.id) completedBusyId.value = null;
  }
}

function onResAction(res, action) {
  if (action === 'view') { openSnapshot(res); return; }
  if (action === 'completed') { completeReservation(res); return; }
  if (action === 'confirmed' || action === 'needs_adjust' || action === 'rejected') openStatusModal(res, action);
}

/* ---------- 工作人员摆放单 ---------- */
const exportingId = ref(null);
const printingId = ref(null);

async function exportOrder(order) {
  if (exportingId.value === order.id) return;
  exportingId.value = order.id;
  try {
    const name = await downloadWithAuth('/api/merchant/layout-orders/' + order.id + '/export', 'layout-order-' + order.id + '.json');
    if (disposed) return;
    showToast('已导出摆放单 JSON：' + name, 'success');
  } catch (err) {
    if (disposed) return;
    showError('导出失败', err.message || '请稍后重试。');
  } finally {
    if (exportingId.value === order.id) exportingId.value = null;
  }
}

async function markPrinted(order) {
  if (printingId.value === order.id) return;
  const ok = await confirmDialog({
    title: '登记摆放单已打印？',
    message: '登记后摆放单状态会变为“已打印”，并记录当前时间。你仍然可以再次打开打印视图。',
    confirmLabel: '登记已打印',
    cancelLabel: '取消'
  });
  if (!ok || disposed) return;
  printingId.value = order.id;
  try {
    await api('/api/merchant/layout-orders/' + order.id + '/printed', { method: 'POST' });
    if (disposed) return;
    showToast('已登记为已打印。', 'success');
    await reloadData();
  } catch (err) {
    if (disposed) return;
    showError('登记打印失败', err.message || '请稍后重试。');
  } finally {
    if (printingId.value === order.id) printingId.value = null;
  }
}

/* ---------- 加载数据 ---------- */
async function fetchDashboard() {
  const [reservationList, orderList] = await Promise.all([
    api('/api/merchant/reservations'),
    api('/api/merchant/layout-orders')
  ]);
  return {
    reservations: Array.isArray(reservationList) ? reservationList : [],
    orders: Array.isArray(orderList) ? orderList : []
  };
}

async function load() {
  loading.value = true;
  loadError.value = '';
  try {
    const result = await fetchDashboard();
    if (disposed) return;
    reservations.value = result.reservations;
    orders.value = result.orders;
  } catch (err) {
    if (disposed) return;
    loadError.value = err.message || '请稍后再试';
  } finally {
    if (!disposed) loading.value = false;
  }
}

async function reloadData() {
  try {
    const result = await fetchDashboard();
    if (disposed) return;
    reservations.value = result.reservations;
    orders.value = result.orders;
  } catch (err) {
    if (disposed) return;
    showToast('列表刷新失败：' + (err.message || '请稍后重试'), 'error', 6000);
  }
}

onMounted(load);
onBeforeUnmount(() => { disposed = true; });
</script>
<template>
  <div v-if="loading" class="page">
    <LoadingBlock text="正在读取预约工作台…" />
  </div>

  <div v-else-if="loadError" class="page">
    <EmptyState icon-name="alert" title="工作台没有加载出来" :text="loadError">
      <button type="button" class="btn btn--primary" data-retry-dashboard @click="load"><AppIcon name="refresh" :size="17" />重新加载</button>
    </EmptyState>
  </div>

  <div v-else class="page page--wide">
    <PageHeading
      eyebrow="MERCHANT WORKBENCH"
      title="商家工作台"
      lead="跟进每一份大厅摆放偏好与包厢预约：确认会生成工作人员摆放单，要求调整时请写清需要游客修改的内容。"
    >
      <template #actions>
        <RouterLink class="btn btn--soft" to="/merchant/hall"><AppIcon name="layout" :size="17" />大厅布局</RouterLink>
        <RouterLink class="btn btn--primary" to="/merchant/templates/new"><AppIcon name="plus" :size="17" />新建模板</RouterLink>
      </template>
    </PageHeading>

    <div class="dashboard-banner">
      <div>
        <span class="eyebrow">{{ auth.user?.username }} · 今日工作台</span>
        <h2>把每一场落座安排妥当</h2>
        <p class="muted">下面只显示当前场景内的预约。确认前系统会再次检查大厅库存与包厢时段，避免超订。</p>
      </div>
      <div class="dashboard-banner__date"><AppIcon name="calendar" :size="16" /> {{ today }}</div>
    </div>

    <div class="stat-grid" id="merchant-stats">
      <StatCard label="待商家确认" :value="pendingCount" hint="确认后自动生成工作人员摆放单" icon-name="clock" />
      <StatCard label="需游客调整" :value="needsCount" hint="游客修改并重新提交后回到待确认" icon-name="edit" />
      <StatCard label="已确认预约" :value="confirmedCount" hint="等游客到店后可登记完成" icon-name="check" />
      <StatCard label="待打印摆放单" :value="readyCount" hint="ready 状态的摆放单可供打印" icon-name="printer" />
    </div>

    <div id="merchant-todo">
      <NoticeBox v-if="pendingCount || needsCount" tone="wait" title="待处理提醒" :text="'当前有 ' + pendingCount + ' 条待确认预约、' + needsCount + ' 条需游客调整。请优先查看待确认预约的布局快照与备注。'" />
      <NoticeBox v-else tone="success" title="目前没有积压的预约" text="新的游客预约提交后会出现在下方列表中；你也可以继续维护大厅布局与包厢模板。" />
    </div>

    <section class="section">
      <div class="section__head">
        <div>
          <h2 class="section__title">预约列表</h2>
          <p class="section__lead">查看游客提交的布局快照，并在此确认、拒绝或要求调整。</p>
        </div>
        <span class="muted small" id="merchant-res-count">显示 {{ filteredReservations.length }} / 共 {{ reservations.length }} 条预约</span>
      </div>
      <div class="filter-bar">
        <label class="field">
          <span class="field__label">状态</span>
          <select class="input input--sm" id="merchant-filter-status" v-model="filters.status">
            <option v-for="[value, label] in STATUS_OPTIONS" :key="value" :value="value">{{ label }}</option>
          </select>
        </label>
        <label class="field">
          <span class="field__label">区域</span>
          <select class="input input--sm" id="merchant-filter-area" v-model="filters.area">
            <option value="">全部区域</option>
            <option value="hall">大厅</option>
            <option value="room">包厢</option>
          </select>
        </label>
        <label class="field grow">
          <span class="field__label">搜索</span>
          <input class="input input--sm" id="merchant-filter-keyword" v-model="filters.keyword" type="search" placeholder="游客、包厢、模板名称或预约号">
        </label>
        <button type="button" class="btn btn--ghost btn--sm" id="merchant-filter-reset" @click="resetFilters"><AppIcon name="refresh" :size="15" />重置筛选</button>
      </div>

      <div id="merchant-res-list">
        <div v-if="!reservations.length" class="card card--pad">
          <EmptyState icon-name="calendar" title="还没有游客预约" text="可以先检查大厅基准布局与已上架的包厢模板，等游客提交后在此处理。" />
        </div>
        <div v-else-if="!filteredReservations.length" class="card card--pad">
          <EmptyState icon-name="filter" title="没有符合条件的预约" text="换一个状态或关键词，或重置筛选查看全部。">
            <button type="button" class="btn btn--soft btn--sm" data-reset-inside @click="resetFilters">重置筛选</button>
          </EmptyState>
        </div>
        <div v-else class="reservations-list">
          <article v-for="res in filteredReservations" :key="res.id" class="res-card">
            <button type="button" class="res-card__thumb" data-m-action="view" :data-id="res.id" :aria-label="'放大查看预约 ' + res.id + ' 的布局'" @click="onResAction(res, 'view')">
              <LayoutPreview :layout="layoutOf(res)" :theme="themeFor(res)" :label="areaTitle(res) + '布局快照'" />
            </button>
            <div class="res-card__main">
              <div class="res-card__top">
                <span class="chip chip--brand"><AppIcon :name="res.area_type === 'hall' ? 'layout' : 'door'" :size="13" /> {{ AREA_LABEL[res.area_type] || '' }}</span>
                <h3 class="res-card__title">{{ areaTitle(res) }} #{{ res.id }}</h3>
                <StatusBadge :status="res.status" kind="reservation" />
                <StatusBadge v-if="res.area_type === 'hall' && res.layout_status" :status="res.layout_status" kind="layout" />
                <span v-if="res.layout_order_id" class="badge badge--info"><AppIcon name="printer" :size="13" /> 已生成摆放单</span>
              </div>
              <div class="res-card__meta">
                <span><AppIcon name="user" :size="14" />{{ res.username || '游客' }} · {{ res.party_size }} 人</span>
                <span><AppIcon name="calendar" :size="14" />{{ fmtDate(res.start_time) }} · {{ fmtTimeRange(res.start_time, res.end_time) }}</span>
                <span><AppIcon name="table" :size="14" />{{ countLayout(layoutOf(res)).tables }} 桌</span>
                <span><AppIcon name="chair" :size="14" />{{ countLayout(layoutOf(res)).chairs }} 椅</span>
                <span v-if="res.template_name"><AppIcon name="layout" :size="14" />模板：{{ res.template_name }}</span>
              </div>
              <div v-if="res.merchant_note" class="res-card__note"><AppIcon name="info" :size="13" /> 商家备注：{{ res.merchant_note }}</div>
              <div v-else-if="res.note" class="res-card__note"><AppIcon name="edit" :size="13" /> 游客备注：{{ res.note }}</div>
              <div class="res-card__id">创建于 {{ fmtDateTime(res.created_at) }}<template v-if="res.updated_at"> · 更新于 {{ fmtDateTime(res.updated_at) }}</template></div>
            </div>
            <div class="res-card__side">
              <div class="res-card__actions">
                <button type="button" class="btn btn--soft btn--sm" data-m-action="view" :data-id="res.id" @click="onResAction(res, 'view')"><AppIcon name="eye" :size="16" />查看布局</button>
                <template v-if="res.status === 'pending_merchant'">
                  <button type="button" class="btn btn--primary btn--sm" data-m-action="confirmed" :data-id="res.id" @click="onResAction(res, 'confirmed')"><AppIcon name="check" :size="16" />确认预约</button>
                  <button type="button" class="btn btn--soft btn--sm" data-m-action="needs_adjust" :data-id="res.id" @click="onResAction(res, 'needs_adjust')"><AppIcon name="edit" :size="16" />要求调整</button>
                  <button type="button" class="btn btn--danger-ghost btn--sm" data-m-action="rejected" :data-id="res.id" @click="onResAction(res, 'rejected')"><AppIcon name="x" :size="16" />拒绝</button>
                </template>
                <template v-else-if="res.status === 'needs_adjust'">
                  <button type="button" class="btn btn--danger-ghost btn--sm" data-m-action="rejected" :data-id="res.id" @click="onResAction(res, 'rejected')"><AppIcon name="x" :size="16" />拒绝预约</button>
                </template>
                <template v-else-if="res.status === 'confirmed'">
                  <button type="button" class="btn btn--soft btn--sm" data-m-action="completed" :data-id="res.id" :disabled="completedBusyId === res.id" :aria-busy="completedBusyId === res.id ? 'true' : undefined" @click="onResAction(res, 'completed')">
                    <span v-if="completedBusyId === res.id" class="spinner spinner--sm" aria-hidden="true"></span><AppIcon v-else name="check" :size="16" />{{ completedBusyId === res.id ? '处理中…' : '登记完成' }}
                  </button>
                </template>
                <RouterLink v-if="res.layout_order_id" class="btn btn--ink btn--sm" :to="'/print/order/' + res.id"><AppIcon name="printer" :size="16" />摆放单</RouterLink>
              </div>
            </div>
          </article>
        </div>
      </div>
    </section>

    <section class="section">
      <div class="section__head">
        <div>
          <h2 class="section__title">工作人员摆放单</h2>
          <p class="section__lead">商家确认预约后自动生成。这里可以打开打印视图、导出 JSON，并登记已打印。</p>
        </div>
      </div>
      <div class="table-wrap card">
        <table class="data-table">
          <thead>
            <tr><th>摆放单</th><th>预约信息</th><th>桌椅与备注</th><th>状态</th><th>操作</th></tr>
          </thead>
          <tbody id="merchant-orders-body">
            <tr v-if="!orders.length">
              <td colspan="5">
                <div class="table-empty"><AppIcon name="clipboard" :size="32" /><p>还没有工作人员摆放单。确认大厅预约或包厢预约后，系统会自动生成。</p></div>
              </td>
            </tr>
            <tr v-for="order in orders" :key="order.id" :style="order.status === 'void' ? 'opacity:.62' : undefined">
              <td>
                <div class="cell-title">摆放单 #{{ order.id }}</div>
                <div class="cell-sub">#R{{ order.reservation?.id || '?' }} · {{ fmtDateTime(order.created_at) }}</div>
              </td>
              <td>
                <div class="cell-title">{{ (order.reservation?.area_type === 'hall' ? '大厅' : (order.reservation?.room_name || '包厢')) + ' · ' + (order.reservation?.username || '') }}</div>
                <div class="cell-sub">{{ fmtDate(order.reservation?.start_time) }} · {{ fmtTimeRange(order.reservation?.start_time, order.reservation?.end_time) }} · {{ order.reservation?.party_size || '' }} 人</div>
              </td>
              <td>
                <div class="strong">{{ order.table_count }} 桌 / {{ order.chair_count }} 椅</div>
                <div class="cell-sub">{{ order.note ? '游客：' + order.note : '' }}{{ order.merchant_note ? ' 商家：' + order.merchant_note : '' }}</div>
              </td>
              <td>
                <StatusBadge :status="order.status" kind="order" />
                <div v-if="order.printed_at" class="cell-sub">打印于 {{ fmtDateTime(order.printed_at) }}</div>
              </td>
              <td>
                <div class="btn-row">
                  <RouterLink class="btn btn--soft btn--sm" :to="'/print/order/' + (order.reservation?.id ?? '')"><AppIcon name="printer" :size="15" />查看 / 打印</RouterLink>
                  <button type="button" class="btn btn--ghost btn--sm" :data-order-export="order.id" :disabled="exportingId === order.id" :aria-busy="exportingId === order.id ? 'true' : undefined" @click="exportOrder(order)">
                    <span v-if="exportingId === order.id" class="spinner spinner--sm" aria-hidden="true"></span><AppIcon v-else name="download" :size="15" />{{ exportingId === order.id ? '处理中…' : '导出 JSON' }}
                  </button>
                  <button v-if="order.status === 'ready'" type="button" class="btn btn--ghost btn--sm" :data-order-printed="order.id" :disabled="printingId === order.id" :aria-busy="printingId === order.id ? 'true' : undefined" @click="markPrinted(order)">
                    <span v-if="printingId === order.id" class="spinner spinner--sm" aria-hidden="true"></span><AppIcon v-else name="check" :size="15" />{{ printingId === order.id ? '处理中…' : '登记已打印' }}
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 布局快照预览 -->
    <AppModal :open="snapshot.open" :title="snapshotTitle" size="xl" @update:open="snapshot.open = $event">
      <template v-if="snapshot.res">
        <div class="detail-grid">
          <div>
            <div class="layout-frame">
              <LayoutPreview :layout="snapshotLayout" :theme="themeFor(snapshot.res)" :label="areaTitle(snapshot.res) + '布局快照'" show-grid />
              <div class="layout-frame__caption">
                <span>{{ snapshotCounts.tables }} 桌 · {{ snapshotCounts.chairs }} 椅 · 场地 {{ snapshotLayout.width }} × {{ snapshotLayout.height }}</span>
                <span class="small muted">{{ snapshotIssues.length ? snapshotIssues.join('，') : '边界与重叠检查通过' }}</span>
              </div>
            </div>
          </div>
          <div class="stack-sm">
            <div class="summary-card">
              <div class="summary-title">预约信息</div>
              <dl class="detail-list">
                <div class="detail-list__item"><dt>游客</dt><dd>{{ snapshot.res.username || '游客' }} · {{ snapshot.res.party_size }} 人</dd></div>
                <div class="detail-list__item"><dt>时段</dt><dd>{{ fmtDate(snapshot.res.start_time) }} {{ fmtTimeRange(snapshot.res.start_time, snapshot.res.end_time) }}</dd></div>
                <div class="detail-list__item"><dt>状态</dt><dd><StatusBadge :status="snapshot.res.status" kind="reservation" /></dd></div>
                <div class="detail-list__item"><dt>布置方式</dt><dd>{{ snapshot.res.area_type === 'room' ? (snapshot.res.template_name ? '模板：' + snapshot.res.template_name : '游客自定义布局') : '大厅摆放偏好单' }}</dd></div>
                <div class="detail-list__item"><dt>游客备注</dt><dd>{{ snapshot.res.note || '—' }}</dd></div>
                <div class="detail-list__item"><dt>商家备注</dt><dd>{{ snapshot.res.merchant_note || '—' }}</dd></div>
              </dl>
            </div>
          </div>
        </div>
      </template>
      <template #footer>
        <button ref="snapshotCloseBtn" type="button" class="btn btn--soft" data-snapshot-close @click="snapshot.open = false">关闭预览</button>
      </template>
    </AppModal>

    <!-- 确认 / 要求调整 / 拒绝 -->
    <AppModal :open="actionModal.open" :title="actionTitle" size="md" @update:open="actionModal.open = $event">
      <template v-if="actionModal.res">
        <p class="confirm-copy">{{ actionIntro }}</p>
        <div class="field mt-2">
          <label class="field__label" for="merchant-action-note">给游客的备注<template v-if="actionIsAdjust"> <span class="req" aria-hidden="true">*</span></template><template v-else>（选填）</template></label>
          <textarea ref="noteInput" id="merchant-action-note" v-model="actionModal.note" class="input" rows="4" maxlength="500" :placeholder="actionPlaceholder"></textarea>
          <p class="help-text">最多 500 字；这条备注会出现在游客的预约详情与我的预约中。</p>
        </div>
        <div id="merchant-action-error" aria-live="polite">
          <div v-if="actionModal.error" class="form-error" role="alert"><AppIcon name="alert" :size="18" /><span>{{ actionModal.error }}</span></div>
        </div>
      </template>
      <template #footer>
        <button type="button" class="btn btn--ghost" data-action-cancel @click="actionModal.open = false">取消</button>
        <button type="button" class="btn" :class="actionSubmitClass" data-action-submit :disabled="actionModal.busy" :aria-busy="actionModal.busy ? 'true' : undefined" @click="submitAction">
          <span v-if="actionModal.busy" class="spinner spinner--sm" aria-hidden="true"></span>{{ actionModal.busy ? '处理中…' : actionSubmitLabel }}
        </button>
      </template>
    </AppModal>

    <!-- 操作失败提示 -->
    <AppModal :open="errorDialog.open" :title="errorDialog.title" size="sm" @update:open="errorDialog.open = $event">
      <NoticeBox tone="danger" title="操作没有完成" :text="errorDialog.message" />
      <template #footer>
        <button type="button" class="btn btn--primary" data-err-close @click="errorDialog.open = false">知道了</button>
      </template>
    </AppModal>
  </div>
</template>
