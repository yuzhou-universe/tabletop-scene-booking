<script setup>
import { computed } from 'vue';
import { statusMeta } from '../lib/ui.js';
const props = defineProps({ status: { type: String, default: '' }, kind: { type: String, default: 'reservation' } });
const meta = computed(() => statusMeta(props.kind, props.status));
</script>
<template>
  <span class="badge" :class="'badge--' + meta.tone"><span class="badge__dot" aria-hidden="true"></span>{{ meta.label }}</span>
</template>

