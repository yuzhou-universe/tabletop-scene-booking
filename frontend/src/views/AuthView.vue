<script setup>
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../lib/api.js';
import { auth, acceptSession, roleHome } from '../stores/auth.js';
import { showToast } from '../stores/toast.js';
import { ROLE_LABEL } from '../lib/ui.js';
import AppIcon from '../components/AppIcon.vue';
import NoticeBox from '../components/NoticeBox.vue';

const props = defineProps({ mode: { type: String, default: 'login' } });
const route = useRoute();
const router = useRouter();
const isLogin = computed(() => props.mode !== 'register');

const DEMO_ACCOUNTS = [
  { role: 'tourist', username: 'tourist', password: 'tourist123', hint: '预约大厅与包厢' },
  { role: 'merchant', username: 'merchant', password: 'merchant123', hint: '审核预约与维护布局' },
  { role: 'admin', username: 'admin', password: 'admin123', hint: '审核模板与查看统计' }
];
const asideLines = ['大厅预约可拖动、旋转桌椅，提交专属摆放偏好', '星轨、林间、龙巢三间主题包厢，模板或自行定制', '商家确认后生成可打印的摆放单，现场照单布置'];

function firstQuery(value) { return Array.isArray(value) ? (value[0] || '') : (value || ''); }
function safeNext(value) {
  if (!value || typeof value !== 'string') return '';
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/login') || value.startsWith('/register')) return '';
  return value;
}
function allowedDestination(value, role) {
  if (!value) return '';
  if (value === '/home' || value.startsWith('/home?')) return value;
  if (value.startsWith('/print/order/')) return value;
  const roots = role === 'merchant' ? ['/merchant'] : role === 'admin' ? ['/admin'] : ['/hall', '/rooms', '/reservations'];
  return roots.some((root) => value === root || value.startsWith(root + '/') || value.startsWith(root + '?')) ? value : '';
}

const next = computed(() => safeNext(firstQuery(route.query.next)));
const need = computed(() => firstQuery(route.query.need) === '1');
const username = ref(firstQuery(route.query.username));
const password = ref('');
const confirm = ref('');
const error = ref('');
const busy = ref(false);
const tabQuery = computed(() => next.value ? { next: next.value } : {});
const currentNotice = computed(() => auth.user ? '当前已登录：' + auth.user.username + '（' + (ROLE_LABEL[auth.user.role] || auth.user.role) + '）' : '');

function fillDemo(account) {
  username.value = account.username;
  password.value = account.password;
  error.value = '';
  showToast('已填入演示账号，点击“登录”即可进入。', 'info', 2200);
}

async function submit() {
  error.value = '';
  const name = username.value.trim();
  if (!name || !password.value) { error.value = '请输入用户名和密码。'; return; }
  if (!isLogin.value) {
    if (password.value.length < 6) { error.value = '密码至少需要 6 位。'; return; }
    if (password.value !== confirm.value) { error.value = '两次输入的密码不一致。'; return; }
  }
  busy.value = true;
  try {
    const path = isLogin.value ? '/api/auth/login' : '/api/auth/register';
    const body = isLogin.value ? { username: name, password: password.value } : { username: name, password: password.value, role: 'tourist' };
    const result = await api(path, { method: 'POST', body });
    acceptSession(result.access_token, result.user);
    showToast(isLogin.value ? '欢迎回来，' + result.user.username : '注册成功，欢迎加入！', 'success');
    await router.replace(allowedDestination(next.value, result.user.role) || roleHome(result.user));
  } catch (err) {
    error.value = err.message || '操作失败，请稍后再试。';
  } finally { busy.value = false; }
}
</script>
<template>
  <div class="page page--narrow">
    <div class="auth-layout">
      <aside class="auth-aside">
        <div>
          <div class="hero__eyebrow"><AppIcon name="sparkle" :size="14" /> HUIHE BOARD GAME CLUB</div>
          <h2>把今晚的桌面，<br>摆成你们喜欢的样子。</h2>
          <p>选一个时间段，在小舞台般的包厢里铺开版图，或来大厅亲手摆一张心仪的桌椅布局。</p>
        </div>
        <div class="auth-aside__list"><div v-for="line in asideLines" :key="line" class="auth-aside__item"><AppIcon name="check" :size="16" /><span>{{ line }}</span></div></div>
      </aside>
      <section class="auth-card" aria-labelledby="auth-title">
        <div class="auth-tabs" role="tablist" aria-label="登录或注册">
          <RouterLink :to="{ path: '/login', query: tabQuery }" :class="{ 'is-active': isLogin }" :aria-current="isLogin ? 'page' : undefined">登录</RouterLink>
          <RouterLink :to="{ path: '/register', query: tabQuery }" :class="{ 'is-active': !isLogin }" :aria-current="!isLogin ? 'page' : undefined">注册</RouterLink>
        </div>
        <h1 id="auth-title" style="font-family:var(--font-display);font-size:27px;">{{ isLogin ? '欢迎回来' : '加入回合桌游' }}</h1>
        <p class="page-lead" style="margin-bottom:16px;">{{ isLogin ? '登录后即可预约大厅或主题包厢。' : '公开注册仅创建游客账号；商家与管理员账号由演示数据提供。' }}</p>
        <NoticeBox v-if="auth.user" tone="info" :title="currentNotice" text="在下方登录其他演示账号即可切换角色。" />
        <div v-if="need && !auth.user" class="mt-2"><NoticeBox tone="wait" title="请先登录" text="这个页面需要登录后才能访问。" /></div>
        <form id="auth-form" class="stack-sm mt-2" novalidate @submit.prevent="submit">
          <div aria-live="assertive"><div v-if="error" class="form-error" role="alert"><AppIcon name="alert" :size="18" /><span>{{ error }}</span></div></div>
          <div class="field"><label for="auth-username">用户名</label><input id="auth-username" v-model="username" class="input" name="username" type="text" autocomplete="username" maxlength="24" required placeholder="请输入用户名"></div>
          <div class="field"><label for="auth-password">密码</label><input id="auth-password" v-model="password" class="input" name="password" type="password" :autocomplete="isLogin ? 'current-password' : 'new-password'" maxlength="72" required placeholder="请输入密码"></div>
          <template v-if="!isLogin">
            <div class="field"><label for="auth-confirm">确认密码</label><input id="auth-confirm" v-model="confirm" class="input" name="confirm" type="password" autocomplete="new-password" maxlength="72" required placeholder="请再次输入密码"></div>
            <p class="field__hint">用户名 3–24 位中文、字母、数字或下划线；密码至少 6 位。</p>
          </template>
          <button class="btn btn--primary btn--lg btn--block mt-1" type="submit" id="auth-submit" :disabled="busy">
            <span v-if="busy" class="spinner spinner--sm" aria-hidden="true"></span>{{ busy ? '处理中…' : (isLogin ? '登录' : '注册并登录') }}<AppIcon v-if="!busy" name="arrowRight" :size="18" />
          </button>
        </form>
        <template v-if="isLogin">
          <div class="demo-accounts">
            <h3>演示账号 · 点击填入</h3>
            <div class="demo-account-row">
              <button v-for="account in DEMO_ACCOUNTS" :key="account.role" type="button" class="demo-account" :data-demo-user="account.username" :data-demo-pass="account.password" @click="fillDemo(account)">
                <span class="demo-account__dot" aria-hidden="true"></span>
                <span><strong>{{ ROLE_LABEL[account.role] }} · {{ account.username }}</strong><small>{{ account.password }} · {{ account.hint }}</small></span>
              </button>
            </div>
            <p class="field__hint mt-1">演示账号仅用于本地验收，请勿使用真实密码。</p>
          </div>
          <p class="field__hint mt-2" style="text-align:center;">还没有账号？<RouterLink :to="{ path: '/register', query: tabQuery }">注册游客账号</RouterLink></p>
        </template>
        <template v-else>
          <div class="mt-2"><NoticeBox tone="info" title="想体验商家或管理员？" text="请回到登录页，选择对应的演示账号。" /></div>
          <p class="field__hint mt-2" style="text-align:center;">已有账号？<RouterLink :to="{ path: '/login', query: tabQuery }">直接登录</RouterLink></p>
        </template>
      </section>
    </div>
  </div>
</template>

