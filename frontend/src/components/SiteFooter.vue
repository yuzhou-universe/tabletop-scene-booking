<script setup>
const year = new Date().getFullYear();
</script>
<template>
  <footer class="site-footer">
    <div class="site-footer__inner">
      <div><div class="site-footer__brand">回合桌游社 · 城南店</div><div>本地演示系统 · 数据保存在 SQLite · 不接入真实支付、短信或邮件</div></div>
      <div>© {{ year }} 回合桌游 · 场景预约</div>
    </div>
  </footer>
</template>

