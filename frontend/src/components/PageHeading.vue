<script setup>
defineProps({ eyebrow: { type: String, default: '' }, title: { type: String, required: true }, lead: { type: String, default: '' } });
</script>
<template>
  <div class="page-heading">
    <div class="page-heading__copy">
      <div v-if="eyebrow" class="eyebrow">{{ eyebrow }}</div>
      <h1 class="page-title">{{ title }}</h1>
      <p v-if="lead" class="page-lead">{{ lead }}</p>
    </div>
    <div v-if="$slots.actions" class="page-heading__actions"><slot name="actions" /></div>
  </div>
</template>

