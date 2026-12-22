<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AppIcon from './AppIcon.vue';
import { auth, dropSession } from '../stores/auth.js';
import { showToast } from '../stores/toast.js';
import { ROLE_LABEL } from '../lib/ui.js';

const route = useRoute();
const router = useRouter();
const mobileOpen = ref(false);
const headerEl = ref(null);

const navLinks = computed(() => {
  const path = route.path;
  const user = auth.user;
  if (!user) return [{ to: '/home', label: '首页', icon: 'home', active: path === '/home' }];
  const item = (to, label, icon, active) => ({ to, label, icon, active });
  if (user.role === 'tourist') return [
    item('/home', '首页', 'home', path === '/home'),
    item('/hall', '预约大厅', 'calendar', path === '/hall'),
    item('/rooms', '主题包厢', 'door', path === '/rooms' || path.startsWith('/rooms/')),
    item('/reservations', '我的预约', 'list', path === '/reservations' || path.startsWith('/reservations/'))
  ];
  if (user.role === 'merchant') return [
    item('/merchant', '工作台', 'clipboard', path === '/merchant'),
    item('/merchant/hall', '大厅布局', 'layout', path === '/merchant/hall'),
    item('/merchant/rooms', '包厢管理', 'door', path === '/merchant/rooms'),
    item('/merchant/templates', '模板管理', 'palette', path === '/merchant/templates' || path.startsWith('/merchant/templates/')),
    item('/merchant/audit', '审计日志', 'activity', path === '/merchant/audit')
  ];
  if (user.role === 'admin') return [
    item('/admin', '总览', 'chart', path === '/admin'),
    item('/admin/templates', '模板审核', 'shield', path === '/admin/templates'),
    item('/admin/reservations', '全部预约', 'list', path === '/admin/reservations'),
    item('/admin/users', '用户', 'users', path === '/admin/users'),
    item('/admin/audit', '审计日志', 'activity', path === '/admin/audit')
  ];
  return [item('/home', '首页', 'home', path === '/home')];
});

watch(() => route.fullPath, () => { mobileOpen.value = false; });
function onDocumentPointerDown(event) { if (mobileOpen.value && headerEl.value && !headerEl.value.contains(event.target)) mobileOpen.value = false; }
function onKeydown(event) { if (event.key === 'Escape') mobileOpen.value = false; }
onMounted(() => { document.addEventListener('pointerdown', onDocumentPointerDown); document.addEventListener('keydown', onKeydown); });
onBeforeUnmount(() => { document.removeEventListener('pointerdown', onDocumentPointerDown); document.removeEventListener('keydown', onKeydown); });

function logout() {
  mobileOpen.value = false;
  dropSession();
  showToast('已退出登录或切换账号。', 'info');
  router.push('/home');
}
</script>
<template>
  <header ref="headerEl" class="site-header">
    <div class="site-header__inner">
      <RouterLink class="brand" to="/home" aria-label="回合桌游 · 场景预约首页">
        <span class="brand__mark" aria-hidden="true">回</span>
        <span class="brand__text"><strong>回合桌游</strong><small>SCENE RESERVATION</small></span>
      </RouterLink>
      <button type="button" class="nav__toggle" id="nav-toggle" aria-controls="site-nav" :aria-expanded="String(mobileOpen)" :aria-label="mobileOpen ? '收起导航' : '打开导航'" @click="mobileOpen = !mobileOpen"><AppIcon name="menu" :size="21" /></button>
      <nav class="nav" :class="{ 'is-open': mobileOpen }" id="site-nav" aria-label="主导航">
        <div class="nav__links">
          <RouterLink v-for="link in navLinks" :key="link.to" :to="link.to" class="nav__link" :class="{ 'is-active': link.active }" :aria-current="link.active ? 'page' : undefined">
            <AppIcon :name="link.icon" :size="16" /><span>{{ link.label }}</span>
          </RouterLink>
        </div>
        <div class="nav__spacer"></div>
        <div v-if="auth.user" class="nav__user">
          <div class="nav__who">
            <span class="nav__avatar" aria-hidden="true"><AppIcon name="user" :size="16" /></span>
            <span class="nav__who-text"><strong>{{ auth.user.username }}</strong><small>{{ ROLE_LABEL[auth.user.role] || auth.user.role }}</small></span>
          </div>
          <button type="button" class="btn btn--ghost btn--sm" data-logout title="退出当前账号" @click="logout"><AppIcon name="logout" :size="16" />退出</button>
        </div>
        <div v-else class="nav__login">
          <RouterLink class="btn btn--ghost btn--sm" to="/login">登录</RouterLink>
          <RouterLink class="btn btn--primary btn--sm" to="/register">注册</RouterLink>
        </div>
      </nav>
    </div>
  </header>
</template>

