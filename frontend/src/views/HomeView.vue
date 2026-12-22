<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { api } from '../lib/api.js';
import { auth } from '../stores/auth.js';
import { ROLE_LABEL, formatPrice } from '../lib/ui.js';
import { countLayout } from '../lib/layout.js';
import AppIcon from '../components/AppIcon.vue';
import LayoutPreview from '../components/LayoutPreview.vue';
import NoticeBox from '../components/NoticeBox.vue';
import LoadingBlock from '../components/LoadingBlock.vue';

const overview = ref(null);
const loading = ref(true);
const error = ref('');
const mine = ref([]);

const baseLayout = computed(() => overview.value?.base_layout || { width: overview.value?.hall_width || 960, height: overview.value?.hall_height || 620, items: [] });
const counts = computed(() => countLayout(baseLayout.value));
const openStatus = computed(() => overview.value ? overview.value.open_time + '–' + overview.value.close_time : '');

const features = [
  { iconName: 'layout', num: '01', title: '大厅 · 心仪的摆放偏好', text: '从商家基准布局开始，添加桌椅、拖动与旋转。你提交的是摆放偏好单，商家确认后会变成工作人员的摆放单。' },
  { iconName: 'door', num: '02', title: '包厢 · 模板或自行定制', text: '选择管理员已审核上架的主题模板，也可以在模板副本或空白画布上自由布置，布局将随预约一起保存。' },
  { iconName: 'clipboard', num: '03', title: '确认 · 一张可打印的摆放单', text: '商家确认后自动生成工作人员摆放单，包含预约信息、桌椅数量与布局快照，可打印或导出 JSON。' }
];
const steps = [
  ['选个时间', '挑选日期、开场与结束时间，填上预计人数。'],
  ['摆出心仪布局', '添加桌椅，拖动与旋转，检查库存与边界。'],
  ['等商家确认', '商家可确认、拒绝或请你调整后再提交。'],
  ['现场照单开桌', '确认即生成工作人员摆放单，可打印或导出 JSON。']
];

const roomViews = computed(() => (overview.value?.rooms || []).map((room) => {
  const templates = (overview.value.templates || []).filter((t) => t.room_id === room.id);
  return { ...room, templates, template: templates[0] || null };
}));

const summary = computed(() => {
  if (auth.user?.role !== 'tourist') return null;
  const list = mine.value;
  const pending = list.filter((r) => r.status === 'pending_merchant').length;
  const needs = list.filter((r) => r.status === 'needs_adjust').length;
  const upcoming = list.find((r) => r.status === 'confirmed');
  if (!pending && !needs && !upcoming) return null;
  return { pending, needs, upcoming };
});

const ctaTitle = computed(() => auth.user?.role === 'tourist' ? '你的下一次开局，想摆在哪里？' : !auth.user ? '准备好预约你的第一场桌游了吗？' : '场景已就绪，随时开始工作。');
const ctaCopy = computed(() => auth.user?.role === 'tourist' ? '大厅预约有库存与边界校验；提交后可在“我的预约”里随时查看布局快照。' : !auth.user ? '登录游客账号，领取属于你的心仪布局偏好单。' : '按角色导航在顶部，可随时查看预约、模板与审计日志。');

async function loadMine() {
  if (auth.user?.role !== 'tourist') { mine.value = []; return; }
  try { mine.value = await api('/api/reservations/my'); } catch { /* 首页摘要失败不阻塞主内容 */ }
}
async function load() {
  loading.value = true; error.value = '';
  try {
    overview.value = await api('/api/public/overview');
    await loadMine();
  } catch (err) {
    error.value = err.message || '无法连接服务器';
  } finally { loading.value = false; }
}
watch(() => auth.user?.id, () => { if (overview.value) loadMine(); });
onMounted(load);
function scrollToRooms() { document.getElementById('home-rooms')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
</script>
<template>
  <div class="page">
    <div v-if="loading" class="card card--pad"><LoadingBlock text="正在布置首页…" /></div>
    <div v-else-if="error" class="card card--pad" style="max-width:640px;margin:40px auto;text-align:center;">
      <div class="empty-state__icon" style="margin:0 auto 12px;"><AppIcon name="alert" :size="28" /></div>
      <h1 class="page-title" style="font-size:24px;">首页暂时没有加载出来</h1>
      <p class="page-lead" style="margin:8px auto 16px;">{{ error }}</p>
      <button type="button" class="btn btn--primary" @click="load"><AppIcon name="refresh" :size="17" />重新加载</button>
    </div>
    <template v-else-if="overview">
      <div v-if="auth.user" class="row row--between" style="margin-bottom:14px;">
        <span class="row"><span class="chip chip--brand"><AppIcon name="user" :size="14" />{{ ROLE_LABEL[auth.user.role] || '用户' }} · {{ auth.user.username }}</span></span>
        <span class="small muted">{{ auth.user.role === 'tourist' ? '把心仪的桌面摆出来吧。' : auth.user.role === 'merchant' ? '今天是处理预约与整理场景的一天。' : '所有模板与预约都在这里。' }}</span>
      </div>
      <NoticeBox v-if="summary" tone="info" style="margin-bottom:16px;">
        <div class="row row--between" style="gap:12px;flex-wrap:wrap;">
          <span>你好，{{ auth.user.username }}。<template v-if="summary.pending">有 <strong>{{ summary.pending }}</strong> 个预约在等商家确认。</template><template v-if="summary.needs"> 有 <strong>{{ summary.needs }}</strong> 个预约需要你调整。</template><template v-if="summary.upcoming"> 下一场已确认预约：{{ summary.upcoming.room_name || '大厅' }}。</template></span>
          <RouterLink class="btn btn--sm btn--primary" to="/reservations">查看我的预约 <AppIcon name="arrowRight" :size="16" /></RouterLink>
        </div>
      </NoticeBox>

      <section class="hero" aria-labelledby="hero-title">
        <div class="hero__copy">
          <span class="hero__eyebrow"><AppIcon name="pin" :size="14" />{{ overview.address || '城南店 · 仅设一个桌游场景' }}</span>
          <h1 id="hero-title">把喜欢的那一桌，<br><em>提前摆好。</em></h1>
          <p class="hero__lead">{{ overview.name }}是一间只做桌面游戏的场景：一个明亮的大厅，三间主题包厢。选好时间，再安排你们的桌椅与座位。</p>
          <div class="hero__actions">
            <template v-if="!auth.user">
              <RouterLink class="btn btn--primary btn--lg" :to="{ path: '/login', query: { next: '/hall' } }"><AppIcon name="calendar" :size="19" />登录后预约大厅</RouterLink>
              <button type="button" class="btn btn--ghost btn--lg" @click="scrollToRooms"><AppIcon name="door" :size="19" />看看主题包厢</button>
              <RouterLink class="btn btn--ghost btn--lg" to="/register"><AppIcon name="user" :size="19" />注册游客账号</RouterLink>
            </template>
            <template v-else-if="auth.user.role === 'tourist'">
              <RouterLink class="btn btn--primary btn--lg" to="/hall"><AppIcon name="calendar" :size="19" />预约大厅</RouterLink>
              <RouterLink class="btn btn--ghost btn--lg" to="/rooms"><AppIcon name="door" :size="19" />挑选主题包厢</RouterLink>
              <RouterLink class="btn btn--ghost btn--lg" to="/reservations"><AppIcon name="list" :size="19" />我的预约</RouterLink>
            </template>
            <template v-else-if="auth.user.role === 'merchant'">
              <RouterLink class="btn btn--primary btn--lg" to="/merchant"><AppIcon name="clipboard" :size="19" />进入商家工作台</RouterLink>
              <RouterLink class="btn btn--ghost btn--lg" to="/merchant/hall"><AppIcon name="layout" :size="19" />维护大厅布局</RouterLink>
            </template>
            <template v-else>
              <RouterLink class="btn btn--primary btn--lg" to="/admin"><AppIcon name="chart" :size="19" />进入管理员后台</RouterLink>
              <RouterLink class="btn btn--ghost btn--lg" to="/admin/templates"><AppIcon name="shield" :size="19" />审核包厢模板</RouterLink>
            </template>
          </div>
          <div class="hero__meta">
            <span><AppIcon name="clock" :size="15" />营业时间 {{ openStatus }}</span>
            <span><AppIcon name="table" :size="15" />大厅 {{ overview.hall_table_stock }} 张桌 · {{ overview.hall_chair_stock }} 把椅库存</span>
            <span><AppIcon name="door" :size="15" />{{ overview.rooms.length }} 间主题包厢</span>
          </div>
        </div>
        <div class="hero__art">
          <div class="hero-board"><LayoutPreview :layout="baseLayout" theme="hall" label="大厅基准布局装饰图" /></div>
          <div class="hero-note"><span class="hero-note__icon"><AppIcon name="layout" :size="18" /></span><span><strong>大厅基准布局</strong><small>{{ counts.tables }} 张桌 · {{ counts.chairs }} 把椅 · 可在线调整偏好</small></span></div>
        </div>
      </section>

      <section class="section" aria-labelledby="ways-title">
        <div class="section__head"><div><div class="eyebrow">HOW IT WORKS</div><h2 class="section__title" id="ways-title">两种方式，同一个桌游夜晚</h2><p class="section__lead">大厅提交的是摆放偏好，包厢则是整间房的时间预约。两种都能保存布局快照。</p></div></div>
        <div class="feature-grid"><article v-for="f in features" :key="f.num" class="feature"><span class="feature__num">{{ f.num }}</span><div class="feature__icon"><AppIcon :name="f.iconName" :size="20" /></div><h3>{{ f.title }}</h3><p>{{ f.text }}</p></article></div>
      </section>

      <section id="home-rooms" class="section" aria-labelledby="rooms-title">
        <div class="section__head"><div><div class="eyebrow">ROOMS</div><h2 class="section__title" id="rooms-title">挑一间合眼缘的包厢</h2><p class="section__lead">已上架的主题模板由管理员审核；也可以以模板为底稿或从空白开始自行定制。</p></div><RouterLink v-if="auth.user?.role === 'tourist'" class="section__link" to="/rooms">全部包厢 <AppIcon name="arrowRight" :size="16" /></RouterLink></div>
        <div v-if="roomViews.length" class="room-grid">
          <article v-for="room in roomViews" :key="room.id" class="card card--interactive room-card">
            <div class="room-card__visual" :class="'theme-' + room.theme">
              <LayoutPreview v-if="room.template?.layout" :layout="room.template.layout" :theme="room.theme" :label="room.name + '主题预览'" />
              <div v-else style="padding:26px 8px;color:var(--ink-faint);font-size:12px;">等待商家布置第一套主题模板</div>
            </div>
            <div class="room-card__body">
              <div class="room-card__title-row"><h3 class="room-card__title">{{ room.name }}</h3><span class="chip chip--brand"><AppIcon name="users" :size="13" />可坐 {{ room.capacity }} 人</span></div>
              <p class="room-card__desc">{{ room.description || '一间等待你们开局的专属包厢。' }}</p>
              <div class="room-card__meta"><span class="chip"><AppIcon name="clock" :size="13" />{{ room.open_time }}–{{ room.close_time }}</span><span class="chip"><AppIcon name="layout" :size="13" />{{ room.templates.length }} 套已上架模板</span></div>
              <div class="room-card__foot">
                <span class="room-card__price">{{ formatPrice(room.price) }}<small> · 按场预约</small></span>
                <RouterLink v-if="!auth.user" class="btn btn--soft btn--sm" :to="{ path: '/login', query: { next: '/rooms/' + room.id } }">登录后预约 <AppIcon name="arrowRight" :size="17" /></RouterLink>
                <RouterLink v-else-if="auth.user.role === 'tourist'" class="btn btn--primary btn--sm" :to="'/rooms/' + room.id">查看并预约 <AppIcon name="arrowRight" :size="17" /></RouterLink>
                <RouterLink v-else-if="auth.user.role === 'merchant'" class="btn btn--ghost btn--sm" to="/merchant/rooms">管理此包厢</RouterLink>
              </div>
            </div>
          </article>
        </div>
        <div v-else class="card card--pad"><div class="empty-state"><div class="empty-state__icon"><AppIcon name="door" :size="30" /></div><h3>暂时还没有开放的包厢</h3><p>商家上线包厢后会显示在这里。</p></div></div>
      </section>

      <section class="section" aria-labelledby="flow-title">
        <div class="section__head"><div><div class="eyebrow">FLOW</div><h2 class="section__title" id="flow-title">从想法到现场摆放单</h2></div></div>
        <div class="steps-flow"><div v-for="([stepTitle, stepText], index) in steps" :key="stepTitle" class="step-card"><h3>{{ stepTitle }}</h3><p>{{ stepText }}</p></div></div>
      </section>

      <section class="cta-band" aria-label="开始预约">
        <div><h2>{{ ctaTitle }}</h2><p>{{ ctaCopy }}</p></div>
        <div class="btn-row">
          <template v-if="!auth.user"><RouterLink class="btn btn--primary btn--lg" to="/login"><AppIcon name="user" :size="18" />登录 / 使用演示账号</RouterLink><RouterLink class="btn btn--ghost btn--lg" to="/register">注册新游客</RouterLink></template>
          <template v-else-if="auth.user.role === 'tourist'"><RouterLink class="btn btn--primary btn--lg" to="/hall"><AppIcon name="layout" :size="18" />去大厅摆一摆</RouterLink><RouterLink class="btn btn--ghost btn--lg" to="/rooms">浏览包厢</RouterLink></template>
          <template v-else-if="auth.user.role === 'merchant'"><RouterLink class="btn btn--primary btn--lg" to="/merchant">进入工作台</RouterLink></template>
          <template v-else><RouterLink class="btn btn--primary btn--lg" to="/admin">查看统计总览</RouterLink></template>
        </div>
      </section>
    </template>
  </div>
</template>

