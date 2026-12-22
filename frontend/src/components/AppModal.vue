<script setup>
import { nextTick, ref, watch } from 'vue';
import AppIcon from './AppIcon.vue';
import { syncBodyModalClass } from '../lib/modal.js';

let modalSeq = 0;
const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, default: '' },
  size: { type: String, default: 'md' },
  extraClass: { type: String, default: '' }
});
const emit = defineEmits(['update:open']);
const dialogEl = ref(null);
const titleId = 'vue-modal-title-' + (++modalSeq);

function close() { if (props.open) emit('update:open', false); }
function onBackdrop(event) { if (event.target === dialogEl.value) close(); }
function onNativeClose() {
  syncBodyModalClass();
  if (props.open) emit('update:open', false);
}
watch(() => props.open, async (open) => {
  await nextTick();
  const dlg = dialogEl.value;
  if (!dlg) return;
  if (open) {
    if (!dlg.open) { if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', ''); }
  } else if (dlg.open) dlg.close();
  syncBodyModalClass();
}, { immediate: true, flush: 'post' });
</script>
<template>
  <dialog ref="dialogEl" class="modal" :class="['modal--' + size, extraClass]" :aria-labelledby="titleId" @cancel.prevent="close" @close="onNativeClose" @click="onBackdrop">
    <div v-if="open" class="modal__panel">
      <header class="modal__header">
        <h2 :id="titleId">{{ title }}</h2>
        <button type="button" class="icon-btn modal__close" aria-label="关闭弹窗" @click="close"><AppIcon name="x" :size="20" /></button>
      </header>
      <div class="modal__body"><slot /></div>
      <footer v-if="$slots.footer" class="modal__footer"><slot name="footer" /></footer>
    </div>
  </dialog>
</template>

