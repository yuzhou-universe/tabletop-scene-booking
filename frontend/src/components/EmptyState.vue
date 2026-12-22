<script setup>
import AppIcon from './AppIcon.vue';
defineProps({ iconName: { type: String, default: 'sparkle' }, title: { type: String, required: true }, text: { type: String, default: '' } });
</script>
<template>
  <div class="empty-state">
    <div class="empty-state__icon"><AppIcon :name="iconName" :size="30" /></div>
    <h3>{{ title }}</h3>
    <p v-if="text">{{ text }}</p>
    <div v-if="$slots.default" class="empty-state__action"><slot /></div>
  </div>
</template>

