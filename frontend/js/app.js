import { getToken, getUser, clearSession, refreshMe } from './api.js';
import { icon } from './icons.js';
import { toast, esc, ROLE_LABEL } from './ui.js';
import { renderHomePage } from './pages/home.js';
import { renderAuthPage } from './pages/auth.js';
import { renderHallPage } from './pages/hall.js';
import { renderRoomsPage, renderRoomDetailPage } from './pages/rooms.js';
import { renderReservationsPage, renderReservationDetailPage } from './pages/reservations.js';
import { renderMerchantDashboardPage } from './pages/merchant.js';
import { renderMerchantHallPage } from './pages/merchant-hall.js';
import { renderMerchantRoomsPage } from './pages/merchant-rooms.js';
import { renderMerchantTemplatesPage } from './pages/merchant-templates.js';
import { renderTemplateEditorPage } from './pages/template-editor.js';
import {
  renderAdminPage, renderAdminTemplatesPage, renderAdminReservationsPage,
  renderAdminUsersPage, renderAdminAuditPage
} from './pages/admin.js';
import { renderPrintPage } from './pages/print.js';

const appEl = document.getElementById('app');
const headerEl = document.getElementById('site-header');
const footerEl = document.getElementById('site-footer');

const ROUTE_DEFS = [
  { pattern: '/home', access: 'public', page: renderHomePage },
  { pattern: '/login', access: 'public', page: (ctx) => renderAuthPage(ctx, 'login') },
  { pattern: '/register', access: 'public', page: (ctx) => renderAuthPage(ctx, 'register') },
  { pattern: '/hall', access: 'tourist', page: renderHallPage },
  { pattern: '/rooms', access: 'tourist', page: renderRoomsPage },
  { pattern: '/rooms/:id', access: 'tourist', page: renderRoomDetailPage },
  { pattern: '/reservations', access: 'tourist', page: renderReservationsPage },
  { pattern: '/reservations/:id', access: 'tourist', page: renderReservationDetailPage },
  { pattern: '/merchant', access: 'merchant', page: renderMerchantDashboardPage },
  { pattern: '/merchant/hall', access: 'merchant', page: renderMerchantHallPage },
  { pattern: '/merchant/rooms', access: 'merchant', page: renderMerchantRoomsPage },
  { pattern: '/merchant/templates', access: 'merchant', page: renderMerchantTemplatesPage },
  { pattern: '/merchant/templates/new', access: 'merchant', page: renderTemplateEditorPage },
  { pattern: '/merchant/templates/:id/edit', access: 'merchant', page: renderTemplateEditorPage },
  { pattern: '/merchant/audit', access: 'merchant', page: renderMerchantAuditPageLazy },
  { pattern: '/admin', access: 'admin', page: renderAdminPage },
  { pattern: '/admin/templates', access: 'admin', page: renderAdminTemplatesPage },
  { pattern: '/admin/reservations', access: 'admin', page: renderAdminReservationsPage },
  { pattern: '/admin/users', access: 'admin', page: renderAdminUsersPage },
  { pattern: '/admin/audit', access: 'admin', page: renderAdminAuditPage },
  { pattern: '/print/order/:reservationId', access: 'authenticated', page: renderPrintPage }
];

// 商家审计页面由独立的轻模块导出；延迟装载以便首屏只加载需要的页面。
async function renderMerchantAuditPageLazy(ctx) {
  const module = await import('./pages/merchant-audit.js');
  return module.renderMerchantAuditPage(ctx);
}

const ROUTES = ROUTE_DEFS.map((route) => {
  const keys = [];
  const source = route.pattern.replace(/:([A-Za-z]+)/g, (_, key) => {
    keys.push(key);
    return '([0-9]+)';
  });
  return { ...route, keys, regex: new RegExp('^' + source + '$') };
});

let navigationSeq = 0;
let cleanups = [];
let headerController = null;
let started = false;

function parseHashPath() {
  let raw = location.hash.startsWith('#') ? location.hash.slice(1) : location.hash;
  if (!raw) raw = '/home';
  const qIndex = raw.indexOf('?');
  let path = qIndex >= 0 ? raw.slice(0, qIndex) : raw;
  const search = qIndex >= 0 ? raw.slice(qIndex + 1) : '';
  if (!path.startsWith('/')) path = '/' + path;
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
  return { path, search, query: new URLSearchParams(search) };
}

function matchRoute(path) {
  for (const route of ROUTES) {
    const result = route.regex.exec(path);
    if (result) {
      const params = {};
      route.keys.forEach((key, index) => { params[key] = result[index + 1]; });
      return { route, params };
    }
  }
  return null;
}

function isAllowed(route, user) {
  if (route.access === 'public') return true;
  if (!user) return false;
  if (route.access === 'authenticated') return true;
  return user.role === route.access;
}

function roleHome(user) {
  return user?.role === 'merchant' ? '/merchant' : user?.role === 'admin' ? '/admin' : '/home';
}

function setDocumentTitle(title) {
  const base = '回合桌游 · 场景预约';
  if (!title) document.title = base;
  else document.title = title.includes('回合桌游') ? title : title + ' · 回合桌游';
}

function navigate(path) {
  const next = '#' + (path.startsWith('/') ? path : '/' + path);
  if (location.hash === next) handleRoute();
  else location.hash = next;
}

function runCleanups() {
  for (const fn of cleanups.splice(0)) {
    try { fn(); } catch { /* 页面清理不影响导航 */ }
  }
}

function closeOpenModals() {
  document.querySelectorAll('dialog.modal').forEach((dialog) => {
    try { if (dialog.open) dialog.close(); } catch { /* noop */ }
    dialog.remove();
  });
  document.body.classList.remove('has-modal');
}

function navItem(href, label, iconName, active) {
  return '<a class="nav__link' + (active ? ' is-active' : '') + '" href="#' + href + '"' + (active ? ' aria-current="page"' : '') + '>' + icon(iconName, 16) + '<span>' + esc(label) + '</span></a>';
}

function roleLinks(user, path) {
  if (!user) {
    return navItem('/home', '首页', 'home', path === '/home');
  }
  if (user.role === 'tourist') {
    return navItem('/home', '首页', 'home', path === '/home')
      + navItem('/hall', '预约大厅', 'calendar', path === '/hall')
      + navItem('/rooms', '主题包厢', 'door', path === '/rooms' || path.startsWith('/rooms/'))
      + navItem('/reservations', '我的预约', 'list', path === '/reservations' || path.startsWith('/reservations/'));
  }
  if (user.role === 'merchant') {
    return navItem('/merchant', '工作台', 'clipboard', path === '/merchant')
      + navItem('/merchant/hall', '大厅布局', 'layout', path === '/merchant/hall')
      + navItem('/merchant/rooms', '包厢管理', 'door', path === '/merchant/rooms')
      + navItem('/merchant/templates', '模板管理', 'palette', path === '/merchant/templates' || path.startsWith('/merchant/templates/'))
      + navItem('/merchant/audit', '审计日志', 'activity', path === '/merchant/audit');
  }
  if (user.role === 'admin') {
    return navItem('/admin', '总览', 'chart', path === '/admin')
      + navItem('/admin/templates', '模板审核', 'shield', path === '/admin/templates')
      + navItem('/admin/reservations', '全部预约', 'list', path === '/admin/reservations')
      + navItem('/admin/users', '用户', 'users', path === '/admin/users')
      + navItem('/admin/audit', '审计日志', 'activity', path === '/admin/audit');
  }
  return navItem('/home', '首页', 'home', path === '/home');
}

function renderHeader(path) {
  const user = getToken() ? getUser() : null;
  const right = user
    ? '<div class="nav__user"><div class="nav__who"><span class="nav__avatar" aria-hidden="true">' + icon('user', 16) + '</span><span class="nav__who-text"><strong>' + esc(user.username) + '</strong><small>' + esc(ROLE_LABEL[user.role] || user.role) + '</small></span></div><button type="button" class="btn btn--ghost btn--sm" data-logout title="退出当前账号">' + icon('logout', 16) + '退出</button></div>'
    : '<div class="nav__login"><a class="btn btn--ghost btn--sm" href="#/login">登录</a><a class="btn btn--primary btn--sm" href="#/register">注册</a></div>';

  headerEl.innerHTML = '<header class="site-header"><div class="site-header__inner">'
    + '<a class="brand" href="#/home" aria-label="回合桌游 · 场景预约首页"><span class="brand__mark" aria-hidden="true">回</span><span class="brand__text"><strong>回合桌游</strong><small>SCENE RESERVATION</small></span></a>'
    + '<button type="button" class="nav__toggle" id="nav-toggle" aria-controls="site-nav" aria-expanded="false" aria-label="打开导航">' + icon('menu', 21) + '</button>'
    + '<nav class="nav" id="site-nav" aria-label="主导航"><div class="nav__links">' + roleLinks(user, path) + '</div><div class="nav__spacer"></div>' + right + '</nav>'
    + '</div></header>';

  headerController?.abort();
  headerController = new AbortController();
  const { signal } = headerController;
  const toggle = headerEl.querySelector('#nav-toggle');
  const nav = headerEl.querySelector('#site-nav');
  const setOpen = (open) => {
    if (!toggle || !nav) return;
    nav.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? '收起导航' : '打开导航');
  };
  toggle?.addEventListener('click', () => setOpen(!nav.classList.contains('is-open')), { signal });
  document.addEventListener('click', (event) => {
    if (!(event.target instanceof Node) || !headerEl.contains(event.target)) setOpen(false);
  }, { signal });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') setOpen(false); }, { signal });
  headerEl.querySelector('[data-logout]')?.addEventListener('click', () => {
    clearSession();
    toast('已退出登录或切换账号。', 'info');
    navigate('/home');
  }, { signal });
}

function renderFooter() {
  const year = new Date().getFullYear();
  footerEl.innerHTML = '<footer class="site-footer"><div class="site-footer__inner"><div><div class="site-footer__brand">回合桌游社 · 城南店</div><div>本地演示系统 · 数据保存在 SQLite · 不接入真实支付、短信或邮件</div></div><div>© ' + year + ' 回合桌游 · 场景预约</div></div></footer>';
}

function renderProblem(kind, { user = null, error = null } = {}) {
  const roleHomePath = roleHome(user);
  let title = '页面走丢了';
  let heading = '这张桌子好像不在布局里';
  let copy = '链接可能写错了，或者页面已经搬走。回到首页重新开始吧。';
  let iconName = 'search';
  let code = '404';
  if (kind === 'forbidden') {
    title = '没有访问权限';
    heading = '这里不是当前角色的工作区';
    copy = '你正在使用' + (ROLE_LABEL[user?.role] || '当前') + '账号，这个页面需要其他角色。可以切换演示账号，或回到属于你的首页。';
    iconName = 'lock'; code = '403';
  } else if (kind === 'error') {
    title = '页面加载出错';
    heading = '页面加载遇到了一点问题';
    copy = error?.message || '请检查后端是否在运行，然后再试一次。';
    iconName = 'alert'; code = '!';
  }
  setDocumentTitle(title);
  appEl.innerHTML = '<div class="page page--narrow"><div class="card card--pad" style="margin-top:32px;text-align:center;padding:44px 24px;">'
    + '<div class="empty-state__icon" style="margin:0 auto 14px;">' + icon(iconName, 30) + '</div>'
    + '<div class="eyebrow">' + esc(code) + '</div><h1 class="page-title">' + esc(heading) + '</h1>'
    + '<p class="page-lead" style="margin:8px auto 20px;">' + esc(copy) + '</p>'
    + '<div class="btn-row" style="justify-content:center;">'
    + (kind === 'error' ? '<button type="button" class="btn btn--primary" data-retry-route>' + icon('refresh', 17) + '再试一次</button>' : '<a class="btn btn--primary" href="#' + roleHomePath + '">' + icon('home', 17) + '回到我的首页</a>')
    + (kind === 'forbidden' ? '<a class="btn btn--ghost" href="#/login">' + icon('user', 17) + '切换账号</a>' : '')
    + '</div></div></div>';
  appEl.querySelector('[data-retry-route]')?.addEventListener('click', () => handleRoute());
}

async function handleRoute() {
  const seq = ++navigationSeq;
  runCleanups();
  closeOpenModals();
  document.body.classList.remove('print-view');

  const { path, search, query } = parseHashPath();
  const fullPath = path + (search ? '?' + search : '');
  if (path === '/') {
    location.replace(location.pathname + location.search + '#/home');
    return;
  }
  const user = getToken() ? getUser() : null;
  const matched = matchRoute(path);
  renderHeader(path);
  window.scrollTo({ top: 0, left: 0, behavior: 'instant' });

  if (!matched) {
    renderProblem('notfound', { user });
    return;
  }
  const { route, params } = matched;
  if (route.access !== 'public' && !user) {
    location.replace('#/login?next=' + encodeURIComponent(fullPath) + '&need=1');
    return;
  }
  if (!isAllowed(route, user)) {
    renderProblem('forbidden', { user });
    return;
  }
  const context = {
    app: appEl,
    user,
    params,
    query,
    path,
    fullPath,
    navigate,
    setTitle: setDocumentTitle,
    isCurrent: () => seq === navigationSeq,
    onCleanup(fn) { if (typeof fn === 'function') cleanups.push(fn); },
    refreshHeader: () => renderHeader(path)
  };
  try {
    await route.page(context);
  } catch (error) {
    if (seq !== navigationSeq) return;
    renderProblem('error', { user, error });
  }
}

async function boot() {
  if (started) return;
  started = true;
  renderFooter();
  renderHeader('/home');
  try {
    if (getToken()) await refreshMe();
  } catch (error) {
    if (error?.status === 401) {
      clearSession();
      toast('登录状态已过期，请重新登录。', 'warning');
    }
  }
  window.addEventListener('hashchange', () => { handleRoute(); });
  if (!location.hash || location.hash === '#' || location.hash === '#/') {
    history.replaceState(null, '', location.pathname + location.search + '#/home');
  }
  await handleRoute();
}

boot().catch((error) => {
  appEl.innerHTML = '<div class="page page--narrow"><div class="card card--pad" style="margin-top:32px;text-align:center;">'
    + '<h1 class="page-title">应用启动失败</h1><p class="page-lead">' + esc(error?.message || String(error)) + '</p>'
    + '<button type="button" class="btn btn--primary mt-2" onclick="location.reload()">刷新页面</button></div></div>';
});
