import { api } from '../api.js';
import { icon, typeIcon } from '../icons.js';
import { esc, loadingBlock, pageHeading, emptyState, statusBadge, fmtDate, fmtTimeRange, fmtDateTime, fmtDateTimeFull, statCard, AREA_LABEL, ROLE_LABEL, toast, setButtonBusy, inlineError, confirmDialog, noticeBox, formatPrice } from '../ui.js';
import { renderLayoutSvg, countLayout, analyzeLayout } from '../layout.js';

const FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'pending_merchant', label: '待确认' },
  { key: 'confirmed', label: '已确认' },
  { key: 'needs_adjust', label: '需调整' },
  { key: 'draft', label: '草稿' },
  { key: 'completed', label: '已完成' },
  { key: 'rejected', label: '已拒绝' },
  { key: 'cancelled', label: '已取消' }
];

function themeFor(res) { return res.area_type === 'hall' ? 'hall' : (res.room_theme || 'forest'); }
function areaTitle(res) { return res.area_type === 'hall' ? '大厅 · 心仪摆放偏好' : (res.room_name || '包厢预约'); }
function editHref(res) {
  if (res.area_type === 'hall') return '#/hall?edit=' + res.id;
  return '#/rooms/' + res.room_id + '?edit=' + res.id;
}
function canEdit(res) { return res.status === 'draft' || res.status === 'needs_adjust'; }
function canCancel(res) { return res.status === 'draft' || res.status === 'pending_merchant' || res.status === 'needs_adjust'; }

function layoutInfo(layout) {
  if (!layout) return null;
  const counts = countLayout(layout);
  const analysis = analyzeLayout(layout, layout.width, layout.height);
  return { counts, analysis };
}

function reservationCard(res) {
  const layout = res.layout || res.layout_json;
  const svg = layout ? renderLayoutSvg(layout, { theme: themeFor(res), showGrid: false, label: areaTitle(res) + '布局快照缩略图' }) : '';
  const meta = []
    .concat(res.template_name ? ['<span>' + icon('layout', 14) + '模板：' + esc(res.template_name) + '</span>'] : ['<span>' + icon('layout', 14) + (res.area_type === 'hall' ? '摆放偏好单' : '自定义布局') + '</span>'])
    .concat(['<span>' + icon('table', 14) + esc(res.table_count) + ' 桌</span>', '<span>' + icon('chair', 14) + esc(res.chair_count) + ' 椅</span>', '<span>' + icon('clock', 14) + '提交于 ' + esc(fmtDateTime(res.created_at)) + '</span>']);
  const badges = [statusBadge(res.status, 'reservation')];
  if (res.area_type === 'hall' && res.layout_status) badges.push(statusBadge(res.layout_status, 'layout'));
  if (res.layout_order_id) badges.push('<span class="badge badge--info">' + icon('printer', 13) + ' 有摆放单</span>');
  let noteHtml = '';
  if (res.merchant_note) noteHtml = '<div class="res-card__note">' + icon('info', 13) + ' 商家备注：' + esc(res.merchant_note) + '</div>';
  else if (res.note) noteHtml = '<div class="res-card__note">' + icon('edit', 13) + ' 我的备注：' + esc(res.note) + '</div>';
  const actions = [
    '<a class="btn btn--soft btn--sm" href="#/reservations/' + res.id + '">' + icon('eye', 16) + '查看布局</a>'
  ];
  if (canEdit(res)) actions.push('<a class="btn btn--ghost btn--sm" href="' + editHref(res) + '">' + icon('edit', 15) + (res.status === 'needs_adjust' ? '调整并重新提交' : '继续编辑') + '</a>');
  if (canCancel(res)) actions.push('<button type="button" class="btn btn--ghost btn--sm" data-cancel-id="' + res.id + '">' + icon('x', 15) + '取消预约</button>');
  return '<article class="res-card" data-res-id="' + res.id + '">'
    + '<a class="res-card__thumb" href="#/reservations/' + res.id + '" aria-label="查看预约 ' + res.id + ' 的布局快照">' + svg + '</a>'
    + '<div class="res-card__main"><div class="res-card__top"><span class="chip chip--brand">' + icon(res.area_type === 'hall' ? 'layout' : 'door', 13) + ' ' + esc(AREA_LABEL[res.area_type] || res.area_type) + '</span>'
    + '<h3 class="res-card__title">' + esc(areaTitle(res)) + '</h3>' + badges.join('') + '</div>'
    + '<div class="res-card__meta"><span>' + icon('calendar', 14) + esc(fmtDate(res.start_time)) + ' · ' + esc(fmtTimeRange(res.start_time, res.end_time)) + '</span><span>' + icon('users', 14) + esc(res.party_size) + ' 人</span>' + meta.join('') + '</div>'
    + noteHtml
    + '<div class="res-card__id">预约 #' + res.id + ' · 更新于 ' + esc(fmtDateTime(res.updated_at)) + '</div></div>'
    + '<div class="res-card__side"><div class="res-card__actions">' + actions.join('') + '</div></div></article>';
}

export async function renderReservationsPage(ctx) {
  ctx.setTitle('我的预约');
  ctx.app.innerHTML = '<div class="page">' + loadingBlock('正在读取我的预约…') + '</div>';
  let rows;
  try {
    rows = await api('/api/reservations/my');
  } catch (err) {
    if (!ctx.isCurrent()) return;
    ctx.app.innerHTML = '<div class="page">' + emptyState({ iconName: 'alert', title: '我的预约没有加载出来', text: err.message || '请稍后再试', action: '<button type="button" class="btn btn--primary" data-retry-my>' + icon('refresh', 17) + '重新加载</button>' }) + '</div>';
    ctx.app.querySelector('[data-retry-my]')?.addEventListener('click', () => renderReservationsPage(ctx));
    return;
  }
  if (!ctx.isCurrent()) return;
  let activeFilter = 'all';

  const counts = { all: rows.length };
  rows.forEach((row) => { counts[row.status] = (counts[row.status] || 0) + 1; });
  const stats = '<div class="stat-grid">'
    + statCard({ label: '全部预约', value: rows.length, hint: '包含草稿与历史预约', iconName: 'clipboard' })
    + statCard({ label: '待商家确认', value: counts.pending_merchant || 0, hint: '商家确认、拒绝或要求调整', iconName: 'clock' })
    + statCard({ label: '需调整', value: counts.needs_adjust || 0, hint: '根据商家备注修改后重新提交', iconName: 'edit' })
    + statCard({ label: '已确认', value: counts.confirmed || 0, hint: '到时可查看摆放单与布局快照', iconName: 'check' })
    + '</div>';

  ctx.app.innerHTML = '<div class="page">'
    + pageHeading({ eyebrow: 'MY RESERVATIONS', title: '我的预约', lead: '这里保存了每一次大厅摆放偏好和包厢布局的快照。待确认、需调整和草稿预约可以取消或修改；历史预约保留只读记录。', actions: '<a class="btn btn--primary" href="#/hall">' + icon('layout', 17) + '预约大厅</a><a class="btn btn--soft" href="#/rooms">' + icon('door', 17) + '预约包厢</a>' })
    + stats
    + '<div id="my-reservations-area"></div>'
    + '</div>';
  const area = document.getElementById('my-reservations-area');

  function renderTabs() {
    const tabs = FILTERS.filter((f) => f.key === 'all' || counts[f.key]).map((f) => '<button type="button" class="' + (activeFilter === f.key ? 'is-active' : '') + '" data-res-filter="' + f.key + '">' + esc(f.label) + '<span class="tab-list__count">' + (counts[f.key] || 0) + '</span></button>').join('');
    return '<div class="tab-list" role="tablist" aria-label="按预约状态筛选">' + tabs + '</div>';
  }

  function renderArea() {
    let visible = activeFilter === 'all' ? rows : rows.filter((r) => r.status === activeFilter);
    let body = '';
    if (!rows.length) {
      body = emptyState({ iconName: 'calendar', title: '还没有预约', text: '先去布置一场大厅的心仪摆放，或挑一间主题包厢吧。', action: '<a class="btn btn--primary" href="#/hall">' + icon('layout', 17) + '预约大厅</a><a class="btn btn--soft" href="#/rooms">' + icon('door', 17) + '预约包厢</a>' });
      area.innerHTML = body;
      return;
    }
    if (!visible.length) {
      const filterLabel = FILTERS.find((f) => f.key === activeFilter)?.label || activeFilter;
      body = '<div class="card card--pad">' + emptyState({ iconName: 'filter', title: '没有“' + filterLabel + '”状态的预约', text: '切换其他状态，或查看全部预约。', action: '<button type="button" class="btn btn--soft btn--sm" data-res-show-all>查看全部预约</button>' }) + '</div>';
    } else {
      body = '<div class="reservations-list">' + visible.map(reservationCard).join('') + '</div>';
    }
    area.innerHTML = renderTabs() + '<div class="mt-2">' + body + '</div>';
    area.querySelectorAll('[data-res-filter]').forEach((button) => button.addEventListener('click', () => {
      activeFilter = button.dataset.resFilter;
      renderArea();
    }));
    area.querySelector('[data-res-show-all]')?.addEventListener('click', () => { activeFilter = 'all'; renderArea(); });
    area.querySelectorAll('[data-cancel-id]').forEach((button) => button.addEventListener('click', () => cancelOne(Number(button.dataset.cancelId), button)));
  }

  async function cancelOne(id, button) {
    const target = rows.find((r) => r.id === id);
    if (!target) return;
    const ok = await confirmDialog({ title: '取消这条预约？', message: '预约 #' + id + '（' + esc(areaTitle(target)) + '）取消后状态会变为“已取消”，不能恢复。', confirmLabel: '确认取消预约', cancelLabel: '再想想', tone: 'danger' });
    if (!ok || !ctx.isCurrent()) return;
    setButtonBusy(button, true);
    try {
      const updated = await api('/api/reservations/' + id + '/cancel', { method: 'POST' });
      if (!ctx.isCurrent()) return;
      rows = rows.map((r) => (r.id === id ? updated : r));
      counts[target.status] = Math.max(0, (counts[target.status] || 0) - 1);
      counts.cancelled = (counts.cancelled || 0) + 1;
      toast('预约已取消。', 'success');
      renderArea();
      const statHost = ctx.app.querySelector('.stat-grid');
      if (statHost) statHost.remove();
    } catch (err) {
      if (!ctx.isCurrent()) return;
      toast(err.message || '取消失败，请稍后重试。', 'error');
      setButtonBusy(button, false);
    }
  }

  renderArea();
}

export async function renderReservationDetailPage(ctx) {
  ctx.setTitle('预约详情');
  ctx.app.innerHTML = '<div class="page">' + loadingBlock('正在读取预约详情…') + '</div>';
  const id = Number(ctx.params.id);
  let res;
  try {
    res = await api('/api/reservations/' + id);
  } catch (err) {
    if (!ctx.isCurrent()) return;
    ctx.app.innerHTML = '<div class="page">' + emptyState({ iconName: 'alert', title: '没有找到这条预约', text: err.message || '你可能没有权限查看它。', action: '<a class="btn btn--primary" href="#/reservations">' + icon('arrowLeft', 17) + '返回我的预约</a>' }) + '</div>';
    return;
  }
  if (!ctx.isCurrent()) return;
  let order = null;
  if (res.layout_order_id) {
    try { order = await api('/api/reservations/' + id + '/layout-order'); } catch { order = null; }
    if (!ctx.isCurrent()) return;
  }
  const layout = res.layout || res.layout_json;
  const info = layoutInfo(layout);
  const counts = info ? info.counts : { tables: res.table_count, chairs: res.chair_count };
  const theme = themeFor(res);

  let guidance = '';
  if (res.status === 'draft') guidance = noticeBox('info', '这是草稿，还没有提交给商家', '确认日期、时段与布局无误后，可以继续编辑并提交，或直接取消这份草稿。');
  else if (res.status === 'pending_merchant') guidance = noticeBox('wait', '等待商家确认', '商家会查看你的布局快照；确认后会生成工作人员摆放单，也可能拒绝或要求你调整。');
  else if (res.status === 'needs_adjust') guidance = noticeBox('wait', '商家希望你调整后再提交', '请查看下方的商家备注，点击“调整并重新提交”修改时间、人数或布局，提交后会重新进入待确认状态。');
  else if (res.status === 'confirmed') guidance = noticeBox('success', '商家已确认这场预约', res.area_type === 'hall' ? '大厅摆放偏好已被接受，商家已生成工作人员摆放单。' : '包厢时段已锁定，商家可查看并打印布局与摆放信息。');
  else if (res.status === 'rejected') guidance = noticeBox('danger', '这条预约已被商家拒绝', res.merchant_note || '商家没有填写补充说明。');
  else if (res.status === 'cancelled') guidance = noticeBox('info', '这条预约已取消', '已取消的预约保留布局快照作为记录，不能恢复或修改。');
  else if (res.status === 'completed') guidance = noticeBox('info', '这场预约已完成', '感谢使用，希望你们玩得尽兴。布局快照仍可随时查看。');

  const notes = [];
  if (res.note) notes.push('<div class="timeline-note"><strong>我的备注</strong>' + esc(res.note) + '</div>');
  if (res.merchant_note) notes.push('<div class="timeline-note timeline-note--merchant"><strong>商家备注</strong>' + esc(res.merchant_note) + '</div>');
  if (order) notes.push('<div class="timeline-note"><strong>工作人员摆放单 #' + order.id + ' · ' + esc(order.status === 'printed' ? '已登记打印' : order.status === 'void' ? '已作废' : '待打印') + '</strong>' + (order.merchant_note ? esc(order.merchant_note) : '可在摆放单页面打印或导出 JSON。') + '</div>');

  const actions = [];
  actions.push('<a class="btn btn--ghost" href="#/reservations">' + icon('arrowLeft', 17) + '返回我的预约</a>');
  if (canEdit(res)) actions.push('<a class="btn btn--primary" href="' + editHref(res) + '">' + icon('edit', 17) + (res.status === 'needs_adjust' ? '调整并重新提交' : '继续编辑') + '</a>');
  if (canCancel(res)) actions.push('<button type="button" class="btn btn--danger-ghost" data-detail-cancel>' + icon('x', 17) + '取消预约</button>');
  if (order) actions.push('<a class="btn btn--ink" href="#/print/order/' + res.id + '">' + icon('printer', 17) + '查看摆放单 / 打印</a>');

  const templateLine = res.area_type === 'room' ? (res.template_name ? '使用已上架模板：' + esc(res.template_name) : '自行定制布局') : '大厅摆放偏好单（不锁定具体桌位）';
  const analysisLine = info ? (info.analysis.outOfBounds.length ? '<span class="badge badge--danger">' + info.analysis.outOfBounds.length + ' 个越界</span>' : '<span class="badge badge--success">边界正常</span>') + ' ' + (info.analysis.severeOverlaps.length ? '<span class="badge badge--danger">' + info.analysis.severeOverlaps.length + ' 组严重重叠</span>' : info.analysis.overlaps.length ? '<span class="badge badge--attention">' + info.analysis.overlaps.length + ' 组轻微重叠</span>' : '<span class="badge badge--success">无重叠</span>') : '';

  ctx.app.innerHTML = '<div class="page page--wide">'
    + '<div class="row row--between mb-2"><a class="section__link" href="#/reservations">' + icon('arrowLeft', 16) + '我的预约</a><span class="small muted">预约 #' + res.id + '</span></div>'
    + '<div class="page-heading"><div class="page-heading__copy"><div class="eyebrow">' + esc(AREA_LABEL[res.area_type] || '') + ' RESERVATION</div><h1 class="page-title">' + esc(areaTitle(res)) + '</h1>'
    + '<div class="row mt-1">' + statusBadge(res.status, 'reservation') + (res.area_type === 'hall' && res.layout_status ? ' ' + statusBadge(res.layout_status, 'layout') : '') + '</div></div>'
    + '<div class="page-heading__actions">' + actions.join('') + '</div></div>'
    + guidance
    + '<div class="split" style="margin-top:18px;"><div class="stack">'
    + '<section class="card card--pad"><div class="section-title-sm">' + icon('calendar', 19) + ' 预约信息</div>'
    + '<dl class="detail-list mt-2">'
    + '<div class="detail-list__item"><dt>日期</dt><dd>' + esc(fmtDate(res.start_time)) + '</dd></div>'
    + '<div class="detail-list__item"><dt>时间段</dt><dd>' + esc(fmtTimeRange(res.start_time, res.end_time)) + '</dd></div>'
    + '<div class="detail-list__item"><dt>人数</dt><dd>' + esc(res.party_size) + ' 人</dd></div>'
    + '<div class="detail-list__item"><dt>区域 / 包厢</dt><dd>' + esc(res.area_type === 'hall' ? '大厅' : (res.room_name || '—')) + '</dd></div>'
    + '<div class="detail-list__item"><dt>布置方式</dt><dd>' + templateLine + '</dd></div>'
    + '<div class="detail-list__item"><dt>桌椅数量</dt><dd>' + esc(counts.tables) + ' 张桌 · ' + esc(counts.chairs) + ' 把椅</dd></div>'
    + '<div class="detail-list__item"><dt>提交时间</dt><dd>' + esc(fmtDateTimeFull(res.created_at)) + '</dd></div>'
    + '<div class="detail-list__item"><dt>最近更新</dt><dd>' + esc(fmtDateTimeFull(res.updated_at)) + '</dd></div>'
    + '</dl></section>'
    + '<section class="card card--pad"><div class="section__head"><div><div class="section-title-sm">' + icon('layout', 19) + ' 布局快照（只读）</div><p class="help-text">这是提交时保存的布局；后续修改商家模板或大厅基准布局不会改变这份快照。</p></div></div>'
    + '<div class="layout-frame">' + renderLayoutSvg(layout, { theme, showGrid: true, label: areaTitle(res) + '预约布局快照' })
    + '<div class="layout-frame__caption"><span>场地 ' + esc(layout?.width) + ' × ' + esc(layout?.height) + ' · ' + esc(counts.tables) + ' 张桌 · ' + esc(counts.chairs) + ' 把椅</span><span>' + analysisLine + '</span></div></div></section>'
    + (notes.length ? '<section class="card card--pad"><div class="section-title-sm">' + icon('info', 19) + ' 备注与状态记录</div><div class="timeline-notes mt-2">' + notes.join('') + '</div></section>' : '')
    + '</div><aside class="sticky-side"><div class="summary-card"><div class="summary-title">' + icon('clipboard', 18) + ' 接下来</div>'
    + '<p class="help-text">' + (res.status === 'needs_adjust' ? '根据商家备注修改并重新提交；提交后请等待商家再次确认。' : res.status === 'pending_merchant' ? '等待商家处理。待确认预约可随时取消。' : res.status === 'confirmed' ? '预约已确认' + (order ? '，可查看并打印工作人员摆放单。' : '。') : res.status === 'draft' ? '继续编辑并正式提交，商家才会看到。' : '这份预约已归档，布局快照仍可查看。') + '</p>'
    + (order ? '<a class="btn btn--ink btn--block" href="#/print/order/' + res.id + '">' + icon('printer', 17) + '打开摆放单</a>' : '')
    + '<a class="btn btn--ghost btn--block" href="#/reservations">' + icon('arrowLeft', 17) + '返回我的预约</a></div></aside></div>'
    + '</div>';

  const cancelBtn = ctx.app.querySelector('[data-detail-cancel]');
  if (cancelBtn) cancelBtn.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: '取消这条预约？', message: '取消后状态会变为“已取消”，不能恢复。', confirmLabel: '确认取消预约', cancelLabel: '再想想', tone: 'danger' });
    if (!ok || !ctx.isCurrent()) return;
    setButtonBusy(cancelBtn, true);
    try {
      await api('/api/reservations/' + id + '/cancel', { method: 'POST' });
      if (!ctx.isCurrent()) return;
      toast('预约已取消。', 'success');
      renderReservationDetailPage(ctx);
    } catch (err) {
      if (!ctx.isCurrent()) return;
      toast(err.message || '取消失败，请稍后重试。', 'error');
      setButtonBusy(cancelBtn, false);
    }
  });
}
