<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { api, downloadWithAuth } from '../lib/api.js';
import { ROLE_LABEL, fmtDate, fmtDateTime, fmtTimeRange } from '../lib/ui.js';
import { auth } from '../stores/auth.js';
import { showToast } from '../stores/toast.js';
import AppIcon from '../components/AppIcon.vue';
import EmptyState from '../components/EmptyState.vue';
import LayoutPreview from '../components/LayoutPreview.vue';
import LoadingBlock from '../components/LoadingBlock.vue';

const route = useRoute();
const reservationId = Number(route.params.reservationId);

const loading = ref(true);
const problem = ref(null);
const res = ref(null);
const order = ref(null);
const busyAction = ref('');
let disposed = false;

function backTarget(user, item) {
  if (user?.role === 'merchant') return { href: '/merchant', label: '返回商家工作台' };
  if (user?.role === 'admin') return { href: '/admin/reservations', label: '返回全部预约' };
  if (item) return { href: '/reservations/' + item.id, label: '返回预约详情' };
  return { href: '/home', label: '返回首页' };
}

async function load() {
  let data;
  try {
    data = await api('/api/reservations/' + reservationId);
  } catch (err) {
    if (disposed) return;
    problem.value = { title: '无法打开这份摆放单', text: err.message || '预约不存在，或者你没有查看它的权限。', back: backTarget(auth.user, null) };
    loading.value = false;
    return;
  }
  if (disposed) return;
  let fetchedOrder;
  try {
    fetchedOrder = await api('/api/reservations/' + reservationId + '/layout-order');
  } catch (err) {
    if (disposed) return;
    const back = backTarget(auth.user, data);
    if (err.status === 404) {
      problem.value = { title: '还没有工作人员摆放单', text: '只有商家确认预约后，系统才会生成工作人员摆放单。这份预约目前是「' + (data.status || '未知') + '」状态，请等待商家确认。', back };
    } else {
      problem.value = { title: '摆放单加载失败', text: err.message || '请稍后重试。', back };
    }
    loading.value = false;
    return;
  }
  if (disposed) return;
  if (!fetchedOrder || !fetchedOrder.layout) {
    problem.value = { title: '摆放单数据不完整', text: '该预约缺少布局快照，无法打印。请联系商家重新确认。', back: backTarget(auth.user, data) };
    loading.value = false;
    return;
  }
  res.value = data;
  order.value = fetchedOrder;
  // 与旧版一致：确认摆放单可用后才启用打印视图隐藏外壳的样式。
  document.body.classList.add('print-view');
  loading.value = false;
}

const isMerchant = computed(() => auth.user?.role === 'merchant');
const isVoid = computed(() => order.value?.status === 'void');
const orderNo = computed(() => (order.value ? 'TB-' + String(order.value.id).padStart(5, '0') : ''));
const printedLine = computed(() => {
  const o = order.value;
  if (!o) return '';
  if (o.status === 'printed') return '已登记打印 · ' + fmtDateTime(o.printed_at);
  if (o.status === 'void') return '已作废，仅供留档';
  return '待打印 / 待布置';
});
const theme = computed(() => {
  const r = res.value;
  if (!r) return 'hall';
  return r.area_type === 'hall' ? 'hall' : (r.room_theme || 'forest');
});
const back = computed(() => backTarget(auth.user, res.value));
const userRole = computed(() => ROLE_LABEL[auth.user?.role] || '访客');
const areaName = computed(() => {
  const r = res.value;
  if (!r) return '';
  return r.area_type === 'hall' ? '大厅' : '包厢 · ' + (r.room_name || '—');
});
const templateLine = computed(() => {
  const r = res.value;
  if (!r) return '';
  return r.area_type === 'hall' ? '大厅基准布局 + 游客调整' : (r.template_name ? r.template_name : '自行定制布局');
});
const notesText = computed(() => order.value?.note || res.value?.note || '无');
const merchantNotesText = computed(() => order.value?.merchant_note || res.value?.merchant_note || '无');
const orderNoteLabel = computed(() => (res.value?.area_type === 'hall' ? '游客摆放偏好／备注' : '游客预约备注'));
const reservationStatusLabel = computed(() => {
  const r = res.value;
  if (!r) return '';
  return ({ confirmed: '已确认', completed: '已完成', cancelled: '已取消', rejected: '已拒绝' }[r.status] || r.status);
});
const layoutLabel = computed(() => (res.value?.area_type === 'hall' ? '工作人员摆放单：大厅布局' : '工作人员摆放单：包厢布局'));
const infoItems = computed(() => {
  const r = res.value;
  const o = order.value;
  if (!r || !o) return [];
  return [
    { label: '预约游客', value: r.username || '—' },
    { label: '区域', value: areaName.value },
    { label: '预约日期', value: fmtDate(r.start_time) },
    { label: '时间段', value: fmtTimeRange(r.start_time, r.end_time) },
    { label: '到店人数', value: r.party_size + ' 人' },
    { label: '布局来源', value: templateLine.value },
    { label: '预约状态', value: reservationStatusLabel.value },
    { label: '摆放单状态', value: printedLine.value },
    { label: '生成人', value: (auth.user?.username || '—') + '（' + userRole.value + '）' }
  ];
});

function doPrint() { window.print(); }

async function exportJson() {
  if (busyAction.value || !order.value) return;
  busyAction.value = 'export';
  try {
    const filename = await downloadWithAuth('/api/merchant/layout-orders/' + order.value.id + '/export', 'layout-order-' + order.value.id + '.json');
    if (!disposed) showToast('已导出 ' + filename + '。', 'success');
  } catch (err) {
    if (!disposed) showToast(err.message || '操作没有成功，请稍后重试。', 'error', 6000);
  } finally {
    if (!disposed) busyAction.value = '';
  }
}

async function markPrinted() {
  if (busyAction.value || !order.value) return;
  busyAction.value = 'markPrinted';
  try {
    const updated = await api('/api/merchant/layout-orders/' + order.value.id + '/printed', { method: 'POST' });
    if (disposed) return;
    order.value = updated;
    showToast('已登记摆放单为已打印。', 'success');
  } catch (err) {
    if (!disposed) showToast(err.message || '操作没有成功，请稍后重试。', 'error', 6000);
  } finally {
    if (!disposed) busyAction.value = '';
  }
}

onMounted(load);
onBeforeUnmount(() => {
  disposed = true;
  document.body.classList.remove('print-view');
});
</script>
<template>
  <div class="print-page">
    <LoadingBlock v-if="loading" text="正在准备工作人员摆放单…" />

    <div v-else-if="problem" class="print-placeholder">
      <EmptyState icon-name="printer" :title="problem.title" :text="problem.text">
        <RouterLink class="btn btn--primary" :to="problem.back.href"><AppIcon name="arrowLeft" :size="16" />{{ problem.back.label }}</RouterLink>
      </EmptyState>
    </div>

    <template v-else-if="res && order">
      <div class="print-toolbar no-print">
        <RouterLink class="btn btn--ghost btn--sm" :to="back.href"><AppIcon name="arrowLeft" :size="16" />{{ back.label }}</RouterLink>
        <div class="btn-row">
          <button type="button" class="btn btn--soft btn--sm" data-print-action="print" @click="doPrint"><AppIcon name="printer" :size="16" />打印 / 另存为 PDF</button>
          <button v-if="isMerchant" type="button" class="btn btn--soft btn--sm" data-print-action="export" :disabled="busyAction === 'export'" :aria-busy="busyAction === 'export' ? 'true' : undefined" @click="exportJson"><template v-if="busyAction === 'export'"><span class="spinner spinner--sm" aria-hidden="true"></span>处理中…</template><template v-else><AppIcon name="download" :size="16" />导出 JSON</template></button>
          <button v-if="isMerchant && order.status === 'ready'" type="button" class="btn btn--primary btn--sm" data-print-action="markPrinted" :disabled="busyAction === 'markPrinted'" :aria-busy="busyAction === 'markPrinted' ? 'true' : undefined" @click="markPrinted"><template v-if="busyAction === 'markPrinted'"><span class="spinner spinner--sm" aria-hidden="true"></span>处理中…</template><template v-else><AppIcon name="check" :size="16" />登记已打印</template></button>
        </div>
      </div>

      <div v-if="isVoid" class="notice-box notice-box--danger no-print" style="margin-bottom:14px;">
        <AppIcon name="alert" :size="18" />
        <div><strong>该摆放单已作废</strong><p>对应预约已被取消或被管理员处理，此文件仅供留档，不能登记打印。</p></div>
      </div>

      <article class="print-sheet" :aria-label="'工作人员摆放单 ' + orderNo">
        <p v-if="isVoid" style="margin:0 0 12px;color:#a6402f;font-weight:700;letter-spacing:.14em;">已作废 · 仅供留档</p>
        <div class="print-sheet__top">
          <div><div class="print-sheet__brand">回合桌游社 · 城南店 / CITY SOUTH</div><h1 class="print-sheet__title">工作人员摆放单</h1></div>
          <div class="print-sheet__no">摆放单编号<strong>{{ orderNo }}</strong>预约 #{{ res.id }} · 生成于 {{ fmtDateTime(order.created_at) }}</div>
        </div>
        <div class="print-info-grid">
          <div v-for="item in infoItems" :key="item.label" class="print-info"><small>{{ item.label }}</small><strong>{{ item.value }}</strong></div>
        </div>
        <div class="print-counts">
          <div class="print-count"><small>桌子</small><strong>{{ order.table_count }} 张</strong></div>
          <div class="print-count"><small>椅子</small><strong>{{ order.chair_count }} 把</strong></div>
          <div class="print-count"><small>到店人数</small><strong>{{ res.party_size }} 人</strong></div>
        </div>
        <div class="print-layout">
          <LayoutPreview :layout="order.layout" :theme="theme" :show-grid="true" :label="layoutLabel" />
        </div>
        <div class="print-notes">
          <div class="print-note"><small>{{ orderNoteLabel }}</small>{{ notesText }}</div>
          <div class="print-note"><small>商家确认备注</small>{{ merchantNotesText }}</div>
        </div>
        <div class="print-sign-row">
          <div><div class="print-sign"></div>摆放工作人员签字 / 日期</div>
          <div><div class="print-sign"></div>商家负责人验收 / 日期</div>
        </div>
        <div class="print-foot">本摆放单由回合桌游场景预约系统自动生成 · {{ orderNo }} · 请按浅色网格与布局快照摆放桌椅</div>
      </article>
    </template>
  </div>
</template>
