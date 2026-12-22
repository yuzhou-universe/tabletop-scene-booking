<script setup>
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import AppIcon from '../components/AppIcon.vue';
import { auth, roleHome } from '../stores/auth.js';
import { ROLE_LABEL } from '../lib/ui.js';
const props = defineProps({ kind: { type: String, default: 'notfound' } });
const route = useRoute();
const model = computed(() => {
  if (props.kind === 'forbidden') {
    return { code: '403', iconName: 'lock', title: '这里不是当前角色的工作区', copy: '你正在使用' + (ROLE_LABEL[auth.user?.role] || '当前') + '账号，这个页面需要其他角色。可以切换演示账号，或回到属于你的首页。' };
  }
  return { code: '404', iconName: 'search', title: '这张桌子好像不在布局里', copy: '链接可能写错了，或者页面已经搬走。回到首页重新开始吧。' };
});
</script>
<template>
  <div class="page page--narrow">
    <div class="card card--pad" style="margin-top:32px;text-align:center;padding:44px 24px;">
      <div class="empty-state__icon" style="margin:0 auto 14px;"><AppIcon :name="model.iconName" :size="30" /></div>
      <div class="eyebrow">{{ model.code }}</div>
      <h1 class="page-title">{{ model.title }}</h1>
      <p class="page-lead" style="margin:8px auto 20px;">{{ model.copy }}</p>
      <div class="btn-row" style="justify-content:center;">
        <RouterLink class="btn btn--primary" :to="roleHome(auth.user)"><AppIcon name="home" :size="17" />回到我的首页</RouterLink>
        <RouterLink v-if="kind === 'forbidden'" class="btn btn--ghost" :to="{ path: '/login', query: route.query }"><AppIcon name="user" :size="17" />切换账号</RouterLink>
      </div>
    </div>
  </div>
</template>

