<script setup>
import { toasts, dismissToast } from '../stores/toast.js';
import AppIcon from './AppIcon.vue';
const iconFor = (type) => type === 'error' ? 'alert' : type === 'success' ? 'check' : type === 'warning' ? 'alert' : 'info';
</script>
<template>
  <div id="toast-root" class="toast-root" aria-live="polite" aria-atomic="false">
    <div v-for="item in toasts" :key="item.id" class="toast is-visible" :class="'toast--' + item.type" :role="item.type === 'error' ? 'alert' : 'status'">
      <span class="toast__icon"><AppIcon :name="iconFor(item.type)" :size="19" /></span>
      <div class="toast__text">{{ item.message }}</div>
      <button class="toast__close" type="button" aria-label="关闭提示" @click="dismissToast(item.id)"><AppIcon name="x" :size="16" /></button>
    </div>
  </div>
</template>

