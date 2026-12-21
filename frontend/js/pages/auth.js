import { api, setSession, getUser } from '../api.js';
import { icon } from '../icons.js';
import { esc, inlineError, setButtonBusy, toast, ROLE_LABEL, noticeBox } from '../ui.js';

const DEMO_ACCOUNTS = [
  { role: 'tourist', username: 'tourist', password: 'tourist123', hint: '预约大厅与包厢' },
  { role: 'merchant', username: 'merchant', password: 'merchant123', hint: '审核预约与维护布局' },
  { role: 'admin', username: 'admin', password: 'admin123', hint: '审核模板与查看统计' }
];

function homeFor(user) {
  return user?.role === 'merchant' ? '/merchant' : user?.role === 'admin' ? '/admin' : '/home';
}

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
  const allowed = roots.some((root) => value === root || value.startsWith(root + '/') || value.startsWith(root + '?'));
  return allowed ? value : '';
}

export async function renderAuthPage(ctx, mode = 'login') {
  const isLogin = mode !== 'register';
  ctx.setTitle((isLogin ? '登录' : '注册') + ' · 回合桌游');
  const current = getUser();
  const next = safeNext(ctx.query.get('next'));
  const need = ctx.query.get('need') === '1';

  ctx.app.innerHTML = '<div class="page page--narrow">'
    + '<div class="auth-layout">'
    + '<aside class="auth-aside">'
    + '<div><div class="hero__eyebrow">' + icon('sparkle', 14) + ' HUIHE BOARD GAME CLUB</div>'
    + '<h2>把今晚的桌面，<br>摆成你们喜欢的样子。</h2>'
    + '<p>选一个时间段，在小舞台般的包厢里铺开版图，或来大厅亲手摆一张心仪的桌椅布局。</p></div>'
    + '<div class="auth-aside__list">'
    + ['大厅预约可拖动、旋转桌椅，提交专属摆放偏好', '星轨、林间、龙巢三间主题包厢，模板或自行定制', '商家确认后生成可打印的摆放单，现场照单布置']
      .map((line) => '<div class="auth-aside__item">' + icon('check', 16) + '<span>' + esc(line) + '</span></div>').join('')
    + '</div></aside>'
    + '<section class="auth-card" aria-labelledby="auth-title">'
    + '<div class="auth-tabs" role="tablist" aria-label="登录或注册">'
    + '<a href="#/login' + (next ? '?next=' + encodeURIComponent(next) : '') + '"' + (isLogin ? ' class="is-active" aria-current="page"' : '') + '>登录</a>'
    + '<a href="#/register' + (next ? '?next=' + encodeURIComponent(next) : '') + '"' + (!isLogin ? ' class="is-active" aria-current="page"' : '') + '>注册</a>'
    + '</div>'
    + '<h1 id="auth-title" style="font-family:var(--font-display);font-size:27px;">' + (isLogin ? '欢迎回来' : '加入回合桌游') + '</h1>'
    + '<p class="page-lead" style="margin-bottom:16px;">' + (isLogin ? '登录后即可预约大厅或主题包厢。' : '公开注册仅创建游客账号；商家与管理员账号由演示数据提供。') + '</p>'
    + (current ? noticeBox('info', '当前已登录：' + current.username + '（' + (ROLE_LABEL[current.role] || current.role) + '）', '在下方登录其他演示账号即可切换角色。') : '')
    + (need && !current ? '<div class="mt-2">' + noticeBox('wait', '请先登录', '这个页面需要登录后才能访问。') + '</div>' : '')
    + '<form id="auth-form" class="stack-sm mt-2" novalidate>'
    + '<div id="auth-error" aria-live="assertive"></div>'
    + '<div class="field"><label for="auth-username">用户名</label><input class="input" id="auth-username" name="username" type="text" autocomplete="username" maxlength="24" required placeholder="请输入用户名" value="' + esc(ctx.query.get('username') || '') + '"></div>'
    + '<div class="field"><label for="auth-password">密码</label><input class="input" id="auth-password" name="password" type="password" autocomplete="' + (isLogin ? 'current-password' : 'new-password') + '" maxlength="72" required placeholder="请输入密码"></div>'
    + (isLogin ? '' : '<div class="field"><label for="auth-confirm">确认密码</label><input class="input" id="auth-confirm" name="confirm" type="password" autocomplete="new-password" maxlength="72" required placeholder="请再次输入密码"></div><p class="field__hint">用户名 3–24 位中文、字母、数字或下划线；密码至少 6 位。</p>')
    + '<button class="btn btn--primary btn--lg btn--block mt-1" type="submit" id="auth-submit">' + (isLogin ? '登录' : '注册并登录') + icon('arrowRight', 18) + '</button>'
    + '</form>'
    + (isLogin ? '<div class="demo-accounts"><h3>演示账号 · 点击填入</h3><div class="demo-account-row">'
      + DEMO_ACCOUNTS.map((a) => '<button type="button" class="demo-account" data-demo-user="' + a.username + '" data-demo-pass="' + a.password + '"><span class="demo-account__dot" aria-hidden="true"></span><span><strong>' + esc(ROLE_LABEL[a.role]) + ' · ' + a.username + '</strong><small>' + esc(a.password) + ' · ' + esc(a.hint) + '</small></span></button>').join('')
      + '</div><p class="field__hint mt-1">演示账号仅用于本地验收，请勿使用真实密码。</p></div>' : '<div class="mt-2">' + noticeBox('info', '想体验商家或管理员？', '请回到登录页，选择对应的演示账号。') + '</div>')
    + (isLogin ? '<p class="field__hint mt-2" style="text-align:center;">还没有账号？<a href="#/register' + (next ? '?next=' + encodeURIComponent(next) : '') + '">注册游客账号</a></p>' : '<p class="field__hint mt-2" style="text-align:center;">已有账号？<a href="#/login' + (next ? '?next=' + encodeURIComponent(next) : '') + '">直接登录</a></p>')
    + '</section></div></div>';

  const form = ctx.app.querySelector('#auth-form');
  const errorBox = ctx.app.querySelector('#auth-error');
  const submit = ctx.app.querySelector('#auth-submit');
  const usernameInput = ctx.app.querySelector('#auth-username');
  const passwordInput = ctx.app.querySelector('#auth-password');

  ctx.app.querySelectorAll('[data-demo-user]').forEach((button) => {
    button.addEventListener('click', () => {
      usernameInput.value = button.dataset.demoUser || '';
      passwordInput.value = button.dataset.demoPass || '';
      errorBox.innerHTML = '';
      passwordInput.focus();
      toast('已填入演示账号，点击“登录”即可进入。', 'info', 2200);
    });
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorBox.innerHTML = '';
    const username = usernameInput.value.trim();
    const password = passwordInput.value;
    if (!username || !password) {
      errorBox.innerHTML = inlineError('请输入用户名和密码。');
      (username ? passwordInput : usernameInput).focus();
      return;
    }
    if (!isLogin) {
      const confirmInput = ctx.app.querySelector('#auth-confirm');
      if (password.length < 6) {
        errorBox.innerHTML = inlineError('密码至少需要 6 位。');
        passwordInput.focus();
        return;
      }
      if (password !== confirmInput.value) {
        errorBox.innerHTML = inlineError('两次输入的密码不一致。');
        confirmInput.focus();
        return;
      }
    }
    setButtonBusy(submit, true);
    try {
      const path = isLogin ? '/api/auth/login' : '/api/auth/register';
      const body = isLogin ? { username, password } : { username, password, role: 'tourist' };
      const result = await api(path, { method: 'POST', body });
      setSession(result.access_token, result.user);
      toast(isLogin ? '欢迎回来，' + result.user.username : '注册成功，欢迎加入！', 'success');
      const destination = allowedDestination(next, result.user.role) || homeFor(result.user);
      ctx.navigate(destination);
    } catch (err) {
      errorBox.innerHTML = inlineError(err.message || '操作失败，请稍后再试。');
      setButtonBusy(submit, false);
      if (!ctx.isCurrent()) return;
    }
  });
}
