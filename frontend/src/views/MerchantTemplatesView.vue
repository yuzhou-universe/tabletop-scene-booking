<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { api } from '../lib/api.js';
import { fmtDateTime } from '../lib/ui.js';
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

const STATUS_TABS = [
  ['all', '全部模板'], ['draft', '草稿'], ['pending_review', '待审核'], ['published', '已上架'], ['rejected', '已驳回']
];

const route = useRoute();
const loading = ref(true);
const loadError = ref('');
const templates = ref([]);
const rooms = ref([]);
let disposed = false;

function queryRoom(value) { return Array.isArray(value) ? String(value[0] || '') : String(value || ''); }
const filters = reactive({ status: 'all', room: queryRoom(route.query.room), keyword: '' });

const stats = computed(() => {
  const list = templates.value;
  const c = (status) => list.filter((t) => t.status === status).length;
  return { total: list.length, draft: c('draft'), pending: c('pending_review'), published: c('published'), rejected: c('rejected') };
});

const tabs = computed(() => STATUS_TABS.map(([value, label]) => ({
  value,
  label,
  count: value === 'all' ? templates.value.length : templates.value.filter((t) => t.status === value).length
})));

const filteredTemplates = computed(() => {
  const q = filters.keyword.trim().toLowerCase();
  return templates.value.filter((t) => {
    if (filters.status !== 'all' && t.status !== filters.status) return false;
    if (filters.room && String(t.room_id) !== String(filters.room)) return false;
    if (q && !(String(t.name || '') + ' ' + String(t.description || '') + ' ' + String(t.room_name || '')).toLowerCase().includes(q)) return false;
    return true;
  });
});

const countText = computed(() => '显示 ' + filteredTemplates.value.length + ' / 共 ' + templates.value.length + ' 个模板');

function isEditable(t) { return t.status === 'draft' || t.status === 'rejected'; }
function resetFilters() { filters.status = 'all'; filters.room = ''; filters.keyword = ''; }
function syncRoomFilter() {
  if (filters.room && !rooms.value.some((r) => String(r.id) === String(filters.room))) filters.room = '';
}

/* ---------- 预览弹窗 ---------- */
const previewState = reactive({ open: false, template: null });
const previewTitle = computed(() => (previewState.template ? '模板预览 · ' + previewState.template.name : '模板预览'));
function openPreview(t) { previewState.template = t; previewState.open = true; }

/* ---------- 提交审核 ---------- */
const submittingId = ref(null);
const submitError = reactive({ open: false, message: '' });

async function submitForReview(t) {
  if (submittingId.value === t.id) return;
  const ok = await confirmDialog({
    title: '提交模板给管理员审核？',
    message: '模板「' + t.name + '」会进入“待审核”。审核期间不能编辑；通过后就会在游客的包厢预约页展示。',
    confirmLabel: '提交审核',
    cancelLabel: '再检查一下'
  });
  if (!ok || disposed) return;
  submittingId.value = t.id;
  try {
    await api('/api/merchant/templates/' + t.id + '/submit', { method: 'POST' });
    if (disposed) return;
    showToast('模板已提交给管理员审核。', 'success');
    await reload();
  } catch (err) {
    if (disposed) return;
    submitError.message = err.message || '请稍后重试';
    submitError.open = true;
  } finally {
    if (submittingId.value === t.id) submittingId.value = null;
  }
}

/* ---------- 加载数据 ---------- */
async function fetchTemplates() {
  const [templateList, roomList] = await Promise.all([api('/api/merchant/templates'), api('/api/merchant/rooms')]);
  return {
    templates: Array.isArray(templateList) ? templateList : [],
    rooms: Array.isArray(roomList) ? roomList : []
  };
}

async function load() {
  loading.value = true;
  loadError.value = '';
  try {
    const result = await fetchTemplates();
    if (disposed) return;
    templates.value = result.templates;
    rooms.value = result.rooms;
    syncRoomFilter();
  } catch (err) {
    if (disposed) return;
    loadError.value = err.message || '请稍后再试';
  } finally {
    if (!disposed) loading.value = false;
  }
}

async function reload() {
  try {
    const result = await fetchTemplates();
    if (disposed) return;
    templates.value = result.templates;
    rooms.value = result.rooms;
    syncRoomFilter();
  } catch (err) {
    if (disposed) return;
    showToast('刷新失败：' + (err.message || '请稍后重试'), 'error', 5000);
  }
}

watch(() => route.query.room, (value) => {
  const next = queryRoom(value);
  filters.room = rooms.value.some((r) => String(r.id) === next) ? next : '';
});

onMounted(load);
onBeforeUnmount(() => { disposed = true; });
</script>
<template>
  <div v-if="loading" class="page">
    <LoadingBlock text="正在读取包厢模板…" />
  </div>

  <div v-else-if="loadError" class="page">
    <EmptyState icon-name="alert" title="模板管理没有加载出来" :text="loadError">
      <button type="button" class="btn btn--primary" data-retry-tpl @click="load"><AppIcon name="refresh" :size="17" />重新加载</button>
    </EmptyState>
  </div>

  <div v-else class="page page--wide">
    <PageHeading
      eyebrow="ROOM TEMPLATES"
      title="包厢模板管理"
      lead="为包厢设计可重复使用的布局：草稿可继续编辑，提交后等待管理员审核；审核通过才会出现在游客的模板卡片中。游客也可以基于模板副本自行定制。"
    >
      <template #actions>
        <RouterLink class="btn btn--ghost" to="/merchant"><AppIcon name="arrowLeft" :size="17" />返回工作台</RouterLink>
        <RouterLink class="btn btn--primary" to="/merchant/templates/new"><AppIcon name="plus" :size="17" />新建模板</RouterLink>
      </template>
    </PageHeading>

    <div class="stat-grid" id="tpl-stats">
      <StatCard label="模板总数" :value="stats.total" hint="含草稿、审核中和已上架" icon-name="layout" />
      <StatCard label="草稿" :value="stats.draft" hint="可以继续编辑并提交审核" icon-name="edit" />
      <StatCard label="等待审核" :value="stats.pending" hint="管理员审核前不会展示给游客" icon-name="clock" />
      <StatCard label="已上架" :value="stats.published" hint="游客预约包厢时可直接选择" icon-name="check" />
    </div>

    <div id="tpl-notice">
      <NoticeBox v-if="stats.rejected" tone="danger" :title="'有 ' + stats.rejected + ' 个模板被驳回'" text="请查看卡片中的审核说明，编辑修正后重新提交审核。" />
    </div>

    <section class="section">
      <div class="tab-list" id="tpl-tabs" role="tablist" aria-label="按审核状态筛选模板">
        <button
          v-for="tab in tabs"
          :key="tab.value"
          type="button"
          role="tab"
          :class="filters.status === tab.value ? 'is-active' : ''"
          :data-tpl-tab="tab.value"
          :aria-selected="filters.status === tab.value ? 'true' : 'false'"
          @click="filters.status = tab.value"
        >{{ tab.label }}<span class="tab-list__count">{{ tab.count }}</span></button>
      </div>

      <div class="filter-bar mt-1">
        <label class="field">
          <span class="field__label">包厢</span>
          <select class="input input--sm" id="tpl-room-filter" v-model="filters.room">
            <option value="">全部包厢</option>
            <option v-for="r in rooms" :key="r.id" :value="String(r.id)">{{ r.name }}</option>
          </select>
        </label>
        <label class="field grow">
          <span class="field__label">搜索模板</span>
          <input class="input input--sm" id="tpl-keyword" v-model="filters.keyword" type="search" placeholder="按模板名称或说明搜索">
        </label>
        <button type="button" class="btn btn--ghost btn--sm" id="tpl-reset" @click="resetFilters"><AppIcon name="refresh" :size="15" />重置筛选</button>
      </div>

      <p class="help-text" id="tpl-count">{{ countText }}</p>

      <div id="tpl-grid" class="template-grid mt-1">
        <template v-if="!templates.length">
          <EmptyState icon-name="layout" title="还没有包厢模板" text="先为已创建的包厢设计一份桌椅布局，再提交管理员审核上架。">
            <RouterLink class="btn btn--primary" to="/merchant/templates/new"><AppIcon name="plus" :size="17" />新建模板</RouterLink>
          </EmptyState>
        </template>
        <template v-else-if="!filteredTemplates.length">
          <div class="card card--pad" style="grid-column:1/-1;">
            <EmptyState icon-name="filter" title="没有符合条件的模板" text="切换审核状态、包厢或关键词后再试试。">
              <button type="button" class="btn btn--soft btn--sm" data-tpl-clear @click="resetFilters">重置筛选</button>
            </EmptyState>
          </div>
        </template>
        <template v-else>
          <article v-for="t in filteredTemplates" :key="t.id" class="card template-card" :data-template-card="t.id">
            <div class="template-card__visual">
              <LayoutPreview :layout="t.layout" :theme="t.room_theme || 'forest'" :label="t.name + '模板预览'" />
              <div class="template-card__badge"><StatusBadge :status="t.status" kind="template" /></div>
            </div>
            <div class="template-card__body">
              <div class="row row--between">
                <span class="chip"><AppIcon name="door" :size="13" /> {{ t.room_name || ('包厢 #' + t.room_id) }}</span>
                <span class="small muted">模板 #{{ t.id }}</span>
              </div>
              <h3 class="template-card__name">{{ t.name }}</h3>
              <p class="template-card__desc">{{ t.description || '商家还没有填写模板说明。' }}</p>
              <div class="template-card__facts">
                <span class="chip"><AppIcon name="users" :size="13" />适合 {{ t.capacity }} 人</span>
                <span class="chip">{{ t.table_count }} 桌 · {{ t.chair_count }} 椅</span>
              </div>
              <div v-if="t.review_note" class="review-note-box" :class="{ 'review-note-box--ok': t.status === 'published' }">
                <strong>{{ t.status === 'published' ? '审核通过说明' : '审核意见' }}</strong>{{ t.review_note }}
              </div>
              <p class="help-text">更新于 {{ fmtDateTime(t.updated_at) }}<template v-if="t.reviewed_by_name"> · 审核人：{{ t.reviewed_by_name }}</template></p>
              <div class="template-card__actions">
                <button type="button" class="btn btn--soft btn--sm" :data-tpl-preview="t.id" @click="openPreview(t)"><AppIcon name="eye" :size="15" />查看预览</button>
                <template v-if="isEditable(t)">
                  <RouterLink class="btn btn--ghost btn--sm" :to="'/merchant/templates/' + t.id + '/edit'"><AppIcon name="edit" :size="15" />编辑模板</RouterLink>
                  <button type="button" class="btn btn--primary btn--sm" :data-tpl-submit="t.id" :disabled="submittingId === t.id" :aria-busy="submittingId === t.id ? 'true' : undefined" @click="submitForReview(t)">
                    <span v-if="submittingId === t.id" class="spinner spinner--sm" aria-hidden="true"></span><AppIcon v-else name="check" :size="15" />{{ submittingId === t.id ? '处理中…' : (t.status === 'rejected' ? '重新提交审核' : '提交审核') }}
                  </button>
                </template>
                <span v-if="t.status === 'pending_review'" class="small muted">审核中，暂不可编辑</span>
                <span v-if="t.status === 'published'" class="small muted">已上架，游客可见</span>
              </div>
            </div>
          </article>
        </template>
      </div>
    </section>

    <!-- 模板预览 -->
    <AppModal :open="previewState.open" :title="previewTitle" size="xl" @update:open="previewState.open = $event">
      <template v-if="previewState.template">
        <div class="template-preview-large">
          <LayoutPreview :layout="previewState.template.layout" :theme="previewState.template.room_theme || 'forest'" :label="previewState.template.name + '模板大图预览'" show-grid />
        </div>
        <div class="detail-grid mt-2">
          <div>
            <div class="section-title-sm">{{ previewState.template.name }}</div>
            <p>{{ previewState.template.description || '暂无说明' }}</p>
            <p class="small muted">{{ previewState.template.room_name || '' }} · 适合 {{ previewState.template.capacity }} 人 · {{ previewState.template.table_count }} 桌 / {{ previewState.template.chair_count }} 椅</p>
          </div>
          <div>
            <div class="section-title-sm">审核信息</div>
            <p><StatusBadge :status="previewState.template.status" kind="template" /></p>
            <div v-if="previewState.template.review_note" class="review-note-box">{{ previewState.template.review_note }}</div>
          </div>
        </div>
      </template>
      <template #footer>
        <button type="button" class="btn btn--soft" data-preview-close @click="previewState.open = false">关闭预览</button>
      </template>
    </AppModal>

    <!-- 提交失败提示 -->
    <AppModal :open="submitError.open" title="模板还不能提交审核" size="sm" @update:open="submitError.open = $event">
      <NoticeBox tone="danger" title="提交没有成功" :text="submitError.message" />
      <template #footer>
        <button type="button" class="btn btn--primary" data-submit-error-close @click="submitError.open = false">知道了</button>
      </template>
    </AppModal>
  </div>
</template>
