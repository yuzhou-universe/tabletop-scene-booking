import { createApp } from 'vue';
import App from './App.vue';
import router from './router/index.js';
import { auth, bootstrapAuth, dropSession } from './stores/auth.js';
import { showToast } from './stores/toast.js';
import './styles.css';
import './styles-vue.css';

// 全局 401 处理：除登录/注册接口外，令牌过期时清空会话并回到登录页（带上当前地址的 next）。
window.addEventListener('huibe:unauthorized', () => {
  if (!auth.token) return;
  const current = router.currentRoute.value;
  const nextPath = current.name === 'login' ? current.query.next : current.fullPath;
  dropSession();
  showToast('登录状态已过期，请重新登录。', 'warning');
  router.replace({ path: '/login', query: nextPath ? { next: nextPath } : {} }).catch(() => {});
});

const boot = await bootstrapAuth();
if (boot === 'expired') {
  showToast('登录状态已过期，请重新登录。', 'warning');
  const bootPath = window.location.hash.replace(/^#/, '') || '/';
  const needsLogin = bootPath !== '/login' && bootPath !== '/register';
  router.replace({ path: '/login', query: needsLogin && bootPath !== '/' ? { next: bootPath, need: '1' } : { need: '1' } }).catch(() => {});
}
createApp(App).use(router).mount('#app');

