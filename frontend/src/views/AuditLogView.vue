<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute } from 'vue-router';
import { api } from '../lib/api.js';
import { fmtDateTime, auditActionLabel, formatAuditDetail, ROLE_LABEL } from '../lib/ui.js';
import AppIcon from '../components/AppIcon.vue';
import PageHeading from '../components/PageHeading.vue';
import EmptyState from '../components/EmptyState.vue';
import LoadingBlock from '../components/LoadingBlock.vue';

const props = defineProps({ merchant: { type: Boolean, default: false } });

const TARGET_LABEL = { reservation: '预约', template: '模板', order: '摆放单', venue: '场地', room: '包厢', user: '用户' };

function auditIcon(action) {
  const a = String(action || '');
  if (a.startsWith('template.')) return 'layout';
  if (a.startsWith('reservation.')) return 'calendar';
  if (a.startsWith('order.')) return 'printer';
  if (a.startsWith('hall.')) return 'palette';
  if (a.startsWith('room.')) return 'door';
  if (a.startsWith('auth.')) return 'user';
  return 'activity';
}

const route = useRoute();
function firstQuery(value) { return Array.isArray(value) ? (value[0] || '') : (value || ''); }

const loading = ref(true);
const loadError = ref(null);
const logs = ref([]);
const users = ref([]);
const state = reactive({ action: '', userId: '', keyword: '' });
const pageTitle = computed(() => (props.merchant ? '场景审计日志' : '全局审计日志'));

function applyQueryState() {
  const rawAction = firstQuery(route.query.action) || '';
  const rawUserId = props.merchant ? '' : (firstQuery(route.query.user_id) || '');
  const validUser = !props.merchant && users.value.some((u) => String(u.id) === String(rawUserId));
  state.action = rawAction;
  state.userId = validUser ? String(rawUserId) : '';
  state.keyword = '';
}

let loadSeq = 0;
async function load() {
  const seq = ++loadSeq;
  loading.value = true;
  loadError.value = null;
  try {
    const logsPromise = props.merchant ? api('/api/merchant/audit-logs?limit=320') : api('/api/admin/audit-logs?limit=500');
    const usersPromise = props.merchant ? Promise.resolve([]) : api('/api/admin/users');
    const [logData, userData] = await Promise.all([logsPromise, usersPromise]);
    if (seq !== loadSeq) return;
    logs.value = Array.isArray(logData) ? logData : [];
    users.value = Array.isArray(userData) ? userData : [];
    applyQueryState();
    loading.value = false;
  } catch (err) {
    if (seq !== loadSeq) return;
    loadError.value = { title: '审计日志没有加载出来', text: err.message || '请确认后端服务已启动后重试。' };
    loading.value = false;
  }
}

onMounted(() => {
  if (typeof document !== 'undefined') document.title = pageTitle.value + ' · 回合桌游';
  load();
});

const actions = computed(() => {
  const list = Array.from(new Set(logs.value.map((l) => l.action || '')))
    .filter(Boolean)
    .sort((a, b) => String(auditActionLabel(a)).localeCompare(String(auditActionLabel(b)), 'zh-CN'));
  if (state.action && !list.includes(state.action)) list.push(state.action);
  return list;
});

const rows = computed(() => {
  const q = state.keyword.trim().toLowerCase();
  return logs.value.filter((l) => {
    if (state.action && l.action !== state.action) return false;
    if (state.userId && String(l.user_id) !== String(state.userId)) return false;
    if (!q) return true;
    const hay = [
      l.username, l.action, auditActionLabel(l.action), l.target_type, l.target_id,
      TARGET_LABEL[l.target_type] || '', formatAuditDetail(l.detail)
    ].filter((v) => v !== null && v !== undefined).join(' ').toLowerCase();
    return hay.includes(q);
  });
});

const countText = computed(() => '显示 ' + rows.value.length + ' / 已加载 ' + logs.value.length + ' 条'
  + (props.merchant ? ' · 仅包含本场景的商家操作' : ' · 最多显示最近 500 条'));

function reset() {
  state.action = '';
  state.userId = '';
  state.keyword = '';
}
</script>
<template>
  <div v-if="loading" class="page">
    <LoadingBlock text="正在读取审计日志…" />
  </div>

  <div v-else-if="loadError" class="page">
    <EmptyState icon-name="alert" :title="loadError.title" :text="loadError.text">
      <button type="button" class="btn btn--primary" data-retry-page @click="load"><AppIcon name="refresh" :size="17" />重新加载</button>
    </EmptyState>
  </div>

  <div v-else class="page page--wide">
    <PageHeading eyebrow="AUDIT TRAIL" :title="pageTitle" :lead="props.merchant ? '仅显示本场景相关的布局、模板、预约和摆放单操作记录，用于追溯审核与确认过程。' : '记录系统中的关键业务操作：审核、确认、取消、导出与打印等。可按操作类型、操作者或关键词筛选。'">
      <template #actions>
        <RouterLink class="btn btn--ghost" :to="props.merchant ? '/merchant' : '/admin'"><AppIcon name="arrowLeft" :size="17" />返回{{ props.merchant ? '工作台' : '总览' }}</RouterLink>
      </template>
    </PageHeading>

    <div class="filter-bar">
      <label class="field"><span class="field__label">操作类型</span>
        <select class="input input--sm" id="audit-action-filter" v-model="state.action">
          <option value="">全部操作</option>
          <option v-for="a in actions" :key="a" :value="a">{{ auditActionLabel(a) }} · {{ a }}</option>
        </select>
      </label>
      <label v-if="!props.merchant" class="field"><span class="field__label">操作者</span>
        <select class="input input--sm" id="audit-user-filter" v-model="state.userId">
          <option value="">全部操作者</option>
          <option v-for="u in users" :key="u.id" :value="String(u.id)">{{ u.username }}（{{ ROLE_LABEL[u.role] || u.role }}）</option>
        </select>
      </label>
      <label class="field grow"><span class="field__label">在已加载的日志中搜索</span><input class="input input--sm" id="audit-keyword" type="search" v-model="state.keyword" placeholder="用户名、对象编号或详情关键词"></label>
      <button type="button" class="btn btn--ghost btn--sm" id="audit-reset" @click="reset"><AppIcon name="refresh" :size="15" />重置筛选</button>
    </div>
    <p class="help-text" id="audit-count">{{ countText }}</p>

    <div class="table-wrap mt-1" id="audit-table-wrap" :hidden="!rows.length">
      <table class="data-table">
        <thead><tr><th>时间</th><th>操作者</th><th>动作</th><th>对象</th><th>详情</th></tr></thead>
        <tbody id="audit-body">
          <tr v-for="l in rows" :key="l.id">
            <td class="nowrap">{{ fmtDateTime(l.created_at) }}</td>
            <td><span class="cell-title">{{ l.username || '系统' }}</span><span class="cell-sub">用户 #{{ l.user_id ?? '—' }}</span></td>
            <td>
              <div class="audit-action"><span class="audit-action__tint"><AppIcon :name="auditIcon(l.action)" :size="15" /></span><span class="cell-title">{{ auditActionLabel(l.action) }}</span></div>
              <span class="cell-sub">{{ l.action }}</span>
            </td>
            <td><span class="chip">{{ (TARGET_LABEL[l.target_type] || l.target_type || '对象') + ' #' + (l.target_id ?? '—') }}</span></td>
            <td><div class="audit-table-detail"><template v-if="formatAuditDetail(l.detail)">{{ formatAuditDetail(l.detail) }}</template><span v-else class="muted">—</span></div></td>
          </tr>
        </tbody>
      </table>
    </div>

    <div id="audit-empty">
      <EmptyState v-if="!rows.length" icon-name="activity" :title="logs.length ? '没有符合条件的日志' : '还没有审计日志'" :text="logs.length ? '换一个操作类型、操作者或关键词再试试。' : '系统会在商家和游客操作后自动记录日志。'">
        <button v-if="logs.length" type="button" class="btn btn--soft btn--sm" data-audit-clear @click="reset">重置筛选</button>
      </EmptyState>
    </div>
  </div>
</template>
