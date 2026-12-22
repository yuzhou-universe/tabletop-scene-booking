<script setup>
import { computed, nextTick, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { api } from '../lib/api.js';
import { fmtDateTime, TEMPLATE_STATUS_META } from '../lib/ui.js';
import { showToast } from '../stores/toast.js';
import AppIcon from '../components/AppIcon.vue';
import PageHeading from '../components/PageHeading.vue';
import StatCard from '../components/StatCard.vue';
import StatusBadge from '../components/StatusBadge.vue';
import EmptyState from '../components/EmptyState.vue';
import LoadingBlock from '../components/LoadingBlock.vue';
import LayoutPreview from '../components/LayoutPreview.vue';
import AppModal from '../components/AppModal.vue';

const TPL_TABS = [
  { value: 'pending_review', label: '待审核' },
  { value: 'all', label: '全部模板' },
  { value: 'published', label: '已上架' },
  { value: 'rejected', label: '已驳回' },
  { value: 'draft', label: '草稿' }
];

const route = useRoute();
function firstQuery(value) { return Array.isArray(value) ? (value[0] || '') : (value || ''); }
function normalizeFilter(value) {
  const q = firstQuery(value);
  return q && (q === 'all' || TPL_TABS.some((tab) => tab.value === q)) ? q : 'pending_review';
}

const loading = ref(true);
const loadError = ref(null);
const templates = ref([]);
const filter = ref(normalizeFilter(route.query.status));

const reviewOpen = ref(false);
const reviewTpl = ref(null);
const reviewNote = ref('');
const reviewError = ref('');
const reviewBusy = ref('');
const reviewNoteEl = ref(null);

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    const data = await api('/api/admin/templates');
    templates.value = Array.isArray(data) ? data : [];
    loading.value = false;
  } catch (err) {
    loadError.value = { title: '模板审核队列没有加载出来', text: err.message || '请确认后端服务已启动后重试。' };
    loading.value = false;
  }
}

onMounted(load);

function countByStatus(status) {
  return templates.value.filter((t) => t.status === status).length;
}
function tabCount(value) {
  return value === 'all' ? templates.value.length : countByStatus(value);
}

const rows = computed(() => templates.value.filter((t) => filter.value === 'all' || t.status === filter.value));
const countText = computed(() => '显示 ' + rows.value.length + ' / 共 ' + templates.value.length + ' 份模板');
const reviewPending = computed(() => reviewTpl.value?.status === 'pending_review');
const reviewTitle = computed(() => reviewTpl.value ? (reviewPending.value ? '审核模板 · ' : '模板详情 · ') + reviewTpl.value.name : '模板审核');

async function reload() {
  try {
    const data = await api('/api/admin/templates');
    templates.value = Array.isArray(data) ? data : [];
  } catch (err) {
    showToast('刷新审核队列失败：' + (err.message || '请稍后重试'), 'error', 5000);
  }
}

function openReview(t) {
  reviewTpl.value = t;
  reviewNote.value = '';
  reviewError.value = '';
  reviewBusy.value = '';
  reviewOpen.value = true;
}

async function submitReview(status) {
  if (reviewBusy.value) return;
  const t = reviewTpl.value;
  if (!t) return;
  const note = reviewNote.value.trim();
  if (status === 'rejected' && !note) {
    reviewError.value = '驳回模板时请填写具体的审核意见，商家会据此修改。';
    await nextTick();
    reviewNoteEl.value?.focus();
    return;
  }
  reviewBusy.value = status;
  reviewError.value = '';
  try {
    await api('/api/admin/templates/' + t.id + '/review', { method: 'POST', body: { status, note } });
    reviewOpen.value = false;
    showToast(status === 'published' ? '模板已通过审核并上架。' : '模板已驳回，商家可以查看审核意见。', 'success');
    await reload();
  } catch (err) {
    reviewError.value = err.message || '审核没有成功，请稍后重试。';
    showToast(err.message || '审核没有成功。', 'error', 6000);
  } finally {
    reviewBusy.value = '';
  }
}
</script>
<template>
  <div v-if="loading" class="page">
    <LoadingBlock text="正在打开模板审核队列…" />
  </div>

  <div v-else-if="loadError" class="page">
    <EmptyState icon-name="alert" :title="loadError.title" :text="loadError.text">
      <button type="button" class="btn btn--primary" data-retry-page @click="load"><AppIcon name="refresh" :size="17" />重新加载</button>
    </EmptyState>
  </div>

  <div v-else class="page page--wide">
    <PageHeading eyebrow="TEMPLATE REVIEW" title="模板审核" lead="商家提交的包厢模板只有审核通过才会面向游客上架。通过前请预览布局和容量；驳回时请写下商家能执行的修改建议。">
      <template #actions>
        <RouterLink class="btn btn--ghost" to="/admin"><AppIcon name="arrowLeft" :size="17" />返回总览</RouterLink>
      </template>
    </PageHeading>

    <div class="stat-grid" id="admin-tpl-stats">
      <StatCard label="全部模板" :value="templates.length" hint="含所有审核状态" icon-name="layout" />
      <StatCard label="等待审核" :value="countByStatus('pending_review')" hint="需要管理员处理的队列" icon-name="clock" />
      <StatCard label="已上架" :value="countByStatus('published')" hint="游客现在可以查看并选择" icon-name="check" />
      <StatCard label="已驳回" :value="countByStatus('rejected')" hint="商家可修改后重新提交" icon-name="alert" />
    </div>

    <div class="tab-list" id="admin-tpl-tabs" role="tablist" aria-label="按模板审核状态筛选">
      <button v-for="tab in TPL_TABS" :key="tab.value" type="button" role="tab" :aria-selected="filter === tab.value" :class="{ 'is-active': filter === tab.value }" :data-admin-tpl-tab="tab.value" @click="filter = tab.value">{{ tab.label }}<span class="tab-list__count">{{ tabCount(tab.value) }}</span></button>
    </div>
    <p class="help-text mt-1" id="admin-tpl-count">{{ countText }}</p>

    <div class="template-grid mt-2" id="admin-tpl-grid">
      <template v-if="rows.length">
        <article v-for="t in rows" :key="t.id" class="card template-card" :data-admin-template="t.id">
          <div class="template-card__visual">
            <LayoutPreview :layout="t.layout || t.layout_json" :theme="t.room_theme || 'forest'" :show-grid="false" :label="t.name + '模板预览'" />
            <div class="template-card__badge"><StatusBadge :status="t.status" kind="template" /></div>
          </div>
          <div class="template-card__body">
            <div class="row row--between">
              <span class="chip"><AppIcon name="door" :size="13" /> {{ t.room_name || ('包厢 #' + t.room_id) }}</span>
              <span class="small muted">#{{ t.id }}</span>
            </div>
            <h3 class="template-card__name">{{ t.name }}</h3>
            <p class="template-card__desc">{{ t.description || '商家没有填写模板说明。' }}</p>
            <div class="template-card__facts">
              <span class="chip"><AppIcon name="users" :size="13" />适合 {{ t.capacity }} 人</span>
              <span class="chip">{{ t.table_count }} 桌 · {{ t.chair_count }} 椅</span>
            </div>
            <div v-if="t.review_note" class="review-note-box" :class="{ 'review-note-box--ok': t.status === 'published' }"><strong>{{ t.status === 'published' ? '通过说明' : '审核意见' }}</strong>{{ t.review_note }}</div>
            <p class="help-text">提交商家：{{ t.created_by_name || '—' }} · 更新于 {{ fmtDateTime(t.updated_at) }}<template v-if="t.reviewed_by_name"> · 审核人：{{ t.reviewed_by_name }}</template></p>
            <div class="template-card__actions">
              <button type="button" class="btn btn--sm" :class="t.status === 'pending_review' ? 'btn--primary' : 'btn--soft'" :data-admin-tpl-review="t.id" @click="openReview(t)"><AppIcon :name="t.status === 'pending_review' ? 'shield' : 'eye'" :size="15" />{{ t.status === 'pending_review' ? '查看详情并审核' : '查看详情' }}</button>
            </div>
          </div>
        </article>
      </template>
      <template v-else>
        <div class="card card--pad" style="grid-column:1/-1;">
          <EmptyState v-if="filter === 'pending_review'" icon-name="shield" title="当前没有待审核的模板" text="商家提交新的模板后会出现在这里。也可以查看其它审核状态。">
            <button type="button" class="btn btn--soft" data-admin-tpl-show-all @click="filter = 'all'">查看全部模板</button>
          </EmptyState>
          <EmptyState v-else icon-name="filter" title="这个状态下没有模板" text="切换其他审核状态查看已有记录。" />
        </div>
      </template>
    </div>

    <AppModal v-model:open="reviewOpen" :title="reviewTitle" size="lg">
      <template v-if="reviewTpl">
        <div class="template-preview-large">
          <LayoutPreview :layout="reviewTpl.layout || reviewTpl.layout_json" :theme="reviewTpl.room_theme || 'forest'" :show-grid="true" :label="reviewTpl.name + '模板大图预览'" />
        </div>
        <div class="kv-grid mt-2">
          <div class="kv">所属包厢<strong>{{ reviewTpl.room_name || ('#' + reviewTpl.room_id) }}</strong></div>
          <div class="kv">容纳人数<strong>{{ reviewTpl.capacity }} 人</strong></div>
          <div class="kv">桌椅数量<strong>{{ reviewTpl.table_count }} 桌 / {{ reviewTpl.chair_count }} 椅</strong></div>
          <div class="kv">提交商家<strong>{{ reviewTpl.created_by_name || '—' }}</strong></div>
          <div class="kv">当前状态<strong>{{ TEMPLATE_STATUS_META[reviewTpl.status]?.label || reviewTpl.status }}</strong></div>
          <div class="kv">更新时间<strong>{{ fmtDateTime(reviewTpl.updated_at) }}</strong></div>
        </div>
        <p class="mt-2">{{ reviewTpl.description || '商家没有填写模板说明。' }}</p>
        <div v-if="reviewTpl.review_note" class="review-note-box mt-2">{{ reviewTpl.review_note }}</div>
        <template v-if="reviewTpl.status === 'pending_review'">
          <label class="field mt-2"><span class="field__label">审核意见</span><textarea ref="reviewNoteEl" class="input" id="admin-review-note" v-model="reviewNote" rows="3" maxlength="500" placeholder="通过时可以选填，例如：布局清晰，同意上架；驳回时必须填写具体修改建议。"></textarea></label>
          <div id="admin-review-error" class="mt-1"><div v-if="reviewError" class="form-error" role="alert"><AppIcon name="alert" :size="18" /><span>{{ reviewError }}</span></div></div>
        </template>
      </template>
      <template #footer>
        <template v-if="reviewPending">
          <button type="button" class="btn btn--ghost" data-review-close @click="reviewOpen = false">取消</button>
          <button type="button" class="btn btn--danger" data-review-submit="rejected" :disabled="!!reviewBusy" :aria-busy="reviewBusy === 'rejected' ? 'true' : undefined" @click="submitReview('rejected')"><template v-if="reviewBusy === 'rejected'"><span class="spinner spinner--sm" aria-hidden="true"></span>处理中…</template><template v-else><AppIcon name="x" :size="16" />驳回模板</template></button>
          <button type="button" class="btn btn--primary" data-review-submit="published" :disabled="!!reviewBusy" :aria-busy="reviewBusy === 'published' ? 'true' : undefined" @click="submitReview('published')"><template v-if="reviewBusy === 'published'"><span class="spinner spinner--sm" aria-hidden="true"></span>处理中…</template><template v-else><AppIcon name="check" :size="16" />通过并上架</template></button>
        </template>
        <button v-else type="button" class="btn btn--soft" data-review-close @click="reviewOpen = false">关闭</button>
      </template>
    </AppModal>
  </div>
</template>
