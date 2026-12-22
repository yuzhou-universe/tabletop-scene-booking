<script setup>
import SiteHeader from './components/SiteHeader.vue';
import SiteFooter from './components/SiteFooter.vue';
import ToastHost from './components/ToastHost.vue';
import ConfirmHost from './components/ConfirmHost.vue';
</script>
<template>
  <SiteHeader />
  <main id="main-content" class="site-main" tabindex="-1">
    <RouterView v-slot="{ Component }">
      <component :is="Component" :key="$route.fullPath" />
    </RouterView>
  </main>
  <SiteFooter />
  <ToastHost />
  <ConfirmHost />
</template>

