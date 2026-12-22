<script setup>
import { onMounted, ref } from 'vue';
import { api } from '../lib/api.js';
import { formatPrice } from '../lib/ui.js';
import AppIcon from '../components/AppIcon.vue';
import PageHeading from '../components/PageHeading.vue';
import EmptyState from '../components/EmptyState.vue';
import LoadingBlock from '../components/LoadingBlock.vue';
import NoticeBox from '../components/NoticeBox.vue';
import LayoutPreview from '../components/LayoutPreview.vue';

const loading = ref(true);
const error = ref('');
const cards = ref([]);

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const rooms = await api('/api/rooms');
    const activeRooms = rooms.filter((room) => room.is_active);
    const templateLists = await Promise.all(activeRooms.map((room) => api('/api/rooms/' + room.id + '/templates').catch(() => [])));
    cards.value = activeRooms.map((room, index) => ({ room, templates: templateLists[index] || [], first: (templateLists[index] || [])[0] || null }));
  } catch (err) {
    if (err.status === 401) return;
    error.value = err.message || '请稍后再试';
  } finally { loading.value = false; }
}

onMounted(load);
</script>
<template>
  <div class="page">
    <template v-if="loading"><LoadingBlock text="正在打开主题包厢…" /></template>
    <template v-else-if="error">
      <div class="card card--pad"><EmptyState icon-name="alert" title="包厢列表没有加载出来" :text="error">
        <button type="button" class="btn btn--primary" data-retry-rooms @click="load"><AppIcon name="refresh" :size="17" />重新加载</button>
      </EmptyState></div>
    </template>
    <template v-else>
      <PageHeading eyebrow="ROOMS" title="挑一间包厢，把布局也安排好" lead="每间包厢都有商家提交、管理员审核上架的布置模板；选一个喜欢的模板，也可以复制为底稿或从空白开始自行定制。">
        <template #actions>
          <RouterLink class="btn btn--ghost" to="/hall"><AppIcon name="layout" :size="17" />去大厅提交摆放偏好</RouterLink>
          <RouterLink class="btn btn--soft" to="/reservations"><AppIcon name="list" :size="17" />我的预约</RouterLink>
        </template>
      </PageHeading>
      <div v-if="cards.length" class="room-grid">
        <article v-for="card in cards" :key="card.room.id" class="card card--interactive room-card">
          <div class="room-card__visual" :class="'theme-' + card.room.theme">
            <LayoutPreview v-if="card.first && card.first.layout" :layout="card.first.layout" :theme="card.room.theme" :label="card.room.name + '模板预览'" />
            <div v-else style="padding:34px 8px;color:var(--ink-faint);font-size:12px;text-align:center;">商家还没有发布模板，可自行定制布局</div>
          </div>
          <div class="room-card__body">
            <div class="room-card__title-row"><h3 class="room-card__title">{{ card.room.name }}</h3><span class="chip chip--brand"><AppIcon name="users" :size="13" />可坐 {{ card.room.capacity }} 人</span></div>
            <p class="room-card__desc">{{ card.room.description || '一间等待你们开局的专属包厢。' }}</p>
            <div class="room-card__meta">
              <span class="chip"><AppIcon name="clock" :size="13" />{{ card.room.open_time }}–{{ card.room.close_time }}</span>
              <span class="chip"><AppIcon name="layout" :size="13" />可坐 {{ card.room.capacity }} 人 · {{ card.room.width }}×{{ card.room.height }}</span>
            </div>
            <div class="room-card__foot">
              <span class="room-card__price">{{ formatPrice(card.room.price) }}<small> · 按场预约</small></span>
              <RouterLink class="btn btn--primary btn--sm" :to="'/rooms/' + card.room.id">查看模板并预约 <AppIcon name="arrowRight" :size="17" /></RouterLink>
            </div>
          </div>
        </article>
      </div>
      <EmptyState v-else icon-name="door" title="暂时没有开放的包厢" text="商家上线包厢后会显示在这里。" />
      <div class="mt-3">
        <NoticeBox tone="info" title="包厢按整间计时，同一包厢同一时段只能有一个占用预约" text="提交时后端会再次检查时间冲突；被拒绝冲突不会产生重复占用。你也可以在“我的预约”中查看每次提交的布局快照。" />
      </div>
    </template>
  </div>
</template>
