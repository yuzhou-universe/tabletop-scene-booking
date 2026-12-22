<script setup>
import { computed } from 'vue';
import { renderLayoutSvg } from '../lib/layout.js';
const props = defineProps({
  layout: { type: Object, default: () => ({ width: 100, height: 100, items: [] }) },
  theme: { type: String, default: 'hall' },
  showGrid: { type: Boolean, default: false },
  label: { type: String, default: '' },
  interactive: { type: Boolean, default: false }
});
const svg = computed(() => renderLayoutSvg(props.layout || { width: 100, height: 100, items: [] }, { theme: props.theme, showGrid: props.showGrid, label: props.label, interactive: props.interactive }));
</script>
<template>
  <span class="layout-preview" v-html="svg"></span>
</template>

