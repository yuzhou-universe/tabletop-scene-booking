import { api, downloadWithAuth } from '../api.js';
import { icon } from '../icons.js';
import { esc, loadingBlock, pageHeading, statCard, statusBadge, fmtDate, fmtDateFull, fmtTimeRange, fmtDateTime, emptyState, openModal, confirmDialog, toast, setButtonBusy, inlineError, noticeBox, AREA_LABEL } from '../ui.js';
import { renderLayoutSvg, countLayout, analyzeLayout } from '../layout.js';

const STATUS_OPTIONS = [
  ['', '全部状态'], ['pending_merchant', '待确认'], ['needs_adjust', '需游客调整'], ['confirmed', '已确认'],
  ['completed', '已完成'], ['rejected', '已拒绝'], ['cancelled', '已取消'], ['draft', '草稿']
];

function areaTitle(res) { return res.area_type === 'hall' ? '大厅 · 心仪摆放偏好' : (res.room_name || '包厢预约'); }
function themeFor(res) { return res.area_type === 'hall' ? 'hall' : (res.room_theme || 'forest'); }

function errorModal(title, message) {
  openModal({
    title, size: 'sm',
    body: '<div class="notice-box notice-box--danger">' + icon('alert', 18) + '<div><strong>操作没有完成</strong><p>' + esc(message) + '</p></div></div>',
    footer: '<button type="button" class="btn btn--primary" data-err-close>知道了</button>',
    onMount(dialog, close) { dialog.querySelector('[data-err-close]')?.addEventListener('click', close); }
  });
}

function actionLabel(status) {
  return status === 'confirmed' ? '确认预约' : status === 'needs_adjust' ? '要求游客调整' : '拒绝预约';
}

function resCard(res) {
  const layout = res.layout || res.layout_json;
  const counts = countLayout(layout);
  const badges = [statusBadge(res.status, 'reservation')];
  if (res.area_type === 'hall' && res.layout_status) badges.push(statusBadge(res.layout_status, 'layout'));
  if (res.layout_order_id) badges.push('<span class="badge badge--info">' + icon('printer', 13) + ' 已生成摆放单</span>');
  const actions = ['<button type="button" class="btn btn--soft btn--sm" data-m-action="view" data-id="' + res.id + '">' + icon('eye', 16) + '查看布局</button>'];
  if (res.status === 'pending_merchant') {
    actions.push('<button type="button" class="btn btn--primary btn--sm" data-m-action="confirmed" data-id="' + res.id + '">' + icon('check', 16) + '确认预约</button>');
    actions.push('<button type="button" class="btn btn--soft btn--sm" data-m-action="needs_adjust" data-id="' + res.id + '">' + icon('edit', 16) + '要求调整</button>');
    actions.push('<button type="button" class="btn btn--danger-ghost btn--sm" data-m-action="rejected" data-id="' + res.id + '">' + icon('x', 16) + '拒绝</button>');
  } else if (res.status === 'needs_adjust') {
    actions.push('<button type="button" class="btn btn--danger-ghost btn--sm" data-m-action="rejected" data-id="' + res.id + '">' + icon('x', 16) + '拒绝预约</button>');
  } else if (res.status === 'confirmed') {
    actions.push('<button type="button" class="btn btn--soft btn--sm" data-m-action="completed" data-id="' + res.id + '">' + icon('check', 16) + '登记完成</button>');
  }
  if (res.layout_order_id) actions.push('<a class="btn btn--ink btn--sm" href="#/print/order/' + res.id + '">' + icon('printer', 16) + '摆放单</a>');

  const svg = renderLayoutSvg(layout, { theme: themeFor(res), showGrid: false, label: areaTitle(res) + '布局快照' });
  const noteLine = res.merchant_note
    ? '<div class="res-card__note">' + icon('info', 13) + ' 商家备注：' + esc(res.merchant_note) + '</div>'
    : (res.note ? '<div class="res-card__note">' + icon('edit', 13) + ' 游客备注：' + esc(res.note) + '</div>' : '');
  return '<article class="res-card">'
    + '<button type="button" class="res-card__thumb" data-m-action="view" data-id="' + res.id + '" aria-label="放大查看预约 ' + res.id + ' 的布局">' + svg + '</button>'
    + '<div class="res-card__main"><div class="res-card__top"><span class="chip chip--brand">' + icon(res.area_type === 'hall' ? 'layout' : 'door', 13) + ' ' + esc(AREA_LABEL[res.area_type] || '') + '</span><h3 class="res-card__title">' + esc(areaTitle(res)) + ' #' + res.id + '</h3>' + badges.join('') + '</div>'
    + '<div class="res-card__meta"><span>' + icon('user', 14) + esc(res.username || '游客') + ' · ' + esc(res.party_size) + ' 人</span><span>' + icon('calendar', 14) + esc(fmtDate(res.start_time)) + ' · ' + esc(fmtTimeRange(res.start_time, res.end_time)) + '</span><span>' + icon('table', 14) + esc(counts.tables) + ' 桌</span><span>' + icon('chair', 14) + esc(counts.chairs) + ' 椅</span>' + (res.template_name ? '<span>' + icon('layout', 14) + '模板：' + esc(res.template_name) + '</span>' : '') + '</div>'
    + noteLine
    + '<div class="res-card__id">创建于 ' + esc(fmtDateTime(res.created_at)) + (res.updated_at ? ' · 更新于 ' + esc(fmtDateTime(res.updated_at)) : '') + '</div></div>'
    + '<div class="res-card__side"><div class="res-card__actions">' + actions.join('') + '</div></div></article>';
}

function orderRows(orders) {
  if (!orders.length) return '<tr><td colspan="5"><div class="table-empty">' + icon('clipboard', 32) + '<p>还没有工作人员摆放单。确认大厅预约或包厢预约后，系统会自动生成。</p></div></td></tr>';
  return orders.map((order) => {
    const r = order.reservation || {};
    const isVoid = order.status === 'void';
    const statusLine = statusBadge(order.status, 'order') + (order.printed_at ? '<div class="cell-sub">打印于 ' + esc(fmtDateTime(order.printed_at)) + '</div>' : '');
    const actions = '<div class="btn-row">'
      + '<a class="btn btn--soft btn--sm" href="#/print/order/' + r.id + '">' + icon('printer', 15) + '查看 / 打印</a>'
      + '<button type="button" class="btn btn--ghost btn--sm" data-order-export="' + order.id + '">' + icon('download', 15) + '导出 JSON</button>'
      + (order.status === 'ready' ? '<button type="button" class="btn btn--ghost btn--sm" data-order-printed="' + order.id + '">' + icon('check', 15) + '登记已打印</button>' : '')
      + '</div>';
    return '<tr' + (isVoid ? ' style="opacity:.62"' : '') + '>'
      + '<td><div class="cell-title">摆放单 #' + order.id + '</div><div class="cell-sub">#R' + (r.id || '?') + ' · ' + esc(fmtDateTime(order.created_at)) + '</div></td>'
      + '<td><div class="cell-title">' + esc((r.area_type === 'hall' ? '大厅' : (r.room_name || '包厢')) + ' · ' + (r.username || '')) + '</div><div class="cell-sub">' + esc(fmtDate(r.start_time)) + ' · ' + esc(fmtTimeRange(r.start_time, r.end_time)) + ' · ' + esc(r.party_size || '') + ' 人</div></td>'
      + '<td><div class="strong">' + esc(order.table_count) + ' 桌 / ' + esc(order.chair_count) + ' 椅</div><div class="cell-sub">' + (order.note ? '游客：' + esc(order.note) : '') + (order.merchant_note ? ' 商家：' + esc(order.merchant_note) : '') + '</div></td>'
      + '<td>' + statusLine + '</td>'
      + '<td>' + actions + '</td></tr>';
  }).join('');
}

export async function renderMerchantDashboardPage(ctx) {
  ctx.setTitle('商家工作台');
  ctx.app.innerHTML = '<div class="page">' + loadingBlock('正在读取预约工作台…') + '</div>';
  let data;
  try {
    data = await loadData();
  } catch (err) {
    if (!ctx.isCurrent()) return;
    ctx.app.innerHTML = '<div class="page">' + emptyState({ iconName: 'alert', title: '工作台没有加载出来', text: err.message || '请稍后再试', action: '<button type="button" class="btn btn--primary" data-retry-dashboard>' + icon('refresh', 17) + '重新加载</button>' }) + '</div>';
    ctx.app.querySelector('[data-retry-dashboard]')?.addEventListener('click', () => renderMerchantDashboardPage(ctx));
    return;
  }
  if (!ctx.isCurrent()) return;

  const filters = { status: '', area: '', keyword: '' };
  const opts = (items, selected) => items.map(([value, label]) => '<option value="' + esc(value) + '"' + (value === selected ? ' selected' : '') + '>' + esc(label) + '</option>').join('');

  ctx.app.innerHTML = '<div class="page page--wide">'
    + pageHeading({ eyebrow: 'MERCHANT WORKBENCH', title: '商家工作台', lead: '跟进每一份大厅摆放偏好与包厢预约：确认会生成工作人员摆放单，要求调整时请写清需要游客修改的内容。', actions: '<a class="btn btn--soft" href="#/merchant/hall">' + icon('layout', 17) + '大厅布局</a><a class="btn btn--primary" href="#/merchant/templates/new">' + icon('plus', 17) + '新建模板</a>' })
    + '<div class="dashboard-banner"><div><span class="eyebrow">' + esc(ctx.user.username) + ' · 今日工作台</span><h2>把每一场落座安排妥当</h2><p class="muted">下面只显示当前场景内的预约。确认前系统会再次检查大厅库存与包厢时段，避免超订。</p></div><div class="dashboard-banner__date">' + icon('calendar', 16) + ' ' + esc(fmtDateFull(new Date())) + '</div></div>'
    + '<div class="stat-grid" id="merchant-stats"></div>'
    + '<div id="merchant-todo"></div>'
    + '<section class="section"><div class="section__head"><div><h2 class="section__title">预约列表</h2><p class="section__lead">查看游客提交的布局快照，并在此确认、拒绝或要求调整。</p></div><span class="muted small" id="merchant-res-count"></span></div>'
    + '<div class="filter-bar">'
    + '<label class="field"><span class="field__label">状态</span><select class="input input--sm" id="merchant-filter-status">' + opts(STATUS_OPTIONS, filters.status) + '</select></label>'
    + '<label class="field"><span class="field__label">区域</span><select class="input input--sm" id="merchant-filter-area"><option value="">全部区域</option><option value="hall">大厅</option><option value="room">包厢</option></select></label>'
    + '<label class="field grow"><span class="field__label">搜索</span><input class="input input--sm" id="merchant-filter-keyword" type="search" placeholder="游客、包厢、模板名称或预约号"></label>'
    + '<button type="button" class="btn btn--ghost btn--sm" id="merchant-filter-reset">' + icon('refresh', 15) + '重置筛选</button>'
    + '</div><div id="merchant-res-list"></div></section>'
    + '<section class="section"><div class="section__head"><div><h2 class="section__title">工作人员摆放单</h2><p class="section__lead">商家确认预约后自动生成。这里可以打开打印视图、导出 JSON，并登记已打印。</p></div></div>'
    + '<div class="table-wrap card"><table class="data-table"><thead><tr><th>摆放单</th><th>预约信息</th><th>桌椅与备注</th><th>状态</th><th>操作</th></tr></thead><tbody id="merchant-orders-body"></tbody></table></div></section>'
    + '</div>';

  const statsHost = document.getElementById('merchant-stats');
  const todoHost = document.getElementById('merchant-todo');
  const resHost = document.getElementById('merchant-res-list');
  const resCount = document.getElementById('merchant-res-count');
  const orderBody = document.getElementById('merchant-orders-body');
  const statusSel = document.getElementById('merchant-filter-status');
  const areaSel = document.getElementById('merchant-filter-area');
  const keywordInput = document.getElementById('merchant-filter-keyword');

  function filtered() {
    const k = filters.keyword.trim().toLowerCase();
    return data.reservations.filter((r) => {
      if (filters.status && r.status !== filters.status) return false;
      if (filters.area && r.area_type !== filters.area) return false;
      if (k) {
        const hay = [r.id, r.username, r.room_name, r.template_name, r.note, r.merchant_note, r.status].filter(Boolean).join(' ').toLowerCase();
        if (!hay.includes(k)) return false;
      }
      return true;
    });
  }

  function paintStats() {
    const rows = data.reservations;
    const pending = rows.filter((r) => r.status === 'pending_merchant').length;
    const needs = rows.filter((r) => r.status === 'needs_adjust').length;
    const confirmed = rows.filter((r) => r.status === 'confirmed').length;
    const ready = data.orders.filter((o) => o.status === 'ready').length;
    statsHost.innerHTML = statCard({ label: '待商家确认', value: pending, hint: '确认后自动生成工作人员摆放单', iconName: 'clock' })
      + statCard({ label: '需游客调整', value: needs, hint: '游客修改并重新提交后回到待确认', iconName: 'edit' })
      + statCard({ label: '已确认预约', value: confirmed, hint: '等游客到店后可登记完成', iconName: 'check' })
      + statCard({ label: '待打印摆放单', value: ready, hint: 'ready 状态的摆放单可供打印', iconName: 'printer' });
    if (pending || needs) {
      todoHost.innerHTML = noticeBox('wait', '待处理提醒', '当前有 ' + pending + ' 条待确认预约、' + needs + ' 条需游客调整。请优先查看待确认预约的布局快照与备注。');
    } else {
      todoHost.innerHTML = noticeBox('success', '目前没有积压的预约', '新的游客预约提交后会出现在下方列表中；你也可以继续维护大厅布局与包厢模板。');
    }
  }

  function paintReservations() {
    const rows = filtered();
    resCount.textContent = '显示 ' + rows.length + ' / 共 ' + data.reservations.length + ' 条预约';
    if (!data.reservations.length) {
      resHost.innerHTML = '<div class="card card--pad">' + emptyState({ iconName: 'calendar', title: '还没有游客预约', text: '可以先检查大厅基准布局与已上架的包厢模板，等游客提交后在此处理。' }) + '</div>';
      return;
    }
    if (!rows.length) {
      resHost.innerHTML = '<div class="card card--pad">' + emptyState({ iconName: 'filter', title: '没有符合条件的预约', text: '换一个状态或关键词，或重置筛选查看全部。', action: '<button type="button" class="btn btn--soft btn--sm" data-reset-inside>重置筛选</button>' }) + '</div>';
      resHost.querySelector('[data-reset-inside]')?.addEventListener('click', resetFilters);
      return;
    }
    resHost.innerHTML = '<div class="reservations-list">' + rows.map(resCard).join('') + '</div>';
  }

  function paintOrders() {
    orderBody.innerHTML = orderRows(data.orders);
  }

  function paintAll() { paintStats(); paintReservations(); paintOrders(); }

  function resetFilters() {
    filters.status = ''; filters.area = ''; filters.keyword = '';
    statusSel.value = ''; areaSel.value = ''; keywordInput.value = '';
    paintReservations();
  }

  statusSel.addEventListener('change', () => { filters.status = statusSel.value; paintReservations(); });
  areaSel.addEventListener('change', () => { filters.area = areaSel.value; paintReservations(); });
  keywordInput.addEventListener('input', () => { filters.keyword = keywordInput.value; paintReservations(); });
  document.getElementById('merchant-filter-reset').addEventListener('click', resetFilters);

  async function reloadData() {
    try {
      data = await loadData();
      if (!ctx.isCurrent()) return;
      paintAll();
    } catch (err) {
      if (!ctx.isCurrent()) return;
      toast('列表刷新失败：' + (err.message || '请稍后重试'), 'error', 6000);
    }
  }

  resHost.addEventListener('click', async (event) => {
    const node = event.target.closest('[data-m-action]');
    if (!node) return;
    const target = data.reservations.find((r) => r.id === Number(node.dataset.id));
    if (!target) return;
    const action = node.dataset.mAction;
    if (action === 'view') { showLayoutSnapshot(target); return; }
    if (action === 'completed') {
      const ok = await confirmDialog({ title: '登记为已完成？', message: '预约 #' + target.id + '（' + esc(areaTitle(target)) + '）将变为“已完成”。完成仅用于记录历史，不会释放已确认的时段。', confirmLabel: '确认已完成', cancelLabel: '取消' });
      if (!ok || !ctx.isCurrent()) return;
      setButtonBusy(node, true);
      try {
        await api('/api/merchant/reservations/' + target.id + '/status', { method: 'PATCH', body: { status: 'completed', note: '' } });
        if (!ctx.isCurrent()) return;
        toast('已登记为完成。', 'success');
        await reloadData();
      } catch (err) {
        if (!ctx.isCurrent()) return;
        setButtonBusy(node, false);
        errorModal('无法登记完成', err.message || '请稍后重试。');
      }
      return;
    }
    if (action === 'confirmed' || action === 'rejected' || action === 'needs_adjust') openStatusModal(target, action);
  });

  function showLayoutSnapshot(res) {
    const layout = res.layout || res.layout_json;
    const counts = countLayout(layout);
    const analysis = analyzeLayout(layout, layout.width, layout.height);
    const issues = [];
    if (analysis.outOfBounds.length) issues.push(analysis.outOfBounds.length + ' 个元素越界');
    if (analysis.severeOverlaps.length) issues.push(analysis.severeOverlaps.length + ' 组严重重叠');
    else if (analysis.overlaps.length) issues.push(analysis.overlaps.length + ' 组轻微重叠');
    openModal({
      title: '布局快照 · ' + areaTitle(res) + ' #' + res.id,
      size: 'xl',
      body: '<div class="detail-grid"><div><div class="layout-frame">' + renderLayoutSvg(layout, { theme: themeFor(res), showGrid: true, label: areaTitle(res) + '布局快照' }) + '<div class="layout-frame__caption"><span>' + esc(counts.tables) + ' 桌 · ' + esc(counts.chairs) + ' 椅 · 场地 ' + esc(layout.width) + ' × ' + esc(layout.height) + '</span><span class="small muted">' + esc(issues.length ? issues.join('，') : '边界与重叠检查通过') + '</span></div></div></div>'
        + '<div class="stack-sm"><div class="summary-card"><div class="summary-title">预约信息</div><dl class="detail-list">'
        + '<div class="detail-list__item"><dt>游客</dt><dd>' + esc(res.username || '游客') + ' · ' + esc(res.party_size) + ' 人</dd></div>'
        + '<div class="detail-list__item"><dt>时段</dt><dd>' + esc(fmtDate(res.start_time)) + ' ' + esc(fmtTimeRange(res.start_time, res.end_time)) + '</dd></div>'
        + '<div class="detail-list__item"><dt>状态</dt><dd>' + statusBadge(res.status, 'reservation') + '</dd></div>'
        + '<div class="detail-list__item"><dt>布置方式</dt><dd>' + esc(res.area_type === 'room' ? (res.template_name ? '模板：' + res.template_name : '游客自定义布局') : '大厅摆放偏好单') + '</dd></div>'
        + '<div class="detail-list__item"><dt>游客备注</dt><dd>' + (res.note ? esc(res.note) : '—') + '</dd></div>'
        + '<div class="detail-list__item"><dt>商家备注</dt><dd>' + (res.merchant_note ? esc(res.merchant_note) : '—') + '</dd></div>'
        + '</dl></div></div></div>',
      footer: '<button type="button" class="btn btn--soft" data-snapshot-close>关闭预览</button>',
      onMount(dialog, close) { dialog.querySelector('[data-snapshot-close]')?.addEventListener('click', close); dialog.querySelector('.btn--soft')?.focus(); }
    });
  }

  function openStatusModal(res, target) {
    const isConfirm = target === 'confirmed';
    const isAdjust = target === 'needs_adjust';
    const title = isConfirm ? '确认预约并生成摆放单' : isAdjust ? '要求游客调整' : '拒绝这条预约';
    const intro = isConfirm
      ? '确认后预约 #' + res.id + ' 的时段将被占用，系统会生成“工作人员摆放单”。可附一句到店提醒（选填）。'
      : isAdjust
        ? '预约 #' + res.id + ' 会变为“需调整”。请写清要游客改什么（必填），游客修改并重新提交后会再回到待确认。'
        : '预约 #' + res.id + ' 会变为“已拒绝”。拒绝原因会显示给游客（选填）。';
    const placeholder = isConfirm ? '例如：请提前 10 分钟到店，桌游区员工会协助按图摆放。' : isAdjust ? '例如：请将圆桌向左移动一些，并与椅子保持间隔；或把时段改到 18:00 之后。' : '例如：该时段大厅已被其他团体使用，请改选其他时段。';
    const submitLabel = isConfirm ? '确认预约并生成摆放单' : isAdjust ? '发送调整要求' : '确认拒绝';
    const body = '<p class="confirm-copy">' + esc(intro) + '</p>'
      + '<div class="field mt-2"><label class="field__label" for="merchant-action-note">给游客的备注' + (isAdjust ? ' <span class="req" aria-hidden="true">*</span>' : '（选填）') + '</label>'
      + '<textarea class="input" id="merchant-action-note" rows="4" maxlength="500" placeholder="' + esc(placeholder) + '"></textarea>'
      + '<p class="help-text">最多 500 字；这条备注会出现在游客的预约详情与我的预约中。</p></div><div id="merchant-action-error" aria-live="polite"></div>';
    const footer = '<button type="button" class="btn btn--ghost" data-action-cancel>取消</button><button type="button" class="btn ' + (isConfirm ? 'btn--primary' : isAdjust ? 'btn--primary' : 'btn--danger') + '" data-action-submit>' + esc(submitLabel) + '</button>';
    openModal({
      title, size: 'md', body, footer,
      onMount(dialog, close) {
        const noteEl = dialog.querySelector('#merchant-action-note');
        const submit = dialog.querySelector('[data-action-submit]');
        const errHost = dialog.querySelector('#merchant-action-error');
        dialog.querySelector('[data-action-cancel]')?.addEventListener('click', close);
        noteEl.focus();
        submit.addEventListener('click', async () => {
          const note = noteEl.value.trim();
          if (isAdjust && !note) {
            errHost.innerHTML = inlineError('请填写需要游客调整的具体内容，方便游客修改后重新提交。');
            noteEl.focus();
            return;
          }
          setButtonBusy(submit, true);
          try {
            await api('/api/merchant/reservations/' + res.id + '/status', { method: 'PATCH', body: { status: target, note } });
            if (!ctx.isCurrent()) return;
            close();
            toast(isConfirm ? '已确认预约，工作人员摆放单已生成。' : isAdjust ? '已发送调整要求，等待游客修改。' : '已拒绝该预约。', 'success');
            await reloadData();
          } catch (err) {
            if (!ctx.isCurrent()) return;
            setButtonBusy(submit, false);
            errHost.innerHTML = inlineError(err.message || '操作没有完成，请稍后重试。');
            if (err.code === 'hall_stock_conflict' || err.code === 'room_time_conflict' || err.code === 'hall_table_stock_exceeded' || err.code === 'hall_chair_stock_exceeded') toast(err.message, 'error', 6000);
          }
        });
      }
    });
  }

  document.getElementById('merchant-orders-body').addEventListener('click', async (event) => {
    const exp = event.target.closest('[data-order-export]');
    if (exp) {
      setButtonBusy(exp, true);
      try {
        const name = await downloadWithAuth('/api/merchant/layout-orders/' + exp.dataset.orderExport + '/export', 'layout-order-' + exp.dataset.orderExport + '.json');
        if (!ctx.isCurrent()) return;
        toast('已导出摆放单 JSON：' + name, 'success');
      } catch (err) {
        if (!ctx.isCurrent()) return;
        errorModal('导出失败', err.message || '请稍后重试。');
      } finally { setButtonBusy(exp, false); }
      return;
    }
    const printed = event.target.closest('[data-order-printed]');
    if (printed) {
      const ok = await confirmDialog({ title: '登记摆放单已打印？', message: '登记后摆放单状态会变为“已打印”，并记录当前时间。你仍然可以再次打开打印视图。', confirmLabel: '登记已打印', cancelLabel: '取消' });
      if (!ok || !ctx.isCurrent()) return;
      setButtonBusy(printed, true);
      try {
        await api('/api/merchant/layout-orders/' + printed.dataset.orderPrinted + '/printed', { method: 'POST' });
        if (!ctx.isCurrent()) return;
        toast('已登记为已打印。', 'success');
        await reloadData();
      } catch (err) {
        if (!ctx.isCurrent()) return;
        setButtonBusy(printed, false);
        errorModal('登记打印失败', err.message || '请稍后重试。');
      }
    }
  });

  paintAll();
}

async function loadData() {
  const [reservations, orders] = await Promise.all([
    api('/api/merchant/reservations'),
    api('/api/merchant/layout-orders')
  ]);
  return { reservations, orders };
}
