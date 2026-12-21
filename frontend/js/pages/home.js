import { api } from '../api.js';
import { icon, typeIcon } from '../icons.js';
import { esc, loadingBlock, formatPrice, ROLE_LABEL, emptyState } from '../ui.js';
import { renderLayoutSvg, countLayout } from '../layout.js';

function loginNext(path) {
  return '/login?next=' + encodeURIComponent(path);
}

function heroActions(user, overview) {
  if (!user) {
    return '<a class="btn btn--primary btn--lg" href="#' + loginNext('/hall') + '">' + icon('calendar', 19) + '登录后预约大厅</a>'
      + '<button type="button" class="btn btn--ghost btn--lg" data-scroll="home-rooms">' + icon('door', 19) + '看看主题包厢</button>'
      + '<a class="btn btn--ghost btn--lg" href="#/register">' + icon('user', 19) + '注册游客账号</a>';
  }
  if (user.role === 'tourist') {
    return '<a class="btn btn--primary btn--lg" href="#/hall">' + icon('calendar', 19) + '预约大厅</a>'
      + '<a class="btn btn--ghost btn--lg" href="#/rooms">' + icon('door', 19) + '挑选主题包厢</a>'
      + '<a class="btn btn--ghost btn--lg" href="#/reservations">' + icon('list', 19) + '我的预约</a>';
  }
  if (user.role === 'merchant') {
    return '<a class="btn btn--primary btn--lg" href="#/merchant">' + icon('clipboard', 19) + '进入商家工作台</a>'
      + '<a class="btn btn--ghost btn--lg" href="#/merchant/hall">' + icon('layout', 19) + '维护大厅布局</a>';
  }
  return '<a class="btn btn--primary btn--lg" href="#/admin">' + icon('chart', 19) + '进入管理员后台</a>'
    + '<a class="btn btn--ghost btn--lg" href="#/admin/templates">' + icon('shield', 19) + '审核包厢模板</a>';
}

function featureCards() {
  const items = [
    { iconName: 'layout', num: '01', title: '大厅 · 心仪的摆放偏好', text: '从商家基准布局开始，添加桌椅、拖动与旋转。你提交的是摆放偏好单，商家确认后会变成工作人员的摆放单。' },
    { iconName: 'door', num: '02', title: '包厢 · 模板或自行定制', text: '选择管理员已审核上架的主题模板，也可以在模板副本或空白画布上自由布置，布局将随预约一起保存。' },
    { iconName: 'clipboard', num: '03', title: '确认 · 一张可打印的摆放单', text: '商家确认后自动生成工作人员摆放单，包含预约信息、桌椅数量与布局快照，可打印或导出 JSON。' }
  ];
  return items.map((f) => '<article class="feature"><span class="feature__num">' + f.num + '</span><div class="feature__icon">' + icon(f.iconName, 20) + '</div><h3>' + esc(f.title) + '</h3><p>' + esc(f.text) + '</p></article>').join('');
}

function roomCards(overview, user) {
  if (!overview.rooms?.length) return emptyState({ iconName: 'door', title: '暂时还没有开放的包厢', text: '商家上线包厢后会显示在这里。' });
  return '<div class="room-grid">' + overview.rooms.map((room) => {
    const templates = (overview.templates || []).filter((t) => t.room_id === room.id);
    const first = templates[0] || null;
    const visual = first?.layout
      ? renderLayoutSvg(first.layout, { theme: room.theme, showGrid: false, label: room.name + '主题预览' })
      : '<div style="padding:26px 8px;color:var(--ink-faint);font-size:12px;">等待商家布置第一套主题模板</div>';
    let action = '';
    if (!user) action = '<a class="btn btn--soft btn--sm" href="#' + loginNext('/rooms/' + room.id) + '">登录后预约 ' + icon('arrowRight', 17) + '</a>';
    else if (user.role === 'tourist') action = '<a class="btn btn--primary btn--sm" href="#/rooms/' + room.id + '">查看并预约 ' + icon('arrowRight', 17) + '</a>';
    else if (user.role === 'merchant') action = '<a class="btn btn--ghost btn--sm" href="#/merchant/rooms">管理此包厢</a>';
    return '<article class="card card--interactive room-card">'
      + '<div class="room-card__visual theme-' + esc(room.theme) + '">' + visual + '</div>'
      + '<div class="room-card__body">'
      + '<div class="room-card__title-row"><h3 class="room-card__title">' + esc(room.name) + '</h3><span class="chip chip--brand">' + icon('users', 13) + '可坐 ' + esc(room.capacity) + ' 人</span></div>'
      + '<p class="room-card__desc">' + esc(room.description || '一间等待你们开局的专属包厢。') + '</p>'
      + '<div class="room-card__meta"><span class="chip">' + icon('clock', 13) + esc(room.open_time) + '–' + esc(room.close_time) + '</span><span class="chip">' + icon('layout', 13) + templates.length + ' 套已上架模板</span></div>'
      + '<div class="room-card__foot"><span class="room-card__price">' + esc(formatPrice(room.price)) + '<small> · 按场预约</small></span>' + action + '</div>'
      + '</div></article>';
  }).join('') + '</div>';
}

export async function renderHomePage(ctx) {
  ctx.setTitle('回合桌游 · 场景预约');
  ctx.app.innerHTML = '<div class="page">' + loadingBlock('正在布置首页…') + '</div>';
  let overview;
  try {
    overview = await api('/api/public/overview');
  } catch (err) {
    if (!ctx.isCurrent()) return;
    ctx.app.innerHTML = '<div class="page"><div class="card card--pad" style="max-width:640px;margin:40px auto;text-align:center;">'
      + '<div class="empty-state__icon" style="margin:0 auto 12px;">' + icon('alert', 28) + '</div>'
      + '<h1 class="page-title" style="font-size:24px;">首页暂时没有加载出来</h1>'
      + '<p class="page-lead" style="margin:8px auto 16px;">' + esc(err.message || '无法连接服务器') + '</p>'
      + '<button type="button" class="btn btn--primary" data-retry-home>' + icon('refresh', 17) + '重新加载</button></div></div>';
    ctx.app.querySelector('[data-retry-home]')?.addEventListener('click', () => renderHomePage(ctx));
    return;
  }
  if (!ctx.isCurrent()) return;
  const user = ctx.user;
  const baseLayout = overview.base_layout || { width: overview.hall_width, height: overview.hall_height, items: [] };
  const counts = countLayout(baseLayout);
  const openStatus = overview.open_time + '–' + overview.close_time;
  let mySummary = '';
  if (user?.role === 'tourist') {
    try {
      const mine = await api('/api/reservations/my');
      if (!ctx.isCurrent()) return;
      const pending = mine.filter((r) => r.status === 'pending_merchant').length;
      const needs = mine.filter((r) => r.status === 'needs_adjust').length;
      const upcoming = mine.find((r) => r.status === 'confirmed');
      if (pending || needs || upcoming) {
        mySummary = '<div class="notice-box notice-box--info" style="margin-bottom:16px;align-items:center;justify-content:space-between;flex-wrap:wrap;">'
          + '<span style="display:flex;align-items:center;gap:8px;">' + icon('calendar', 18) + '<span>你好，' + esc(user.username) + '。'
          + (pending ? '有 <strong>' + pending + '</strong> 个预约在等商家确认。' : '') + (needs ? ' 有 <strong>' + needs + '</strong> 个预约需要你调整。' : '')
          + (upcoming ? ' 下一场已确认预约：' + esc(upcoming.room_name || '大厅') + '。' : '') + '</span></span>'
          + '<a class="btn btn--sm btn--primary" href="#/reservations">查看我的预约 ' + icon('arrowRight', 16) + '</a></div>';
      }
    } catch { /* 首页摘要失败不阻塞主内容 */ }
  }

  const greeting = user ? '<div class="row row--between" style="margin-bottom:14px;"><span class="row"><span class="chip chip--brand">' + icon('user', 14) + esc(ROLE_LABEL[user.role] || '用户') + ' · ' + esc(user.username) + '</span></span><span class="small muted">' + (user.role === 'tourist' ? '把心仪的桌面摆出来吧。' : user.role === 'merchant' ? '今天是处理预约与整理场景的一天。' : '所有模板与预约都在这里。') + '</span></div>' : '';

  ctx.app.innerHTML = '<div class="page">'
    + greeting + mySummary
    + '<section class="hero" aria-labelledby="hero-title">'
    + '<div class="hero__copy"><span class="hero__eyebrow">' + icon('pin', 14) + esc(overview.address || '城南店 · 仅设一个桌游场景') + '</span>'
    + '<h1 id="hero-title">把喜欢的那一桌，<br><em>提前摆好。</em></h1>'
    + '<p class="hero__lead">' + esc(overview.name) + '是一间只做桌面游戏的场景：一个明亮的大厅，三间主题包厢。选好时间，再安排你们的桌椅与座位。</p>'
    + '<div class="hero__actions">' + heroActions(user, overview) + '</div>'
    + '<div class="hero__meta"><span>' + icon('clock', 15) + '营业时间 ' + esc(openStatus) + '</span><span>' + icon('table', 15) + '大厅 ' + esc(overview.hall_table_stock) + ' 张桌 · ' + esc(overview.hall_chair_stock) + ' 把椅库存</span><span>' + icon('door', 15) + esc(overview.rooms.length) + ' 间主题包厢</span></div>'
    + '</div>'
    + '<div class="hero__art"><div class="hero-board">' + renderLayoutSvg(baseLayout, { theme: 'hall', showGrid: false, label: '大厅基准布局装饰图' }) + '</div>'
    + '<div class="hero-note"><span class="hero-note__icon">' + icon('layout', 18) + '</span><span><strong>大厅基准布局</strong><small>' + counts.tables + ' 张桌 · ' + counts.chairs + ' 把椅 · 可在线调整偏好</small></span></div></div>'
    + '</section>'

    + '<section class="section" aria-labelledby="ways-title"><div class="section__head"><div><div class="eyebrow">HOW IT WORKS</div><h2 class="section__title" id="ways-title">两种方式，同一个桌游夜晚</h2><p class="section__lead">大厅提交的是摆放偏好，包厢则是整间房的时间预约。两种都能保存布局快照。</p></div></div><div class="feature-grid">' + featureCards() + '</div></section>'

    + '<section class="section" id="home-rooms" aria-labelledby="rooms-title"><div class="section__head"><div><div class="eyebrow">ROOMS</div><h2 class="section__title" id="rooms-title">挑一间合眼缘的包厢</h2><p class="section__lead">已上架的主题模板由管理员审核；也可以以模板为底稿或从空白开始自行定制。</p></div>'
    + (user?.role === 'tourist' ? '<a class="section__link" href="#/rooms">全部包厢 ' + icon('arrowRight', 16) + '</a>' : '') + '</div>'
    + roomCards(overview, user) + '</section>'

    + '<section class="section" aria-labelledby="flow-title"><div class="section__head"><div><div class="eyebrow">FLOW</div><h2 class="section__title" id="flow-title">从想法到现场摆放单</h2></div></div><div class="steps-flow">'
    + [ ['选个时间', '挑选日期、开场与结束时间，填上预计人数。'],
        ['摆出心仪布局', '添加桌椅，拖动与旋转，检查库存与边界。'],
        ['等商家确认', '商家可确认、拒绝或请你调整后再提交。'],
        ['现场照单开桌', '确认即生成工作人员摆放单，可打印或导出 JSON。']
      ].map(([title, text]) => '<div class="step-card"><h3>' + esc(title) + '</h3><p>' + esc(text) + '</p></div>').join('')
    + '</div></section>'

    + '<section class="cta-band" aria-label="开始预约"><div><h2>' + (user?.role === 'tourist' ? '你的下一次开局，想摆在哪里？' : !user ? '准备好预约你的第一场桌游了吗？' : '场景已就绪，随时开始工作。') + '</h2><p>' + (user?.role === 'tourist' ? '大厅预约有库存与边界校验；提交后可在“我的预约”里随时查看布局快照。' : !user ? '登录游客账号，领取属于你的心仪布局偏好单。' : '按角色导航在顶部，可随时查看预约、模板与审计日志。') + '</p></div><div class="btn-row">'
    + (!user ? '<a class="btn btn--primary btn--lg" href="#/login">' + icon('user', 18) + '登录 / 使用演示账号</a><a class="btn btn--ghost btn--lg" href="#/register">注册新游客</a>'
      : user.role === 'tourist' ? '<a class="btn btn--primary btn--lg" href="#/hall">' + icon('layout', 18) + '去大厅摆一摆</a><a class="btn btn--ghost btn--lg" href="#/rooms">浏览包厢</a>'
      : user.role === 'merchant' ? '<a class="btn btn--primary btn--lg" href="#/merchant">进入工作台</a>'
      : '<a class="btn btn--primary btn--lg" href="#/admin">查看统计总览</a>') + '</div></section>'

    + '</div>';

  ctx.app.querySelectorAll('[data-scroll]').forEach((button) => {
    button.addEventListener('click', () => {
      const target = document.getElementById(button.dataset.scroll || '');
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
}
