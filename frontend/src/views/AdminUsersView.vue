<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute } from 'vue-router';
import { api } from '../lib/api.js';
import { fmtDateTime, ROLE_LABEL } from '../lib/ui.js';
import AppIcon from '../components/AppIcon.vue';
import PageHeading from '../components/PageHeading.vue';
import StatCard from '../components/StatCard.vue';
import EmptyState from '../components/EmptyState.vue';
import LoadingBlock from '../components/LoadingBlock.vue';

const TABS = [
  { value: 'all', label: '全部' },
  { value: 'tourist', label: '游客' },
  { value: 'merchant', label: '商家' },
  { value: 'admin', label: '管理员' }
];
const ROLE_TONE = { tourist: 'info', merchant: 'attention', admin: 'success' };

const route = useRoute();
function firstQuery(value) { return Array.isArray(value) ? (value[0] || '') : (value || ''); }
function normalizeRole(value) {
  const q = firstQuery(value) || 'all';
  return ['all', 'tourist', 'merchant', 'admin'].includes(q) ? q : 'all';
}

const loading = ref(true);
const loadError = ref(null);
const users = ref([]);
const state = reactive({ role: normalizeRole(route.query.role), keyword: '' });

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    const data = await api('/api/admin/users');
    users.value = Array.isArray(data) ? data : [];
    loading.value = false;
  } catch (err) {
    loadError.value = { title: '用户列表没有加载出来', text: err.message || '请确认后端服务已启动后重试。' };
    loading.value = false;
  }
}

onMounted(load);

function countRole(role) {
  return users.value.filter((u) => u.role === role).length;
}
function tabCount(value) {
  return value === 'all' ? users.value.length : countRole(value);
}
const rows = computed(() => {
  const q = state.keyword.trim().toLowerCase();
  return users.value.filter((u) => (state.role === 'all' || u.role === state.role)
    && (!q || ((u.username ?? '') + ' #' + u.id).toLowerCase().includes(q)));
});
const countText = computed(() => '显示 ' + rows.value.length + ' / 共 ' + users.value.length + ' 位用户');

function resetFilters() {
  state.role = 'all';
  state.keyword = '';
}
</script>
<template>
  <div v-if="loading" class="page">
    <LoadingBlock text="正在读取用户列表…" />
  </div>

  <div v-else-if="loadError" class="page">
    <EmptyState icon-name="alert" :title="loadError.title" :text="loadError.text">
      <button type="button" class="btn btn--primary" data-retry-page @click="load"><AppIcon name="refresh" :size="17" />重新加载</button>
    </EmptyState>
  </div>

  <div v-else class="page page--wide">
    <PageHeading eyebrow="USERS" title="用户列表" lead="查看系统中所有演示账号及其角色、注册时间和预约数量。账号权限由角色控制：游客可预约，商家管理场地，管理员审核并处理异常。">
      <template #actions>
        <RouterLink class="btn btn--ghost" to="/admin"><AppIcon name="arrowLeft" :size="17" />返回总览</RouterLink>
      </template>
    </PageHeading>

    <div class="stat-grid" id="admin-users-stats">
      <StatCard label="全部账号" :value="users.length" hint="系统内所有角色" icon-name="users" />
      <StatCard label="游客" :value="countRole('tourist')" hint="可提交与修改自己的预约" icon-name="user" />
      <StatCard label="商家" :value="countRole('merchant')" hint="管理场地、模板与预约" icon-name="door" />
      <StatCard label="管理员" :value="countRole('admin')" hint="审核模板与处理异常" icon-name="shield" />
    </div>

    <div class="tab-list" id="admin-users-tabs">
      <button v-for="tab in TABS" :key="tab.value" type="button" role="tab" :aria-selected="state.role === tab.value" :class="{ 'is-active': state.role === tab.value }" :data-admin-user-tab="tab.value" @click="state.role = tab.value">{{ tab.label }}<span class="tab-list__count">{{ tabCount(tab.value) }}</span></button>
    </div>

    <div class="filter-bar mt-1">
      <label class="field grow"><span class="field__label">搜索用户</span><input class="input input--sm" id="admin-users-keyword" type="search" v-model="state.keyword" placeholder="按用户名或用户编号搜索"></label>
    </div>
    <p class="help-text" id="admin-users-count">{{ countText }}</p>

    <div class="table-wrap mt-1" id="admin-users-wrap" :hidden="!rows.length">
      <table class="data-table">
        <thead><tr><th>用户</th><th>角色</th><th>注册时间</th><th>预约数</th><th class="col-actions">操作</th></tr></thead>
        <tbody id="admin-users-body">
          <tr v-for="u in rows" :key="u.id">
            <td>
              <div class="cell-title"><span class="avatar-letter" aria-hidden="true">{{ String(u.username || '?').slice(0, 1).toUpperCase() }}</span> {{ u.username }}</div>
              <span class="cell-sub">用户 #{{ u.id }}</span>
            </td>
            <td><span class="badge" :class="'badge--' + (ROLE_TONE[u.role] || 'neutral')">{{ ROLE_LABEL[u.role] || u.role }}</span></td>
            <td>{{ fmtDateTime(u.created_at) }}</td>
            <td><strong>{{ u.reservation_count ?? 0 }}</strong> 笔</td>
            <td class="col-actions"><RouterLink class="btn btn--ghost btn--sm" :to="'/admin/audit?user_id=' + u.id"><AppIcon name="activity" :size="15" />查看日志</RouterLink></td>
          </tr>
        </tbody>
      </table>
    </div>

    <div id="admin-users-empty">
      <EmptyState v-if="!rows.length" icon-name="users" title="没有符合条件的用户" text="换一个角色或关键词再试试。">
        <button type="button" class="btn btn--soft btn--sm" data-admin-users-clear @click="resetFilters">重置筛选</button>
      </EmptyState>
    </div>
  </div>
</template>
