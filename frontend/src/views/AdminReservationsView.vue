<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { api } from '../lib/api.js';
import {
  fmtDate, fmtDateTime, fmtTimeRange, AREA_LABEL, RESERVATION_STATUS_META
} from '../lib/ui.js';
import { showToast } from '../stores/toast.js';
import AppIcon from '../components/AppIcon.vue';
import PageHeading from '../components/PageHeading.vue';
import StatCard from '../components/StatCard.vue';
import StatusBadge from '../components/StatusBadge.vue';
import EmptyState from '../components/EmptyState.vue';
import LoadingBlock from '../components/LoadingBlock.vue';
import LayoutPreview from '../components/LayoutPreview.vue';
import NoticeBox from '../components/NoticeBox.vue';
import AppModal from '../components/AppModal.vue';

const ADMIN_RES_TABS = [{ value: 'all', label: '全部' }, ...Object.keys(RESERVATION_STATUS_META).map((key) => ({ value: key, label: RESERVATION_STATUS_META[key].label }))];

const ACTION_COPIES = {
  cancelled: {
    title: '管理员取消预约',
    button: '确认取消',
    warning: '取消后会释放该时段。如果已经生成工作人员摆放单，摆放单会同时作废，无法恢复。'
  },
  rejected: {
    title: '管理员驳回预约',
    button: '确认驳回',
    warning: '驳回后该预约进入终态，游客不能继续修改或重新提交，请先确认已经与游客沟通。'
  },
  completed: {
    title: '标记预约为已完成',
    button: '确认已完成',
    warning: '只有已确认的预约可以标记为完成。完成后将不能再修改状态。'
  }
};

function adminActionsFor(status) {
  const list = [];
  if (status === 'confirmed') list.push({ status: 'completed', label: '标记完成' });
  if (status === 'pending_merchant' || status === 'needs_adjust') list.push({ status: 'rejected', label: '异常驳回' });
  if (['draft', 'pending_merchant', 'confirmed', 'needs_adjust'].includes(status)) list.push({ status: 'cancelled', label: '取消预约' });
  return list;
}

const loading = ref(true);
const loadError = ref(null);
const reservations = ref([]);
const filters = reactive({ status: 'all', area: 'all', keyword: '' });

const snapshotOpen = ref(false);
const snapshotTarget = ref(null);

const actionOpen = ref(false);
const actionTarget = ref(null);
const actionStatus = ref('');
const actionNote = ref('');
const actionError = ref('');
const actionBusy = ref(false);

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    const data = await api('/api/admin/reservations');
    reservations.value = Array.isArray(data) ? data : [];
    loading.value = false;
  } catch (err) {
    loadError.value = { title: '全部预约没有加载出来', text: err.message || '请确认后端服务已启动后重试。' };
    loading.value = false;
  }
}

onMounted(load);

function countStatus(status) {
  return reservations.value.filter((r) => r.status === status).length;
}
function countArea(area) {
  return reservations.value.filter((r) => r.area_type === area).length;
}
function tabCount(value) {
  return value === 'all' ? reservations.value.length : countStatus(value);
}
const allResHint = computed(() => '大厅 ' + countArea('hall') + ' · 包厢 ' + countArea('room'));

const rows = computed(() => {
  const q = filters.keyword.trim().toLowerCase();
  return reservations.value.filter((r) => {
    if (filters.status !== 'all' && r.status !== filters.status) return false;
    if (filters.area !== 'all' && r.area_type !== filters.area) return false;
    if (q) {
      const hay = [r.id, r.username, r.room_name, r.template_name, r.note, r.merchant_note, AREA_LABEL[r.area_type], r.status].filter((v) => v !== null && v !== undefined).join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
});
const countText = computed(() => '显示 ' + rows.value.length + ' / 共 ' + reservations.value.length + ' 笔预约');

const snapshotTheme = computed(() => {
  const r = snapshotTarget.value;
  if (!r) return 'hall';
  return r.area_type === 'hall' ? 'hall' : (r.room_theme || 'forest');
});
const snapshotTitle = computed(() => (snapshotTarget.value ? '预约 #' + snapshotTarget.value.id + ' · 布局快照' : '布局快照'));

const actionCopy = computed(() => ACTION_COPIES[actionStatus.value] || { title: '', button: '', warning: '' });
const actionTargetStatus = computed(() => (actionStatus.value === 'completed' ? 'info' : 'danger'));

function resetFilters() {
  filters.status = 'all';
  filters.area = 'all';
  filters.keyword = '';
}

async function reload() {
  try {
    const data = await api('/api/admin/reservations');
    reservations.value = Array.isArray(data) ? data : [];
  } catch (err) {
    showToast('刷新预约列表失败：' + (err.message || '请稍后重试'), 'error', 5000);
  }
}

function openSnapshot(r) {
  snapshotTarget.value = r;
  snapshotOpen.value = true;
}

function openAction(r, toStatus) {
  actionTarget.value = r;
  actionStatus.value = toStatus;
  actionNote.value = '';
  actionError.value = '';
  actionBusy.value = false;
  actionOpen.value = true;
}

async function submitAction() {
  if (actionBusy.value) return;
  const r = actionTarget.value;
  if (!r) return;
  const toStatus = actionStatus.value;
  actionBusy.value = true;
  actionError.value = '';
  try {
    const note = actionNote.value.trim();
    await api('/api/admin/reservations/' + r.id + '/status', { method: 'PATCH', body: { status: toStatus, note } });
    actionOpen.value = false;
    showToast('预约 #' + r.id + ' 已处理为「' + (RESERVATION_STATUS_META[toStatus]?.label || toStatus) + '」。', 'success');
    await reload();
  } catch (err) {
    actionError.value = err.message || '处理失败，请稍后重试。';
    showToast(err.message || '处理失败，请稍后重试。', 'error', 6000);
  } finally {
    actionBusy.value = false;
  }
}
</script>
<template>
  <div v-if="loading" class="page">
    <LoadingBlock text="正在读取全部预约…" />
  </div>

  <div v-else-if="loadError" class="page">
    <EmptyState icon-name="alert" :title="loadError.title" :text="loadError.text">
      <button type="button" class="btn btn--primary" data-retry-page @click="load"><AppIcon name="refresh" :size="17" />重新加载</button>
    </EmptyState>
  </div>

  <div v-else class="page page--wide">
    <PageHeading eyebrow="ALL RESERVATIONS" title="全部预约" lead="查看所有游客的预约与布局快照。管理员可以处理异常：取消预约（已生成的摆放单同时作废）、驳回待确认预约，或把已确认预约标记为完成。">
      <template #actions>
        <RouterLink class="btn btn--ghost" to="/admin"><AppIcon name="arrowLeft" :size="17" />返回总览</RouterLink>
      </template>
    </PageHeading>

    <div class="stat-grid" id="admin-res-stats">
      <StatCard label="全部预约" :value="reservations.length" :hint="allResHint" icon-name="calendar" />
      <StatCard label="待商家确认" :value="countStatus('pending_merchant')" hint="尚未处理的游客请求" icon-name="clock" />
      <StatCard label="需调整" :value="countStatus('needs_adjust')" hint="等待游客修改后重新提交" icon-name="edit" />
      <StatCard label="已确认" :value="countStatus('confirmed')" :hint="'已完成 ' + countStatus('completed') + ' 笔'" icon-name="check" />
    </div>

    <div class="tab-list" id="admin-res-tabs" role="tablist" aria-label="按预约状态筛选">
      <button v-for="tab in ADMIN_RES_TABS" :key="tab.value" type="button" role="tab" :aria-selected="filters.status === tab.value" :class="{ 'is-active': filters.status === tab.value }" :data-admin-res-tab="tab.value" @click="filters.status = tab.value">{{ tab.label }}<span class="tab-list__count">{{ tabCount(tab.value) }}</span></button>
    </div>

    <div class="filter-bar mt-1">
      <label class="field"><span class="field__label">区域</span>
        <select class="input input--sm" id="admin-res-area" v-model="filters.area">
          <option value="all">全部区域</option>
          <option value="hall">大厅</option>
          <option value="room">包厢</option>
        </select>
      </label>
      <label class="field grow"><span class="field__label">搜索预约</span><input class="input input--sm" id="admin-res-keyword" type="search" v-model="filters.keyword" placeholder="按游客、包厢、模板、备注或编号搜索"></label>
      <button type="button" class="btn btn--ghost btn--sm" id="admin-res-reset" @click="resetFilters"><AppIcon name="refresh" :size="15" />重置筛选</button>
    </div>
    <p class="help-text" id="admin-res-count">{{ countText }}</p>

    <div class="table-wrap mt-1" id="admin-res-table-wrap" :hidden="!rows.length">
      <table class="data-table">
        <thead><tr><th>预约</th><th>游客</th><th>区域 / 包厢</th><th>日期与时段</th><th>人数 / 桌椅</th><th>状态</th><th class="col-actions">操作</th></tr></thead>
        <tbody id="admin-res-body">
          <tr v-for="r in rows" :key="r.id">
            <td>
              <div class="cell-title">#{{ r.id }} · {{ AREA_LABEL[r.area_type] || r.area_type }}</div>
              <span class="cell-sub">{{ r.area_type === 'hall' ? '大厅基准布局 · 摆放偏好' : r.template_name ? '模板：' + r.template_name : '自行定制布局' }} · 提交于 {{ fmtDateTime(r.created_at) }}</span>
            </td>
            <td><span class="cell-title">{{ r.username || '—' }}</span><span class="cell-sub">游客 #{{ r.user_id }}</span></td>
            <td>{{ r.area_type === 'hall' ? '大厅' : '包厢 · ' + (r.room_name || '—') }}</td>
            <td>{{ fmtDate(r.start_time) }}<span class="cell-sub">{{ fmtTimeRange(r.start_time, r.end_time) }}</span></td>
            <td>{{ r.party_size }} 人<span class="cell-sub">{{ r.table_count }} 桌 · {{ r.chair_count }} 椅</span></td>
            <td>
              <StatusBadge :status="r.status" kind="reservation" />
              <div v-if="r.area_type === 'hall' && r.layout_status" class="mt-1"><StatusBadge :status="r.layout_status" kind="layout" /></div>
            </td>
            <td class="col-actions">
              <div class="btn-row" style="justify-content:flex-end;">
                <button type="button" class="btn btn--ghost btn--sm" :data-admin-res-view="r.id" @click="openSnapshot(r)"><AppIcon name="eye" :size="15" />查看</button>
                <RouterLink v-if="r.layout_order_id" class="btn btn--ghost btn--sm" :to="'/print/order/' + r.id"><AppIcon name="printer" :size="15" />摆放单</RouterLink>
                <button v-for="a in adminActionsFor(r.status)" :key="a.status" type="button" class="btn btn--sm" :class="a.status === 'completed' ? 'btn--soft' : 'btn--danger-ghost'" :data-admin-res-action="a.status" :data-admin-res-id="r.id" @click="openAction(r, a.status)">{{ a.label }}</button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div id="admin-res-empty">
      <template v-if="!rows.length">
        <EmptyState v-if="!reservations.length" icon-name="calendar" title="还没有任何预约" text="游客提交大厅或包厢预约后会出现在这里。" />
        <EmptyState v-else icon-name="filter" title="没有符合条件的预约" text="换一个状态、区域或关键词再试试。">
          <button type="button" class="btn btn--soft btn--sm" data-admin-res-clear @click="resetFilters">重置筛选</button>
        </EmptyState>
      </template>
    </div>

    <AppModal v-model:open="snapshotOpen" :title="snapshotTitle" size="lg">
      <template v-if="snapshotTarget">
        <div class="template-preview-large">
          <LayoutPreview :layout="snapshotTarget.layout || snapshotTarget.layout_json" :theme="snapshotTheme" :show-grid="true" :label="'预约 #' + snapshotTarget.id + ' 布局快照'" />
        </div>
        <div class="kv-grid mt-2">
          <div class="kv">预约编号<strong>#{{ snapshotTarget.id }}</strong></div>
          <div class="kv">游客<strong>{{ snapshotTarget.username || '—' }}</strong></div>
          <div class="kv">区域<strong>{{ (AREA_LABEL[snapshotTarget.area_type] || snapshotTarget.area_type) }}{{ snapshotTarget.room_name ? ' · ' + snapshotTarget.room_name : '' }}</strong></div>
          <div class="kv">日期与时间<strong>{{ fmtDate(snapshotTarget.start_time) }} {{ fmtTimeRange(snapshotTarget.start_time, snapshotTarget.end_time) }}</strong></div>
          <div class="kv">人数<strong>{{ snapshotTarget.party_size }} 人</strong></div>
          <div class="kv">桌椅数量<strong>{{ snapshotTarget.table_count }} 桌 / {{ snapshotTarget.chair_count }} 椅</strong></div>
        </div>
        <p class="mt-2"><StatusBadge :status="snapshotTarget.status" kind="reservation" /><template v-if="snapshotTarget.area_type === 'hall'"> <span class="chip">大厅摆放偏好</span></template><template v-else-if="snapshotTarget.template_name"> <span class="chip">模板：{{ snapshotTarget.template_name }}</span></template><template v-else> <span class="chip">自行定制布局</span></template></p>
        <p v-if="snapshotTarget.note" class="mt-2"><strong>游客备注：</strong>{{ snapshotTarget.note }}</p>
        <p v-if="snapshotTarget.merchant_note" class="mt-2"><strong>商家 / 管理员说明：</strong>{{ snapshotTarget.merchant_note }}</p>
      </template>
      <template #footer>
        <button type="button" class="btn btn--soft" data-admin-res-close @click="snapshotOpen = false">关闭</button>
        <RouterLink v-if="snapshotTarget?.layout_order_id" class="btn btn--primary" :to="'/print/order/' + snapshotTarget.id"><AppIcon name="printer" :size="16" />查看摆放单</RouterLink>
      </template>
    </AppModal>

    <AppModal v-model:open="actionOpen" :title="actionCopy.title" size="sm">
      <template v-if="actionTarget">
        <p class="confirm-copy">预约 <strong>#{{ actionTarget.id }}</strong>（{{ actionTarget.username || '游客' }} · {{ AREA_LABEL[actionTarget.area_type] || actionTarget.area_type }}<template v-if="actionTarget.room_name"> · {{ actionTarget.room_name }}</template>）<br>当前状态：<StatusBadge :status="actionTarget.status" kind="reservation" /> → 处理为：<StatusBadge :status="actionStatus" kind="reservation" /></p>
        <NoticeBox class="mt-2" :tone="actionTargetStatus" :title="actionCopy.title" :text="actionCopy.warning" />
        <label class="field mt-2"><span class="field__label">处理说明（选填，会写入预约的商家备注）</span><textarea class="input" id="admin-res-note" v-model="actionNote" rows="3" maxlength="500" placeholder="例如：通过客服电话确认游客行程有变，同意取消。"></textarea></label>
        <div id="admin-res-error" class="mt-1"><div v-if="actionError" class="form-error" role="alert"><AppIcon name="alert" :size="18" /><span>{{ actionError }}</span></div></div>
      </template>
      <template #footer>
        <button type="button" class="btn btn--ghost" data-admin-res-cancel @click="actionOpen = false">先不处理</button>
        <button type="button" class="btn" :class="actionStatus === 'completed' ? 'btn--primary' : 'btn--danger'" data-admin-res-submit :disabled="actionBusy" :aria-busy="actionBusy ? 'true' : undefined" @click="submitAction"><template v-if="actionBusy"><span class="spinner spinner--sm" aria-hidden="true"></span>处理中…</template><template v-else>{{ actionCopy.button }}</template></button>
      </template>
    </AppModal>
  </div>
</template>
