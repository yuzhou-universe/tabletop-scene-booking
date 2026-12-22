<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { api } from '../lib/api.js';
import { AREA_LABEL, esc, fmtDate, fmtDateTime, fmtTimeRange } from '../lib/ui.js';
import { showToast } from '../stores/toast.js';
import { confirmDialog } from '../stores/confirm.js';
import AppIcon from '../components/AppIcon.vue';
import EmptyState from '../components/EmptyState.vue';
import LayoutPreview from '../components/LayoutPreview.vue';
import LoadingBlock from '../components/LoadingBlock.vue';
import PageHeading from '../components/PageHeading.vue';
import StatCard from '../components/StatCard.vue';
import StatusBadge from '../components/StatusBadge.vue';

const FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'pending_merchant', label: '待确认' },
  { key: 'confirmed', label: '已确认' },
  { key: 'needs_adjust', label: '需调整' },
  { key: 'draft', label: '草稿' },
  { key: 'completed', label: '已完成' },
  { key: 'rejected', label: '已拒绝' },
  { key: 'cancelled', label: '已取消' }
];

function themeFor(res) { return res.area_type === 'hall' ? 'hall' : (res.room_theme || 'forest'); }
function areaTitle(res) { return res.area_type === 'hall' ? '大厅 · 心仪摆放偏好' : (res.room_name || '包厢预约'); }
function editHref(res) {
  if (res.area_type === 'hall') return '/hall?edit=' + res.id;
  return '/rooms/' + res.room_id + '?edit=' + res.id;
}
function canEdit(res) { return res.status === 'draft' || res.status === 'needs_adjust'; }
function canCancel(res) { return res.status === 'draft' || res.status === 'pending_merchant' || res.status === 'needs_adjust'; }
function layoutOf(res) { return res.layout || res.layout_json; }

const rows = ref([]);
const loading = ref(true);
const error = ref('');
const activeFilter = ref('all');
const cancellingId = ref(null);
// 旧版在取消成功后会移除统计卡片区域，这里保持一致。
const statsVisible = ref(true);
let disposed = false;

const counts = computed(() => {
  const result = { all: rows.value.length };
  rows.value.forEach((row) => { result[row.status] = (result[row.status] || 0) + 1; });
  return result;
});
const tabs = computed(() => FILTERS.filter((f) => f.key === 'all' || counts.value[f.key]));
const visibleRows = computed(() => activeFilter.value === 'all' ? rows.value : rows.value.filter((r) => r.status === activeFilter.value));
const activeFilterLabel = computed(() => FILTERS.find((f) => f.key === activeFilter.value)?.label || activeFilter.value);

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const data = await api('/api/reservations/my');
    if (disposed) return;
    rows.value = Array.isArray(data) ? data : [];
    statsVisible.value = true;
  } catch (err) {
    if (disposed) return;
    error.value = err.message || '请稍后再试';
  } finally {
    if (!disposed) loading.value = false;
  }
}

async function cancelOne(target) {
  if (cancellingId.value) return;
  const id = target.id;
  const ok = await confirmDialog({
    title: '取消这条预约？',
    message: '预约 #' + id + '（' + esc(areaTitle(target)) + '）取消后状态会变为“已取消”，不能恢复。',
    confirmLabel: '确认取消预约',
    cancelLabel: '再想想',
    tone: 'danger'
  });
  if (!ok || disposed) return;
  cancellingId.value = id;
  try {
    const updated = await api('/api/reservations/' + id + '/cancel', { method: 'POST' });
    if (disposed) return;
    rows.value = rows.value.map((r) => (r.id === id ? updated : r));
    showToast('预约已取消。', 'success');
    statsVisible.value = false;
  } catch (err) {
    if (disposed) return;
    showToast(err.message || '取消失败，请稍后重试。', 'error');
  } finally {
    if (!disposed) cancellingId.value = null;
  }
}

onMounted(load);
onBeforeUnmount(() => { disposed = true; });
</script>
<template>
  <div class="page">
    <LoadingBlock v-if="loading" text="正在读取我的预约…" />

    <EmptyState v-else-if="error" icon-name="alert" title="我的预约没有加载出来" :text="error">
      <button type="button" class="btn btn--primary" data-retry-my @click="load"><AppIcon name="refresh" :size="17" />重新加载</button>
    </EmptyState>

    <template v-else>
      <PageHeading eyebrow="MY RESERVATIONS" title="我的预约" lead="这里保存了每一次大厅摆放偏好和包厢布局的快照。待确认、需调整和草稿预约可以取消或修改；历史预约保留只读记录。">
        <template #actions>
          <RouterLink class="btn btn--primary" to="/hall"><AppIcon name="layout" :size="17" />预约大厅</RouterLink>
          <RouterLink class="btn btn--soft" to="/rooms"><AppIcon name="door" :size="17" />预约包厢</RouterLink>
        </template>
      </PageHeading>

      <div v-if="statsVisible" class="stat-grid">
        <StatCard label="全部预约" :value="rows.length" hint="包含草稿与历史预约" icon-name="clipboard" />
        <StatCard label="待商家确认" :value="counts.pending_merchant || 0" hint="商家确认、拒绝或要求调整" icon-name="clock" />
        <StatCard label="需调整" :value="counts.needs_adjust || 0" hint="根据商家备注修改后重新提交" icon-name="edit" />
        <StatCard label="已确认" :value="counts.confirmed || 0" hint="到时可查看摆放单与布局快照" icon-name="check" />
      </div>

      <div id="my-reservations-area">
        <template v-if="rows.length">
          <div class="tab-list" role="tablist" aria-label="按预约状态筛选">
            <button v-for="f in tabs" :key="f.key" type="button" :class="{ 'is-active': activeFilter === f.key }" :data-res-filter="f.key" @click="activeFilter = f.key">{{ f.label }}<span class="tab-list__count">{{ counts[f.key] || 0 }}</span></button>
          </div>
          <div class="mt-2">
            <div v-if="!visibleRows.length" class="card card--pad">
              <EmptyState icon-name="filter" :title="'没有“' + activeFilterLabel + '”状态的预约'" text="切换其他状态，或查看全部预约。">
                <button type="button" class="btn btn--soft btn--sm" data-res-show-all @click="activeFilter = 'all'">查看全部预约</button>
              </EmptyState>
            </div>
            <div v-else class="reservations-list">
              <article v-for="res in visibleRows" :key="res.id" class="res-card" :data-res-id="res.id">
                <RouterLink class="res-card__thumb" :to="'/reservations/' + res.id" :aria-label="'查看预约 ' + res.id + ' 的布局快照'">
                  <LayoutPreview v-if="layoutOf(res)" :layout="layoutOf(res)" :theme="themeFor(res)" :show-grid="false" :label="areaTitle(res) + '布局快照缩略图'" />
                </RouterLink>
                <div class="res-card__main">
                  <div class="res-card__top">
                    <span class="chip chip--brand"><AppIcon :name="res.area_type === 'hall' ? 'layout' : 'door'" :size="13" /> {{ AREA_LABEL[res.area_type] || res.area_type }}</span>
                    <h3 class="res-card__title">{{ areaTitle(res) }}</h3>
                    <StatusBadge :status="res.status" kind="reservation" />
                    <StatusBadge v-if="res.area_type === 'hall' && res.layout_status" :status="res.layout_status" kind="layout" />
                    <span v-if="res.layout_order_id" class="badge badge--info"><AppIcon name="printer" :size="13" /> 有摆放单</span>
                  </div>
                  <div class="res-card__meta">
                    <span><AppIcon name="calendar" :size="14" />{{ fmtDate(res.start_time) }} · {{ fmtTimeRange(res.start_time, res.end_time) }}</span>
                    <span><AppIcon name="users" :size="14" />{{ res.party_size }} 人</span>
                    <span v-if="res.template_name"><AppIcon name="layout" :size="14" />模板：{{ res.template_name }}</span>
                    <span v-else><AppIcon name="layout" :size="14" />{{ res.area_type === 'hall' ? '摆放偏好单' : '自定义布局' }}</span>
                    <span><AppIcon name="table" :size="14" />{{ res.table_count }} 桌</span>
                    <span><AppIcon name="chair" :size="14" />{{ res.chair_count }} 椅</span>
                    <span><AppIcon name="clock" :size="14" />提交于 {{ fmtDateTime(res.created_at) }}</span>
                  </div>
                  <div v-if="res.merchant_note" class="res-card__note"><AppIcon name="info" :size="13" /> 商家备注：{{ res.merchant_note }}</div>
                  <div v-else-if="res.note" class="res-card__note"><AppIcon name="edit" :size="13" /> 我的备注：{{ res.note }}</div>
                  <div class="res-card__id">预约 #{{ res.id }} · 更新于 {{ fmtDateTime(res.updated_at) }}</div>
                </div>
                <div class="res-card__side">
                  <div class="res-card__actions">
                    <RouterLink class="btn btn--soft btn--sm" :to="'/reservations/' + res.id"><AppIcon name="eye" :size="16" />查看布局</RouterLink>
                    <RouterLink v-if="canEdit(res)" class="btn btn--ghost btn--sm" :to="editHref(res)"><AppIcon name="edit" :size="15" />{{ res.status === 'needs_adjust' ? '调整并重新提交' : '继续编辑' }}</RouterLink>
                    <button v-if="canCancel(res)" type="button" class="btn btn--ghost btn--sm" :data-cancel-id="res.id" :disabled="cancellingId === res.id" :aria-busy="cancellingId === res.id ? 'true' : undefined" @click="cancelOne(res)"><span v-if="cancellingId === res.id" class="spinner spinner--sm" aria-hidden="true"></span><AppIcon v-else name="x" :size="15" />{{ cancellingId === res.id ? '处理中…' : '取消预约' }}</button>
                  </div>
                </div>
              </article>
            </div>
          </div>
        </template>
        <EmptyState v-else icon-name="calendar" title="还没有预约" text="先去布置一场大厅的心仪摆放，或挑一间主题包厢吧。">
          <RouterLink class="btn btn--primary" to="/hall"><AppIcon name="layout" :size="17" />预约大厅</RouterLink>
          <RouterLink class="btn btn--soft" to="/rooms"><AppIcon name="door" :size="17" />预约包厢</RouterLink>
        </EmptyState>
      </div>
    </template>
  </div>
</template>
