<script setup>
import { computed } from 'vue';
import AppIcon from './AppIcon.vue';
const props = defineProps({ tone: { type: String, default: 'info' }, title: { type: String, default: '' }, text: { type: String, default: '' } });
const iconName = computed(() => props.tone === 'success' ? 'check' : props.tone === 'danger' ? 'alert' : props.tone === 'wait' ? 'clock' : 'info');
</script>
<template>
  <div class="notice-box" :class="'notice-box--' + tone">
    <span class="notice-box__icon"><AppIcon :name="iconName" :size="21" /></span>
    <div><strong v-if="title">{{ title }}</strong><p v-if="text">{{ text }}</p><slot /></div>
  </div>
</template>

