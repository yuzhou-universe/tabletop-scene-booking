<script setup>
import { computed, onMounted, ref } from 'vue';
import { api } from '../lib/api.js';
import {
  fmtDateFull, fmtDateTime, auditActionLabel, formatAuditDetail,
  RESERVATION_STATUS_META, TEMPLATE_STATUS_META
} from '../lib/ui.js';
import { auth } from '../stores/auth.js';
import AppIcon from '../components/AppIcon.vue';
import PageHeading from '../components/PageHeading.vue';
import StatCard from '../components/StatCard.vue';
import EmptyState from '../components/EmptyState.vue';
import LoadingBlock from '../components/LoadingBlock.vue';

const loading = ref(true);
const loadError = ref(null);
const stats = ref(null);
const pendingTemplates = ref([]);
const logs = ref([]);

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    const [statsData, pendingData, logData] = await Promise.all([
      api('/api/admin/stats'),
      api('/api/admin/templates?status=pending_review'),
      api('/api/admin/audit-logs?limit=8')
    ]);
    stats.value = statsData || {};
    pendingTemplates.value = Array.isArray(pendingData) ? pendingData : [];
    logs.value = Array.isArray(logData) ? logData : [];
    loading.value = false;
  } catch (err) {
    loadError.value = { title: '管理总览没有加载出来', text: err.message || '请确认后端服务已启动后重试。' };
    loading.value = false;
  }
}

onMounted(load);

const rs = computed(() => stats.value?.reservations || {});
const byStatus = computed(() => rs.value.by_status || {});
const ts = computed(() => stats.value?.templates || {});
const tsBy = computed(() => ts.value.by_status || {});
const users = computed(() => stats.value?.users || {});
const byRole = computed(() => users.value.by_role || {});
const pendingTpl = computed(() => pendingTemplates.value.length);
const pendingRes = computed(() => (byStatus.value.pending_merchant || 0) + (byStatus.value.needs_adjust || 0));

function toBars(metaMap, counts) {
  return Object.keys(metaMap).map((key) => ({ label: metaMap[key].label, count: counts[key] || 0 }));
}
const statusBars = computed(() => toBars(RESERVATION_STATUS_META, byStatus.value));
const tplBars = computed(() => toBars(TEMPLATE_STATUS_META, tsBy.value));
const popularity = computed(() => (Array.isArray(stats.value?.room_popularity)
  ? stats.value.room_popularity.map((p) => ({ label: p.name || ('包厢 #' + p.room_id), count: p.count || 0 }))
  : []));
const barMax = (bars) => Math.max(1, ...bars.map((bar) => bar.count));
const barWidth = (bar, bars) => Math.round((bar.count / barMax(bars)) * 100) + '%';

const todoText = computed(() => (pendingTpl.value ? '有 ' + pendingTpl.value + ' 份模板等待审核。' : '')
  + (pendingRes.value ? ' 有 ' + pendingRes.value + ' 笔预约处于待确认或需调整状态。' : ''));
const todayText = fmtDateFull(new Date());
</script>
<template>
  <div v-if="loading" class="page page--wide">
    <LoadingBlock text="正在汇总后台数据…" />
  </div>

  <div v-else-if="loadError" class="page">
    <EmptyState icon-name="alert" :title="loadError.title" :text="loadError.text">
      <button type="button" class="btn btn--primary" data-retry-page @click="load"><AppIcon name="refresh" :size="17" />重新加载</button>
    </EmptyState>
  </div>

  <div v-else class="page page--wide">
    <PageHeading eyebrow="ADMIN CONSOLE" title="管理总览" lead="审核商家包厢模板、查看全部预约与用户、跟进异常和审计记录。管理员不替代商家的日常审核流程。">
      <template #actions>
        <RouterLink class="btn btn--soft" to="/admin/audit"><AppIcon name="activity" :size="17" />全局审计日志</RouterLink>
      </template>
    </PageHeading>

    <div class="dashboard-banner">
      <div>
        <h2>你好，{{ auth.user?.username }}</h2>
        <p>这里是「回合桌游」后台。先看需要你处理的事项，再查看数据分布。</p>
      </div>
      <div class="dashboard-banner__date"><span>今天</span><strong>{{ todayText }}</strong></div>
    </div>

    <div v-if="pendingTpl || pendingRes" class="todo-banner">
      <AppIcon name="alert" :size="19" />
      <span><strong>待处理事项：</strong>{{ todoText }}</span>
      <RouterLink v-if="pendingTpl" class="btn btn--primary btn--sm" to="/admin/templates">去审核模板</RouterLink>
      <RouterLink v-if="pendingRes" class="btn btn--soft btn--sm" to="/admin/reservations">查看预约</RouterLink>
    </div>
    <div v-else class="todo-banner" style="background:var(--brand-soft);border-color:#c9dfd0;color:var(--brand-deep);">
      <AppIcon name="check" :size="19" />
      <span><strong>目前没有需要处理的审核或异常事项。</strong></span>
    </div>

    <div class="stat-grid">
      <StatCard label="全部用户" :value="users.total ?? 0" :hint="'游客 ' + (byRole.tourist || 0) + ' · 商家 ' + (byRole.merchant || 0) + ' · 管理员 ' + (byRole.admin || 0)" icon-name="users" />
      <StatCard label="全部预约" :value="rs.total ?? 0" :hint="'大厅 ' + ((rs.by_area || {}).hall || 0) + ' · 包厢 ' + ((rs.by_area || {}).room || 0)" icon-name="calendar" />
      <StatCard label="待审核模板" :value="pendingTpl" :hint="'待审核 ' + (tsBy.pending_review || 0) + ' · 已上架 ' + (tsBy.published || 0)" icon-name="shield" />
      <StatCard label="未来已确认预约" :value="rs.upcoming_confirmed ?? 0" :hint="'共 ' + ((stats.rooms || {}).active ?? '') + ' / ' + ((stats.rooms || {}).total ?? '') + ' 个包厢营业中'" icon-name="check" />
    </div>

    <div class="chart-grid chart-grid--3">
      <div class="card chart-card">
        <h3>预约状态分布</h3>
        <p class="chart-card__sub">共 {{ rs.total ?? 0 }} 笔 · 查看各环节积压</p>
        <div class="bar-list">
          <div v-for="(bar, i) in statusBars" :key="i" class="bar-row">
            <span class="bar-row__label" :title="bar.label">{{ bar.label }}</span>
            <div class="bar-track"><div class="bar-fill" :style="{ width: barWidth(bar, statusBars) }"></div></div>
            <span class="bar-row__num">{{ bar.count }}</span>
          </div>
        </div>
      </div>
      <div class="card chart-card">
        <h3>模板审核状态</h3>
        <p class="chart-card__sub">共 {{ ts.total ?? 0 }} 份模板 · 审核通过后游客可见</p>
        <div class="bar-list">
          <div v-for="(bar, i) in tplBars" :key="i" class="bar-row">
            <span class="bar-row__label" :title="bar.label">{{ bar.label }}</span>
            <div class="bar-track"><div class="bar-fill" :style="{ width: barWidth(bar, tplBars) }"></div></div>
            <span class="bar-row__num">{{ bar.count }}</span>
          </div>
        </div>
      </div>
      <div class="card chart-card">
        <h3>包厢使用热度</h3>
        <p class="chart-card__sub">按已确认 + 已完成预约数统计</p>
        <div v-if="popularity.length" class="bar-list">
          <div v-for="(bar, i) in popularity" :key="i" class="bar-row">
            <span class="bar-row__label" :title="bar.label">{{ bar.label }}</span>
            <div class="bar-track"><div class="bar-fill" :style="{ width: barWidth(bar, popularity) }"></div></div>
            <span class="bar-row__num">{{ bar.count }}</span>
          </div>
        </div>
        <EmptyState v-else icon-name="door" title="还没有包厢数据" text="商家创建包厢后会显示在这里。" />
      </div>
    </div>

    <div class="grid grid--2 mt-3">
      <div class="card card--pad">
        <div class="row row--between">
          <div class="section-title-sm">最近操作</div>
          <RouterLink class="link-btn small" to="/admin/audit">查看全部日志 <AppIcon name="arrowRight" :size="14" /></RouterLink>
        </div>
        <div v-if="logs.length" class="activity-list">
          <div v-for="(a, i) in logs" :key="a.id ?? i" class="activity-item">
            <span class="activity-item__dot"></span>
            <div class="activity-item__main"><strong>{{ a.username || '系统' }}</strong> · {{ auditActionLabel(a.action) }}<div class="cell-sub">{{ formatAuditDetail(a.detail).slice(0, 130) }}</div></div>
            <span class="activity-item__time">{{ fmtDateTime(a.created_at) }}</span>
          </div>
        </div>
        <EmptyState v-else icon-name="activity" title="还没有审计日志" text="商家和游客的关键操作会记录在这里。" />
      </div>
      <div class="card card--pad">
        <div class="section-title-sm">后台快捷入口</div>
        <div class="btn-row mt-2">
          <RouterLink class="btn btn--primary btn--sm" to="/admin/templates"><AppIcon name="shield" :size="16" />模板审核</RouterLink>
          <RouterLink class="btn btn--soft btn--sm" to="/admin/reservations"><AppIcon name="calendar" :size="16" />全部预约</RouterLink>
          <RouterLink class="btn btn--soft btn--sm" to="/admin/users"><AppIcon name="users" :size="16" />用户列表</RouterLink>
          <RouterLink class="btn btn--soft btn--sm" to="/admin/audit"><AppIcon name="activity" :size="16" />审计日志</RouterLink>
        </div>
        <div class="kv-grid mt-3">
          <div class="kv">游客<strong>{{ byRole.tourist || 0 }}</strong></div>
          <div class="kv">商家<strong>{{ byRole.merchant || 0 }}</strong></div>
          <div class="kv">管理员<strong>{{ byRole.admin || 0 }}</strong></div>
        </div>
        <p class="help-text mt-2">数据生成于 {{ fmtDateTime(stats.generated_at) }}。统计随操作实时更新。</p>
      </div>
    </div>
  </div>
</template>
