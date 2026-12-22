<script setup>
import AppModal from './AppModal.vue';
import { confirmState, answerConfirm } from '../stores/confirm.js';
function onOpenChange(value) { if (!value && confirmState.open) answerConfirm(false); }
</script>
<template>
  <AppModal :open="confirmState.open" :title="confirmState.title" size="sm" @update:open="onOpenChange">
    <div class="confirm-copy" v-html="confirmState.message"></div>
    <template #footer>
      <button type="button" class="btn btn--ghost" data-confirm-cancel @click="answerConfirm(false)">{{ confirmState.cancelLabel }}</button>
      <button type="button" class="btn" :class="confirmState.tone === 'danger' ? 'btn--danger' : 'btn--primary'" data-confirm-ok @click="answerConfirm(true)">{{ confirmState.confirmLabel }}</button>
    </template>
  </AppModal>
</template>

