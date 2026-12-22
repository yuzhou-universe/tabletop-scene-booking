<script setup>
import AppIcon from './AppIcon.vue';
defineProps({ label: { type: String, required: true }, value: { type: [String, Number], required: true }, hint: { type: String, default: '' }, iconName: { type: String, default: 'chart' }, tone: { type: String, default: '' } });
</script>
<template>
  <div class="stat-card" :class="tone ? 'stat-card--' + tone : ''">
    <div class="stat-card__top"><span class="stat-card__label">{{ label }}</span><span class="stat-card__icon"><AppIcon :name="iconName" :size="20" /></span></div>
    <div class="stat-card__value">{{ value }}</div>
    <div v-if="hint" class="stat-card__hint">{{ hint }}</div>
  </div>
</template>

