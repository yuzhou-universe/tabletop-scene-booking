<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { api } from '../lib/api.js';
import { AREA_LABEL, fmtDate, fmtDateTimeFull, fmtTimeRange } from '../lib/ui.js';
import { analyzeLayout, countLayout } from '../lib/layout.js';
import { showToast } from '../stores/toast.js';
import { confirmDialog } from '../stores/confirm.js';
import AppIcon from '../components/AppIcon.vue';
import EmptyState from '../components/EmptyState.vue';
import LayoutPreview from '../components/LayoutPreview.vue';
import LoadingBlock from '../components/LoadingBlock.vue';
import NoticeBox from '../components/NoticeBox.vue';
import StatusBadge from '../components/StatusBadge.vue';

const route = useRoute();
const id = Number(route.params.id);

const loading = ref(true);
const loadError = ref('');
const res = ref(null);
const order = ref(null);
const cancelling = ref(false);
let disposed = false;

function themeFor(item) { return item.area_type === 'hall' ? 'hall' : (item.room_theme || 'forest'); }
function areaTitle(item) { return item.area_type === 'hall' ? '大厅 · 心仪摆放偏好' : (item.room_name || '包厢预约'); }
function editHref(item) {
  if (item.area_type === 'hall') return '/hall?edit=' + item.id;
  return '/rooms/' + item.room_id + '?edit=' + item.id;
}
function canEdit(item) { return item.status === 'draft' || item.status === 'needs_adjust'; }
function canCancel(item) { return item.status === 'draft' || item.status === 'pending_merchant' || item.status === 'needs_adjust'; }

const layout = computed(() => (res.value ? (res.value.layout || res.value.layout_json) : null));
const info = computed(() => {
  const current = layout.value;
  if (!current) return null;
  return { counts: countLayout(current), analysis: analyzeLayout(current, current.width, current.height) };
});
const counts = computed(() => (info.value ? info.value.counts : { tables: res.value?.table_count, chairs: res.value?.chair_count }));
const theme = computed(() => (res.value ? themeFor(res.value) : 'hall'));

const guidance = computed(() => {
  const r = res.value;
  if (!r) return null;
  if (r.status === 'draft') return { tone: 'info', title: '这是草稿，还没有提交给商家', text: '确认日期、时段与布局无误后，可以继续编辑并提交，或直接取消这份草稿。' };
  if (r.status === 'pending_merchant') return { tone: 'wait', title: '等待商家确认', text: '商家会查看你的布局快照；确认后会生成工作人员摆放单，也可能拒绝或要求你调整。' };
  if (r.status === 'needs_adjust') return { tone: 'wait', title: '商家希望你调整后再提交', text: '请查看下方的商家备注，点击“调整并重新提交”修改时间、人数或布局，提交后会重新进入待确认状态。' };
  if (r.status === 'confirmed') return { tone: 'success', title: '商家已确认这场预约', text: r.area_type === 'hall' ? '大厅摆放偏好已被接受，商家已生成工作人员摆放单。' : '包厢时段已锁定，商家可查看并打印布局与摆放信息。' };
  if (r.status === 'rejected') return { tone: 'danger', title: '这条预约已被商家拒绝', text: r.merchant_note || '商家没有填写补充说明。' };
  if (r.status === 'cancelled') return { tone: 'info', title: '这条预约已取消', text: '已取消的预约保留布局快照作为记录，不能恢复或修改。' };
  if (r.status === 'completed') return { tone: 'info', title: '这场预约已完成', text: '感谢使用，希望你们玩得尽兴。布局快照仍可随时查看。' };
  return null;
});

const templateLine = computed(() => {
  const r = res.value;
  if (!r) return '';
  if (r.area_type === 'room') {
    return r.template_name ? '使用已上架模板：' + r.template_name : '自行定制布局';
  }
  return '大厅摆放偏好单（不锁定具体桌位）';
});

const orderStatusLabel = computed(() => {
  const o = order.value;
  if (!o) return '';
  return o.status === 'printed' ? '已登记打印' : o.status === 'void' ? '已作废' : '待打印';
});
const hasNotes = computed(() => Boolean(res.value && (res.value.note || res.value.merchant_note || order.value)));
const nextSteps = computed(() => {
  const r = res.value;
  if (!r) return '';
  if (r.status === 'needs_adjust') return '根据商家备注修改并重新提交；提交后请等待商家再次确认。';
  if (r.status === 'pending_merchant') return '等待商家处理。待确认预约可随时取消。';
  if (r.status === 'confirmed') return '预约已确认' + (order.value ? '，可查看并打印工作人员摆放单。' : '。');
  if (r.status === 'draft') return '继续编辑并正式提交，商家才会看到。';
  return '这份预约已归档，布局快照仍可查看。';
});

async function load() {
  loading.value = true;
  loadError.value = '';
  res.value = null;
  order.value = null;
  let data;
  try {
    data = await api('/api/reservations/' + id);
  } catch (err) {
    if (disposed) return;
    loadError.value = err.message || '你可能没有权限查看它。';
    loading.value = false;
    return;
  }
  if (disposed) return;
  let fetchedOrder = null;
  if (data.layout_order_id) {
    try { fetchedOrder = await api('/api/reservations/' + id + '/layout-order'); } catch { fetchedOrder = null; }
    if (disposed) return;
  }
  res.value = data;
  order.value = fetchedOrder;
  loading.value = false;
}

async function cancelOne() {
  if (cancelling.value) return;
  const ok = await confirmDialog({
    title: '取消这条预约？',
    message: '取消后状态会变为“已取消”，不能恢复。',
    confirmLabel: '确认取消预约',
    cancelLabel: '再想想',
    tone: 'danger'
  });
  if (!ok || disposed) return;
  cancelling.value = true;
  try {
    await api('/api/reservations/' + id + '/cancel', { method: 'POST' });
    if (disposed) return;
    showToast('预约已取消。', 'success');
    await load();
  } catch (err) {
    if (disposed) return;
    showToast(err.message || '取消失败，请稍后重试。', 'error');
  } finally {
    if (!disposed) cancelling.value = false;
  }
}

onMounted(load);
onBeforeUnmount(() => { disposed = true; });
</script>
<template>
  <div class="page" :class="{ 'page--wide': !loading && !loadError && res }">
    <LoadingBlock v-if="loading" text="正在读取预约详情…" />

    <EmptyState v-else-if="loadError" icon-name="alert" title="没有找到这条预约" :text="loadError">
      <RouterLink class="btn btn--primary" to="/reservations"><AppIcon name="arrowLeft" :size="17" />返回我的预约</RouterLink>
    </EmptyState>

    <template v-else-if="res">
      <div class="row row--between mb-2">
        <RouterLink class="section__link" to="/reservations"><AppIcon name="arrowLeft" :size="16" />我的预约</RouterLink>
        <span class="small muted">预约 #{{ res.id }}</span>
      </div>
      <div class="page-heading">
        <div class="page-heading__copy">
          <div class="eyebrow">{{ AREA_LABEL[res.area_type] || '' }} RESERVATION</div>
          <h1 class="page-title">{{ areaTitle(res) }}</h1>
          <div class="row mt-1"><StatusBadge :status="res.status" kind="reservation" /> <StatusBadge v-if="res.area_type === 'hall' && res.layout_status" :status="res.layout_status" kind="layout" /></div>
        </div>
        <div class="page-heading__actions">
          <RouterLink class="btn btn--ghost" to="/reservations"><AppIcon name="arrowLeft" :size="17" />返回我的预约</RouterLink>
          <RouterLink v-if="canEdit(res)" class="btn btn--primary" :to="editHref(res)"><AppIcon name="edit" :size="17" />{{ res.status === 'needs_adjust' ? '调整并重新提交' : '继续编辑' }}</RouterLink>
          <button v-if="canCancel(res)" type="button" class="btn btn--danger-ghost" data-detail-cancel :disabled="cancelling" :aria-busy="cancelling ? 'true' : undefined" @click="cancelOne"><span v-if="cancelling" class="spinner spinner--sm" aria-hidden="true"></span><AppIcon v-else name="x" :size="17" />{{ cancelling ? '处理中…' : '取消预约' }}</button>
          <RouterLink v-if="order" class="btn btn--ink" :to="'/print/order/' + res.id"><AppIcon name="printer" :size="17" />查看摆放单 / 打印</RouterLink>
        </div>
      </div>

      <NoticeBox v-if="guidance" :tone="guidance.tone" :title="guidance.title" :text="guidance.text" />

      <div class="split" style="margin-top:18px;">
        <div class="stack">
          <section class="card card--pad">
            <div class="section-title-sm"><AppIcon name="calendar" :size="19" /> 预约信息</div>
            <dl class="detail-list mt-2">
              <div class="detail-list__item"><dt>日期</dt><dd>{{ fmtDate(res.start_time) }}</dd></div>
              <div class="detail-list__item"><dt>时间段</dt><dd>{{ fmtTimeRange(res.start_time, res.end_time) }}</dd></div>
              <div class="detail-list__item"><dt>人数</dt><dd>{{ res.party_size }} 人</dd></div>
              <div class="detail-list__item"><dt>区域 / 包厢</dt><dd>{{ res.area_type === 'hall' ? '大厅' : (res.room_name || '—') }}</dd></div>
              <div class="detail-list__item"><dt>布置方式</dt><dd>{{ templateLine }}</dd></div>
              <div class="detail-list__item"><dt>桌椅数量</dt><dd>{{ counts.tables }} 张桌 · {{ counts.chairs }} 把椅</dd></div>
              <div class="detail-list__item"><dt>提交时间</dt><dd>{{ fmtDateTimeFull(res.created_at) }}</dd></div>
              <div class="detail-list__item"><dt>最近更新</dt><dd>{{ fmtDateTimeFull(res.updated_at) }}</dd></div>
            </dl>
          </section>

          <section class="card card--pad">
            <div class="section__head"><div><div class="section-title-sm"><AppIcon name="layout" :size="19" /> 布局快照（只读）</div><p class="help-text">这是提交时保存的布局；后续修改商家模板或大厅基准布局不会改变这份快照。</p></div></div>
            <div class="layout-frame">
              <LayoutPreview :layout="layout || { width: 100, height: 100, items: [] }" :theme="theme" :show-grid="true" :label="areaTitle(res) + '预约布局快照'" />
              <div class="layout-frame__caption">
                <span>场地 {{ layout?.width }} × {{ layout?.height }} · {{ counts.tables }} 张桌 · {{ counts.chairs }} 把椅</span>
                <span><template v-if="info"><span v-if="info.analysis.outOfBounds.length" class="badge badge--danger">{{ info.analysis.outOfBounds.length }} 个越界</span><span v-else class="badge badge--success">边界正常</span>{{ ' ' }}<span v-if="info.analysis.severeOverlaps.length" class="badge badge--danger">{{ info.analysis.severeOverlaps.length }} 组严重重叠</span><span v-else-if="info.analysis.overlaps.length" class="badge badge--attention">{{ info.analysis.overlaps.length }} 组轻微重叠</span><span v-else class="badge badge--success">无重叠</span></template></span>
              </div>
            </div>
          </section>

          <section v-if="hasNotes" class="card card--pad">
            <div class="section-title-sm"><AppIcon name="info" :size="19" /> 备注与状态记录</div>
            <div class="timeline-notes mt-2">
              <div v-if="res.note" class="timeline-note"><strong>我的备注</strong>{{ res.note }}</div>
              <div v-if="res.merchant_note" class="timeline-note timeline-note--merchant"><strong>商家备注</strong>{{ res.merchant_note }}</div>
              <div v-if="order" class="timeline-note"><strong>工作人员摆放单 #{{ order.id }} · {{ orderStatusLabel }}</strong>{{ order.merchant_note ? order.merchant_note : '可在摆放单页面打印或导出 JSON。' }}</div>
            </div>
          </section>
        </div>
        <aside class="sticky-side">
          <div class="summary-card">
            <div class="summary-title"><AppIcon name="clipboard" :size="18" /> 接下来</div>
            <p class="help-text">{{ nextSteps }}</p>
            <RouterLink v-if="order" class="btn btn--ink btn--block" :to="'/print/order/' + res.id"><AppIcon name="printer" :size="17" />打开摆放单</RouterLink>
            <RouterLink class="btn btn--ghost btn--block" to="/reservations"><AppIcon name="arrowLeft" :size="17" />返回我的预约</RouterLink>
          </div>
        </aside>
      </div>
    </template>
  </div>
</template>
