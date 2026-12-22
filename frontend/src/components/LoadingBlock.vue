<script setup>
defineProps({ text: { type: String, default: '正在加载…' } });
</script>
<template>
  <div class="loading-block" role="status"><span class="spinner" aria-hidden="true"></span><span>{{ text }}</span></div>
</template>

