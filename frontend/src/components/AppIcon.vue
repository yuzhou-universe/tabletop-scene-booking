<script setup>
import { computed } from 'vue';
import { icon } from '../lib/icons.js';
const props = defineProps({ name: { type: String, required: true }, size: { type: [Number, String], default: 20 } });
const svg = computed(() => icon(props.name, Number(props.size) || 20));
</script>
<template>
  <span class="app-icon" aria-hidden="true" v-html="svg"></span>
</template>

