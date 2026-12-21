import { api } from '../api.js';
import { icon } from '../icons.js';
import { esc, loadingBlock, pageHeading, statCard, statusBadge, fmtDateTime, emptyState, openModal, confirmDialog, toast, setButtonBusy, noticeBox } from '../ui.js';
import { renderLayoutSvg } from '../layout.js';

const STATUS_TABS = [
  ['all', '全部模板'], ['draft', '草稿'], ['pending_review', '待审核'], ['published', '已上架'], ['rejected', '已驳回']
];

export async function renderMerchantTemplatesPage(ctx) {
  ctx.setTitle('模板管理');
  ctx.app.innerHTML = '<div class="page">' + loadingBlock('正在读取包厢模板…') + '</div>';
  let templates = [], rooms = [];
  try { ({ templates, rooms } = await loadTemplates()); }
  catch (err) {
    if (!ctx.isCurrent()) return;
    ctx.app.innerHTML = '<div class="page">' + emptyState({ iconName: 'alert', title: '模板管理没有加载出来', text: err.message || '请稍后再试', action: '<button type="button" class="btn btn--primary" data-retry-tpl>' + icon('refresh', 17) + '重新加载</button>' }) + '</div>';
    ctx.app.querySelector('[data-retry-tpl]')?.addEventListener('click', () => renderMerchantTemplatesPage(ctx));
    return;
  }
  if (!ctx.isCurrent()) return;

  const initialRoom = ctx.query.get('room') || '';
  const filters = { status: 'all', room: initialRoom, keyword: '' };

  ctx.app.innerHTML = '<div class="page page--wide">'
    + pageHeading({ eyebrow: 'ROOM TEMPLATES', title: '包厢模板管理', lead: '为包厢设计可重复使用的布局：草稿可继续编辑，提交后等待管理员审核；审核通过才会出现在游客的模板卡片中。游客也可以基于模板副本自行定制。', actions: '<a class="btn btn--ghost" href="#/merchant">' + icon('arrowLeft', 17) + '返回工作台</a><a class="btn btn--primary" href="#/merchant/templates/new">' + icon('plus', 17) + '新建模板</a>' })
    + '<div class="stat-grid" id="tpl-stats"></div>'
    + '<div id="tpl-notice"></div>'
    + '<section class="section"><div class="tab-list" id="tpl-tabs" role="tablist" aria-label="按审核状态筛选模板"></div>'
    + '<div class="filter-bar mt-1"><label class="field"><span class="field__label">包厢</span><select class="input input--sm" id="tpl-room-filter"></select></label><label class="field grow"><span class="field__label">搜索模板</span><input class="input input--sm" id="tpl-keyword" type="search" placeholder="按模板名称或说明搜索"></label><button type="button" class="btn btn--ghost btn--sm" id="tpl-reset">' + icon('refresh', 15) + '重置筛选</button></div>'
    + '<p class="help-text" id="tpl-count"></p><div id="tpl-grid" class="template-grid mt-1"></div></section></div>';

  const statsEl = document.getElementById('tpl-stats');
  const tabsEl = document.getElementById('tpl-tabs');
  const roomSel = document.getElementById('tpl-room-filter');
  const keywordEl = document.getElementById('tpl-keyword');
  const countEl = document.getElementById('tpl-count');
  const gridEl = document.getElementById('tpl-grid');
  const noticeEl = document.getElementById('tpl-notice');
  let templatesBound = false;
  let roomsBound = false;

  function fillFilters() {
    if (!templatesBound) {
      if (!rooms.some((r) => String(r.id) === filters.room)) filters.room = '';
      roomSel.innerHTML = '<option value="">全部包厢</option>' + rooms.map((r) => '<option value="' + r.id + '"' + (String(r.id) === filters.room ? ' selected' : '') + '>' + esc(r.name) + '</option>').join('');
      templatesBound = true;
      roomSel.addEventListener('change', () => { filters.room = roomSel.value; paintGrid(); });
      keywordEl.addEventListener('input', () => { filters.keyword = keywordEl.value; paintGrid(); });
    }
    // 房间列表可能在编辑后变化，保持选择有效。
    const exists = rooms.some((r) => String(r.id) === filters.room);
    if (!exists && filters.room) { filters.room = ''; roomSel.value = ''; }
  }

  function paintStats() {
    const c = (s) => templates.filter((t) => t.status === s).length;
    statsEl.innerHTML = statCard({ label: '模板总数', value: templates.length, hint: '含草稿、审核中和已上架', iconName: 'layout' })
      + statCard({ label: '草稿', value: c('draft'), hint: '可以继续编辑并提交审核', iconName: 'edit' })
      + statCard({ label: '等待审核', value: c('pending_review'), hint: '管理员审核前不会展示给游客', iconName: 'clock' })
      + statCard({ label: '已上架', value: c('published'), hint: '游客预约包厢时可直接选择', iconName: 'check' });
    const rejected = c('rejected');
    noticeEl.innerHTML = rejected ? noticeBox('danger', '有 ' + rejected + ' 个模板被驳回', '请查看卡片中的审核说明，编辑修正后重新提交审核。') : '';
  }

  function paintTabs() {
    tabsEl.innerHTML = STATUS_TABS.map(([value, label]) => {
      const n = value === 'all' ? templates.length : templates.filter((t) => t.status === value).length;
      return '<button type="button" role="tab" class="' + (filters.status === value ? 'is-active' : '') + '" data-tpl-tab="' + value + '">' + esc(label) + '<span class="tab-list__count">' + n + '</span></button>';
    }).join('');
    tabsEl.querySelectorAll('[data-tpl-tab]').forEach((btn) => btn.addEventListener('click', () => { filters.status = btn.dataset.tplTab; paintTabs(); paintGrid(); }));
  }

  function filtered() {
    const q = filters.keyword.trim().toLowerCase();
    return templates.filter((t) => {
      if (filters.status !== 'all' && t.status !== filters.status) return false;
      if (filters.room && String(t.room_id) !== String(filters.room)) return false;
      if (q && !(String(t.name || '') + ' ' + String(t.description || '') + ' ' + String(t.room_name || '')).toLowerCase().includes(q)) return false;
      return true;
    });
  }

  function templateCard(t) {
    const editable = t.status === 'draft' || t.status === 'rejected';
    const badges = statusBadge(t.status, 'template');
    const reviewBox = t.review_note
      ? '<div class="review-note-box' + (t.status === 'published' ? ' review-note-box--ok' : '') + '"><strong>' + (t.status === 'published' ? '审核通过说明' : '审核意见') + '</strong>' + esc(t.review_note) + '</div>'
      : '';
    let actions = '<button type="button" class="btn btn--soft btn--sm" data-tpl-preview="' + t.id + '">' + icon('eye', 15) + '查看预览</button>';
    if (editable) {
      actions += '<a class="btn btn--ghost btn--sm" href="#/merchant/templates/' + t.id + '/edit">' + icon('edit', 15) + '编辑模板</a>';
      actions += '<button type="button" class="btn btn--primary btn--sm" data-tpl-submit="' + t.id + '">' + icon('check', 15) + (t.status === 'rejected' ? '重新提交审核' : '提交审核') + '</button>';
    }
    if (t.status === 'pending_review') actions += '<span class="small muted">审核中，暂不可编辑</span>';
    if (t.status === 'published') actions += '<span class="small muted">已上架，游客可见</span>';
    return '<article class="card template-card" data-template-card="' + t.id + '">'
      + '<div class="template-card__visual">' + renderLayoutSvg(t.layout, { theme: t.room_theme || 'forest', showGrid: false, label: t.name + '模板预览' }) + '<div class="template-card__badge">' + badges + '</div></div>'
      + '<div class="template-card__body"><div class="row row--between"><span class="chip">' + icon('door', 13) + ' ' + esc(t.room_name || ('包厢 #' + t.room_id)) + '</span><span class="small muted">模板 #' + t.id + '</span></div>'
      + '<h3 class="template-card__name">' + esc(t.name) + '</h3>'
      + '<p class="template-card__desc">' + esc(t.description || '商家还没有填写模板说明。') + '</p>'
      + '<div class="template-card__facts"><span class="chip">' + icon('users', 13) + '适合 ' + esc(t.capacity) + ' 人</span><span class="chip">' + esc(t.table_count) + ' 桌 · ' + esc(t.chair_count) + ' 椅</span></div>'
      + reviewBox
      + '<p class="help-text">更新于 ' + esc(fmtDateTime(t.updated_at)) + (t.reviewed_by_name ? ' · 审核人：' + esc(t.reviewed_by_name) : '') + '</p>'
      + '<div class="template-card__actions">' + actions + '</div></div></article>';
  }

  function paintGrid() {
    const rows = filtered();
    countEl.textContent = '显示 ' + rows.length + ' / 共 ' + templates.length + ' 个模板';
    if (!templates.length) {
      gridEl.innerHTML = emptyState({ iconName: 'layout', title: '还没有包厢模板', text: '先为已创建的包厢设计一份桌椅布局，再提交管理员审核上架。', action: '<a class="btn btn--primary" href="#/merchant/templates/new">' + icon('plus', 17) + '新建模板</a>' });
      return;
    }
    if (!rows.length) {
      gridEl.innerHTML = '<div class="card card--pad" style="grid-column:1/-1;">' + emptyState({ iconName: 'filter', title: '没有符合条件的模板', text: '切换审核状态、包厢或关键词后再试试。', action: '<button type="button" class="btn btn--soft btn--sm" data-tpl-clear>重置筛选</button>' }) + '</div>';
      gridEl.querySelector('[data-tpl-clear]')?.addEventListener('click', resetFilters);
      return;
    }
    gridEl.innerHTML = rows.map(templateCard).join('');
  }

  function resetFilters() {
    filters.status = 'all'; filters.room = ''; filters.keyword = '';
    roomSel.value = ''; keywordEl.value = '';
    paintTabs(); paintGrid();
  }
  document.getElementById('tpl-reset').addEventListener('click', resetFilters);

  async function reload() {
    try { ({ templates, rooms } = await loadTemplates()); }
    catch (err) { if (ctx.isCurrent()) toast('刷新失败：' + (err.message || '请稍后重试'), 'error', 5000); return; }
    if (!ctx.isCurrent()) return;
    fillFilters(); paintStats(); paintTabs(); paintGrid();
  }

  function preview(t) {
    const body = '<div class="template-preview-large">' + renderLayoutSvg(t.layout, { theme: t.room_theme || 'forest', showGrid: true, label: t.name + '模板大图预览' }) + '</div>'
      + '<div class="detail-grid mt-2"><div><div class="section-title-sm">' + esc(t.name) + '</div><p>' + esc(t.description || '暂无说明') + '</p><p class="small muted">' + esc(t.room_name || '') + ' · 适合 ' + esc(t.capacity) + ' 人 · ' + esc(t.table_count) + ' 桌 / ' + esc(t.chair_count) + ' 椅</p></div>'
      + '<div><div class="section-title-sm">审核信息</div><p>' + statusBadge(t.status, 'template') + '</p>' + (t.review_note ? '<div class="review-note-box">' + esc(t.review_note) + '</div>' : '') + '</div></div>';
    openModal({ title: '模板预览 · ' + t.name, size: 'xl', body, footer: '<button type="button" class="btn btn--soft" data-preview-close>关闭预览</button>', onMount(dialog, close) { dialog.querySelector('[data-preview-close]')?.addEventListener('click', close); } });
  }

  async function submitForReview(t, button) {
    const ok = await confirmDialog({ title: '提交模板给管理员审核？', message: '模板「' + esc(t.name) + '」会进入“待审核”。审核期间不能编辑；通过后就会在游客的包厢预约页展示。', confirmLabel: '提交审核', cancelLabel: '再检查一下' });
    if (!ok || !ctx.isCurrent()) return;
    setButtonBusy(button, true);
    try {
      await api('/api/merchant/templates/' + t.id + '/submit', { method: 'POST' });
      if (!ctx.isCurrent()) return;
      toast('模板已提交给管理员审核。', 'success');
      await reload();
    } catch (err) {
      if (!ctx.isCurrent()) return;
      setButtonBusy(button, false);
      openModal({ title: '模板还不能提交审核', size: 'sm', body: '<div class="notice-box notice-box--danger">' + icon('alert', 19) + '<div><strong>提交没有成功</strong><p>' + esc(err.message || '请稍后重试') + '</p></div></div>', footer: '<button type="button" class="btn btn--primary" data-submit-error-close>知道了</button>', onMount(dialog, close) { dialog.querySelector('[data-submit-error-close]')?.addEventListener('click', close); } });
    }
  }

  gridEl.addEventListener('click', (event) => {
    const p = event.target.closest('[data-tpl-preview]');
    if (p) { const t = templates.find((x) => x.id === Number(p.dataset.tplPreview)); if (t) preview(t); return; }
    const s = event.target.closest('[data-tpl-submit]');
    if (s) { const t = templates.find((x) => x.id === Number(s.dataset.tplSubmit)); if (t) submitForReview(t, s); }
  });

  fillFilters(); paintStats(); paintTabs(); paintGrid();
}

async function loadTemplates() {
  const [templates, rooms] = await Promise.all([api('/api/merchant/templates'), api('/api/merchant/rooms')]);
  return { templates, rooms };
}
