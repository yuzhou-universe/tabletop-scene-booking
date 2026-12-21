import { api } from '../api.js';
import { icon } from '../icons.js';
import {
  esc, loadingBlock, pageHeading, statCard, statusBadge, fmtDate, fmtDateFull, fmtTimeRange,
  fmtDateTime, emptyState, openModal, confirmDialog, toast, setButtonBusy, inlineError, noticeBox,
  auditActionLabel, formatAuditDetail, ROLE_LABEL, AREA_LABEL, RESERVATION_STATUS_META, TEMPLATE_STATUS_META
} from '../ui.js';
import { renderLayoutSvg } from '../layout.js';

const TPL_TABS = [
  ['pending_review', '待审核'], ['all', '全部模板'], ['published', '已上架'], ['rejected', '已驳回'], ['draft', '草稿']
];

function showLoadingError(ctx, title, message, retry) {
  ctx.app.innerHTML = '<div class="page">' + emptyState({
    iconName: 'alert', title, text: message || '请确认后端服务已启动后重试。',
    action: '<button type="button" class="btn btn--primary" data-retry-page>' + icon('refresh', 17) + '重新加载</button>'
  }) + '</div>';
  ctx.app.querySelector('[data-retry-page]')?.addEventListener('click', retry);
}

function barRows(entries) {
  const max = Math.max(1, ...entries.map(([, count]) => count));
  return '<div class="bar-list">' + entries.map(([label, count]) =>
    '<div class="bar-row"><span class="bar-row__label" title="' + esc(label) + '">' + esc(label) + '</span>'
    + '<div class="bar-track"><div class="bar-fill" style="width:' + Math.round((count / max) * 100) + '%"></div></div>'
    + '<span class="bar-row__num">' + esc(count) + '</span></div>'
  ).join('') + '</div>';
}

/* ------------------------------------------------------------------ */
/* 管理总览                                                             */
/* ------------------------------------------------------------------ */

export async function renderAdminPage(ctx) {
  ctx.setTitle('管理总览');
  ctx.app.innerHTML = '<div class="page page--wide">' + loadingBlock('正在汇总后台数据…') + '</div>';
  let stats, pendingTemplates, logs;
  try {
    [stats, pendingTemplates, logs] = await Promise.all([
      api('/api/admin/stats'),
      api('/api/admin/templates?status=pending_review'),
      api('/api/admin/audit-logs?limit=8')
    ]);
  } catch (err) {
    if (!ctx.isCurrent()) return;
    showLoadingError(ctx, '管理总览没有加载出来', err.message, () => renderAdminPage(ctx));
    return;
  }
  if (!ctx.isCurrent()) return;

  const rs = stats.reservations || {};
  const byStatus = rs.by_status || {};
  const ts = stats.templates || {};
  const tsBy = ts.by_status || {};
  const users = stats.users || {};
  const byRole = users.by_role || {};
  const pendingTpl = pendingTemplates.length;
  const pendingRes = (byStatus.pending_merchant || 0) + (byStatus.needs_adjust || 0);

  const statusBars = Object.keys(RESERVATION_STATUS_META).map((key) => [RESERVATION_STATUS_META[key].label, byStatus[key] || 0]);
  const tplBars = Object.keys(TEMPLATE_STATUS_META).map((key) => [TEMPLATE_STATUS_META[key].label, tsBy[key] || 0]);
  const popularity = Array.isArray(stats.room_popularity) ? stats.room_popularity.map((p) => [p.name || ('包厢 #' + p.room_id), p.count || 0]) : [];

  const todo = pendingTpl || pendingRes
    ? '<div class="todo-banner">' + icon('alert', 19)
      + '<span><strong>待处理事项：</strong>' + (pendingTpl ? '有 ' + pendingTpl + ' 份模板等待审核。' : '') + (pendingRes ? ' 有 ' + pendingRes + ' 笔预约处于待确认或需调整状态。' : '') + '</span>'
      + (pendingTpl ? '<a class="btn btn--primary btn--sm" href="#/admin/templates">去审核模板</a>' : '')
      + (pendingRes ? '<a class="btn btn--soft btn--sm" href="#/admin/reservations">查看预约</a>' : '') + '</div>'
    : '<div class="todo-banner" style="background:var(--brand-soft);border-color:#c9dfd0;color:var(--brand-deep);">' + icon('check', 19) + '<span><strong>目前没有需要处理的审核或异常事项。</strong></span></div>';

  const recent = logs.length
    ? '<div class="activity-list">' + logs.map((a) =>
        '<div class="activity-item"><span class="activity-item__dot"></span><div class="activity-item__main"><strong>' + esc(a.username || '系统') + '</strong> · ' + esc(auditActionLabel(a.action))
        + '<div class="cell-sub">' + esc(formatAuditDetail(a.detail)).slice(0, 130) + '</div></div>'
        + '<span class="activity-item__time">' + esc(fmtDateTime(a.created_at)) + '</span></div>'
      ).join('') + '</div>'
    : emptyState({ iconName: 'activity', title: '还没有审计日志', text: '商家和游客的关键操作会记录在这里。' });

  ctx.app.innerHTML = '<div class="page page--wide">'
    + pageHeading({ eyebrow: 'ADMIN CONSOLE', title: '管理总览', lead: '审核商家包厢模板、查看全部预约与用户、跟进异常和审计记录。管理员不替代商家的日常审核流程。', actions: '<a class="btn btn--soft" href="#/admin/audit">' + icon('activity', 17) + '全局审计日志</a>' })
    + '<div class="dashboard-banner"><div><h2>你好，' + esc(ctx.user.username) + '</h2><p>这里是「回合桌游」后台。先看需要你处理的事项，再查看数据分布。</p></div>'
    + '<div class="dashboard-banner__date"><span>今天</span><strong>' + esc(fmtDateFull(new Date())) + '</strong></div></div>'
    + todo
    + '<div class="stat-grid">'
    + statCard({ label: '全部用户', value: users.total ?? 0, hint: '游客 ' + (byRole.tourist || 0) + ' · 商家 ' + (byRole.merchant || 0) + ' · 管理员 ' + (byRole.admin || 0), iconName: 'users' })
    + statCard({ label: '全部预约', value: rs.total ?? 0, hint: '大厅 ' + ((rs.by_area || {}).hall || 0) + ' · 包厢 ' + ((rs.by_area || {}).room || 0), iconName: 'calendar' })
    + statCard({ label: '待审核模板', value: pendingTpl, hint: '待审核 ' + (tsBy.pending_review || 0) + ' · 已上架 ' + (tsBy.published || 0), iconName: 'shield' })
    + statCard({ label: '未来已确认预约', value: rs.upcoming_confirmed ?? 0, hint: '共 ' + (stats.rooms || {}).active + ' / ' + (stats.rooms || {}).total + ' 个包厢营业中', iconName: 'check' })
    + '</div>'
    + '<div class="chart-grid chart-grid--3">'
    + '<div class="card chart-card"><h3>预约状态分布</h3><p class="chart-card__sub">共 ' + esc(rs.total ?? 0) + ' 笔 · 查看各环节积压</p>' + barRows(statusBars) + '</div>'
    + '<div class="card chart-card"><h3>模板审核状态</h3><p class="chart-card__sub">共 ' + esc(ts.total ?? 0) + ' 份模板 · 审核通过后游客可见</p>' + barRows(tplBars) + '</div>'
    + '<div class="card chart-card"><h3>包厢使用热度</h3><p class="chart-card__sub">按已确认 + 已完成预约数统计</p>' + (popularity.length ? barRows(popularity) : emptyState({ iconName: 'door', title: '还没有包厢数据', text: '商家创建包厢后会显示在这里。' })) + '</div>'
    + '</div>'
    + '<div class="grid grid--2 mt-3"><div class="card card--pad"><div class="row row--between"><div class="section-title-sm">最近操作</div><a class="link-btn small" href="#/admin/audit">查看全部日志 ' + icon('arrowRight', 14) + '</a></div>' + recent + '</div>'
    + '<div class="card card--pad"><div class="section-title-sm">后台快捷入口</div><div class="btn-row mt-2">'
    + '<a class="btn btn--primary btn--sm" href="#/admin/templates">' + icon('shield', 16) + '模板审核</a>'
    + '<a class="btn btn--soft btn--sm" href="#/admin/reservations">' + icon('calendar', 16) + '全部预约</a>'
    + '<a class="btn btn--soft btn--sm" href="#/admin/users">' + icon('users', 16) + '用户列表</a>'
    + '<a class="btn btn--soft btn--sm" href="#/admin/audit">' + icon('activity', 16) + '审计日志</a></div>'
    + '<div class="kv-grid mt-3">'
    + '<div class="kv">游客<strong>' + esc(byRole.tourist || 0) + '</strong></div>'
    + '<div class="kv">商家<strong>' + esc(byRole.merchant || 0) + '</strong></div>'
    + '<div class="kv">管理员<strong>' + esc(byRole.admin || 0) + '</strong></div></div>'
    + '<p class="help-text mt-2">数据生成于 ' + esc(fmtDateTime(stats.generated_at)) + '。统计随操作实时更新。</p>'
    + '</div></div></div>';
}

/* ------------------------------------------------------------------ */
/* 模板审核                                                             */
/* ------------------------------------------------------------------ */

export async function renderAdminTemplatesPage(ctx) {
  ctx.setTitle('模板审核');
  ctx.app.innerHTML = '<div class="page">' + loadingBlock('正在打开模板审核队列…') + '</div>';
  let templates;
  try { templates = await api('/api/admin/templates'); }
  catch (err) { if (!ctx.isCurrent()) return; showLoadingError(ctx, '模板审核队列没有加载出来', err.message, () => renderAdminTemplatesPage(ctx)); return; }
  if (!ctx.isCurrent()) return;

  const qStatus = ctx.query.get('status');
  let filter = qStatus && (qStatus === 'all' || TPL_TABS.some(([value]) => value === qStatus)) ? qStatus : 'pending_review';

  ctx.app.innerHTML = '<div class="page page--wide">'
    + pageHeading({ eyebrow: 'TEMPLATE REVIEW', title: '模板审核', lead: '商家提交的包厢模板只有审核通过才会面向游客上架。通过前请预览布局和容量；驳回时请写下商家能执行的修改建议。', actions: '<a class="btn btn--ghost" href="#/admin">' + icon('arrowLeft', 17) + '返回总览</a>' })
    + '<div class="stat-grid" id="admin-tpl-stats"></div>'
    + '<div class="tab-list" id="admin-tpl-tabs" role="tablist" aria-label="按模板审核状态筛选"></div>'
    + '<p class="help-text mt-1" id="admin-tpl-count"></p>'
    + '<div class="template-grid mt-2" id="admin-tpl-grid"></div>'
    + '</div>';

  const statsEl = document.getElementById('admin-tpl-stats');
  const tabsEl = document.getElementById('admin-tpl-tabs');
  const gridEl = document.getElementById('admin-tpl-grid');
  const countEl = document.getElementById('admin-tpl-count');

  function paintStats() {
    const count = (s) => templates.filter((t) => t.status === s).length;
    statsEl.innerHTML = statCard({ label: '全部模板', value: templates.length, hint: '含所有审核状态', iconName: 'layout' })
      + statCard({ label: '等待审核', value: count('pending_review'), hint: '需要管理员处理的队列', iconName: 'clock' })
      + statCard({ label: '已上架', value: count('published'), hint: '游客现在可以查看并选择', iconName: 'check' })
      + statCard({ label: '已驳回', value: count('rejected'), hint: '商家可修改后重新提交', iconName: 'alert' });
  }

  function paintTabs() {
    tabsEl.innerHTML = TPL_TABS.map(([value, label]) => {
      const n = value === 'all' ? templates.length : templates.filter((t) => t.status === value).length;
      return '<button type="button" role="tab" class="' + (filter === value ? 'is-active' : '') + '" data-admin-tpl-tab="' + value + '">' + esc(label) + '<span class="tab-list__count">' + n + '</span></button>';
    }).join('');
    tabsEl.querySelectorAll('[data-admin-tpl-tab]').forEach((btn) => btn.addEventListener('click', () => {
      filter = btn.dataset.adminTplTab; paintTabs(); paintGrid();
    }));
  }

  function card(t) {
    const pending = t.status === 'pending_review';
    const note = t.review_note
      ? '<div class="review-note-box' + (t.status === 'published' ? ' review-note-box--ok' : '') + '"><strong>' + (t.status === 'published' ? '通过说明' : '审核意见') + '</strong>' + esc(t.review_note) + '</div>'
      : '';
    return '<article class="card template-card" data-admin-template="' + t.id + '">'
      + '<div class="template-card__visual">' + renderLayoutSvg(t.layout, { theme: t.room_theme || 'forest', showGrid: false, label: t.name + '模板预览' }) + '<div class="template-card__badge">' + statusBadge(t.status, 'template') + '</div></div>'
      + '<div class="template-card__body"><div class="row row--between"><span class="chip">' + icon('door', 13) + ' ' + esc(t.room_name || ('包厢 #' + t.room_id)) + '</span><span class="small muted">#' + t.id + '</span></div>'
      + '<h3 class="template-card__name">' + esc(t.name) + '</h3>'
      + '<p class="template-card__desc">' + esc(t.description || '商家没有填写模板说明。') + '</p>'
      + '<div class="template-card__facts"><span class="chip">' + icon('users', 13) + '适合 ' + esc(t.capacity) + ' 人</span><span class="chip">' + esc(t.table_count) + ' 桌 · ' + esc(t.chair_count) + ' 椅</span></div>'
      + note
      + '<p class="help-text">提交商家：' + esc(t.created_by_name || '—') + ' · 更新于 ' + esc(fmtDateTime(t.updated_at)) + (t.reviewed_by_name ? ' · 审核人：' + esc(t.reviewed_by_name) : '') + '</p>'
      + '<div class="template-card__actions"><button type="button" class="btn ' + (pending ? 'btn--primary' : 'btn--soft') + ' btn--sm" data-admin-tpl-review="' + t.id + '">' + icon(pending ? 'shield' : 'eye', 15) + (pending ? '查看详情并审核' : '查看详情') + '</button></div>'
      + '</div></article>';
  }

  function paintGrid() {
    const rows = templates.filter((t) => filter === 'all' || t.status === filter);
    countEl.textContent = '显示 ' + rows.length + ' / 共 ' + templates.length + ' 份模板';
    if (!rows.length) {
      if (filter === 'pending_review') {
        gridEl.innerHTML = '<div class="card card--pad" style="grid-column:1/-1;">' + emptyState({ iconName: 'shield', title: '当前没有待审核的模板', text: '商家提交新的模板后会出现在这里。也可以查看其它审核状态。', action: '<button type="button" class="btn btn--soft" data-admin-tpl-show-all>查看全部模板</button>' }) + '</div>';
        gridEl.querySelector('[data-admin-tpl-show-all]')?.addEventListener('click', () => { filter = 'all'; paintTabs(); paintGrid(); });
      } else {
        gridEl.innerHTML = '<div class="card card--pad" style="grid-column:1/-1;">' + emptyState({ iconName: 'filter', title: '这个状态下没有模板', text: '切换其他审核状态查看已有记录。' }) + '</div>';
      }
      return;
    }
    gridEl.innerHTML = rows.map(card).join('');
  }

  async function reload() {
    try { templates = await api('/api/admin/templates'); }
    catch (err) { if (ctx.isCurrent()) toast('刷新审核队列失败：' + (err.message || '请稍后重试'), 'error', 5000); return; }
    if (!ctx.isCurrent()) return;
    paintStats(); paintTabs(); paintGrid();
  }

  function openReview(t) {
    const pending = t.status === 'pending_review';
    const body = '<div class="template-preview-large">' + renderLayoutSvg(t.layout, { theme: t.room_theme || 'forest', showGrid: true, label: t.name + '模板大图预览' }) + '</div>'
      + '<div class="kv-grid mt-2">'
      + '<div class="kv">所属包厢<strong>' + esc(t.room_name || ('#' + t.room_id)) + '</strong></div>'
      + '<div class="kv">容纳人数<strong>' + esc(t.capacity) + ' 人</strong></div>'
      + '<div class="kv">桌椅数量<strong>' + esc(t.table_count) + ' 桌 / ' + esc(t.chair_count) + ' 椅</strong></div>'
      + '<div class="kv">提交商家<strong>' + esc(t.created_by_name || '—') + '</strong></div>'
      + '<div class="kv">当前状态<strong>' + esc(TEMPLATE_STATUS_META[t.status]?.label || t.status) + '</strong></div>'
      + '<div class="kv">更新时间<strong>' + esc(fmtDateTime(t.updated_at)) + '</strong></div>'
      + '</div>'
      + '<p class="mt-2">' + esc(t.description || '商家没有填写模板说明。') + '</p>'
      + (t.review_note ? '<div class="review-note-box mt-2">' + esc(t.review_note) + '</div>' : '')
      + (pending ? '<label class="field mt-2"><span class="field__label">审核意见</span><textarea class="input" id="admin-review-note" rows="3" maxlength="500" placeholder="通过时可以选填，例如：布局清晰，同意上架；驳回时必须填写具体修改建议。"></textarea></label><div id="admin-review-error" class="mt-1"></div>' : '');

    const footer = pending
      ? '<button type="button" class="btn btn--ghost" data-review-close>取消</button><button type="button" class="btn btn--danger" data-review-submit="rejected">' + icon('x', 16) + '驳回模板</button><button type="button" class="btn btn--primary" data-review-submit="published">' + icon('check', 16) + '通过并上架</button>'
      : '<button type="button" class="btn btn--soft" data-review-close>关闭</button>';

    openModal({
      title: (pending ? '审核模板 · ' : '模板详情 · ') + t.name, size: 'lg', body, footer,
      onMount(dialog, close) {
        let busy = false;
        dialog.querySelectorAll('[data-review-close]').forEach((b) => b.addEventListener('click', close));
        const noteEl = dialog.querySelector('#admin-review-note');
        const errEl = dialog.querySelector('#admin-review-error');
        dialog.querySelectorAll('[data-review-submit]').forEach((btn) => btn.addEventListener('click', async () => {
          if (busy) return;
          const status = btn.dataset.reviewSubmit;
          const note = noteEl ? noteEl.value.trim() : '';
          if (status === 'rejected' && !note) {
            errEl.innerHTML = inlineError('驳回模板时请填写具体的审核意见，商家会据此修改。');
            noteEl.focus();
            return;
          }
          busy = true;
          setButtonBusy(btn, true);
          if (errEl) errEl.innerHTML = '';
          try {
            await api('/api/admin/templates/' + t.id + '/review', { method: 'POST', body: { status, note } });
            if (!ctx.isCurrent()) return;
            close();
            toast(status === 'published' ? '模板已通过审核并上架。' : '模板已驳回，商家可以查看审核意见。', 'success');
            await reload();
          } catch (err) {
            if (!ctx.isCurrent()) return;
            if (errEl) errEl.innerHTML = inlineError(err.message || '审核没有成功，请稍后重试。');
            toast(err.message || '审核没有成功。', 'error', 6000);
          } finally {
            busy = false;
            if (ctx.isCurrent()) setButtonBusy(btn, false);
          }
        }));
      }
    });
  }

  gridEl.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-admin-tpl-review]');
    if (!btn) return;
    const t = templates.find((x) => x.id === Number(btn.dataset.adminTplReview));
    if (t) openReview(t);
  });

  paintStats(); paintTabs(); paintGrid();
}

/* ------------------------------------------------------------------ */
/* 全部预约与异常处理                                                   */
/* ------------------------------------------------------------------ */

const ADMIN_RES_TABS = [['all', '全部']].concat(Object.keys(RESERVATION_STATUS_META).map((key) => [key, RESERVATION_STATUS_META[key].label]));

function adminActionsFor(status) {
  const list = [];
  if (status === 'confirmed') list.push({ status: 'completed', label: '标记完成' });
  if (status === 'pending_merchant' || status === 'needs_adjust') list.push({ status: 'rejected', label: '异常驳回' });
  if (['draft', 'pending_merchant', 'confirmed', 'needs_adjust'].includes(status)) list.push({ status: 'cancelled', label: '取消预约' });
  return list;
}

export async function renderAdminReservationsPage(ctx) {
  ctx.setTitle('全部预约');
  ctx.app.innerHTML = '<div class="page">' + loadingBlock('正在读取全部预约…') + '</div>';
  let reservations;
  try { reservations = await api('/api/admin/reservations'); }
  catch (err) { if (!ctx.isCurrent()) return; showLoadingError(ctx, '全部预约没有加载出来', err.message, () => renderAdminReservationsPage(ctx)); return; }
  if (!ctx.isCurrent()) return;

  const filters = { status: 'all', area: 'all', keyword: '' };

  ctx.app.innerHTML = '<div class="page page--wide">'
    + pageHeading({ eyebrow: 'ALL RESERVATIONS', title: '全部预约', lead: '查看所有游客的预约与布局快照。管理员可以处理异常：取消预约（已生成的摆放单同时作废）、驳回待确认预约，或把已确认预约标记为完成。', actions: '<a class="btn btn--ghost" href="#/admin">' + icon('arrowLeft', 17) + '返回总览</a>' })
    + '<div class="stat-grid" id="admin-res-stats"></div>'
    + '<div class="tab-list" id="admin-res-tabs" role="tablist" aria-label="按预约状态筛选"></div>'
    + '<div class="filter-bar mt-1"><label class="field"><span class="field__label">区域</span><select class="input input--sm" id="admin-res-area"><option value="all">全部区域</option><option value="hall">大厅</option><option value="room">包厢</option></select></label>'
    + '<label class="field grow"><span class="field__label">搜索预约</span><input class="input input--sm" id="admin-res-keyword" type="search" placeholder="按游客、包厢、模板、备注或编号搜索"></label>'
    + '<button type="button" class="btn btn--ghost btn--sm" id="admin-res-reset">' + icon('refresh', 15) + '重置筛选</button></div>'
    + '<p class="help-text" id="admin-res-count"></p>'
    + '<div class="table-wrap mt-1" id="admin-res-table-wrap"><table class="data-table"><thead><tr><th>预约</th><th>游客</th><th>区域 / 包厢</th><th>日期与时段</th><th>人数 / 桌椅</th><th>状态</th><th class="col-actions">操作</th></tr></thead><tbody id="admin-res-body"></tbody></table></div>'
    + '<div id="admin-res-empty"></div></div>';

  const statsEl = document.getElementById('admin-res-stats');
  const tabsEl = document.getElementById('admin-res-tabs');
  const areaEl = document.getElementById('admin-res-area');
  const keywordEl = document.getElementById('admin-res-keyword');
  const countEl = document.getElementById('admin-res-count');
  const bodyEl = document.getElementById('admin-res-body');
  const wrapEl = document.getElementById('admin-res-table-wrap');
  const emptyEl = document.getElementById('admin-res-empty');

  function paintStats() {
    const c = (s) => reservations.filter((r) => r.status === s).length;
    statsEl.innerHTML = statCard({ label: '全部预约', value: reservations.length, hint: '大厅 ' + reservations.filter((r) => r.area_type === 'hall').length + ' · 包厢 ' + reservations.filter((r) => r.area_type === 'room').length, iconName: 'calendar' })
      + statCard({ label: '待商家确认', value: c('pending_merchant'), hint: '尚未处理的游客请求', iconName: 'clock' })
      + statCard({ label: '需调整', value: c('needs_adjust'), hint: '等待游客修改后重新提交', iconName: 'edit' })
      + statCard({ label: '已确认', value: c('confirmed'), hint: '已完成 ' + c('completed') + ' 笔', iconName: 'check' });
  }

  function paintTabs() {
    tabsEl.innerHTML = ADMIN_RES_TABS.map(([value, label]) => {
      const n = value === 'all' ? reservations.length : reservations.filter((r) => r.status === value).length;
      return '<button type="button" role="tab" class="' + (filters.status === value ? 'is-active' : '') + '" data-admin-res-tab="' + value + '">' + esc(label) + '<span class="tab-list__count">' + n + '</span></button>';
    }).join('');
    tabsEl.querySelectorAll('[data-admin-res-tab]').forEach((b) => b.addEventListener('click', () => { filters.status = b.dataset.adminResTab; paintTabs(); paintBody(); }));
  }

  function filterRows() {
    const q = filters.keyword.trim().toLowerCase();
    return reservations.filter((r) => {
      if (filters.status !== 'all' && r.status !== filters.status) return false;
      if (filters.area !== 'all' && r.area_type !== filters.area) return false;
      if (q) {
        const hay = [r.id, r.username, r.room_name, r.template_name, r.note, r.merchant_note, AREA_LABEL[r.area_type], r.status].filter((v) => v !== null && v !== undefined).join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function rowHtml(r) {
    const actions = adminActionsFor(r.status);
    const place = r.area_type === 'hall' ? '大厅' : '包厢 · ' + (r.room_name || '—');
    return '<tr>'
      + '<td><div class="cell-title">#' + r.id + ' · ' + esc(AREA_LABEL[r.area_type] || r.area_type) + '</div><span class="cell-sub">' + esc(r.area_type === 'hall' ? '大厅基准布局 · 摆放偏好' : r.template_name ? '模板：' + r.template_name : '自行定制布局') + ' · 提交于 ' + esc(fmtDateTime(r.created_at)) + '</span></td>'
      + '<td><span class="cell-title">' + esc(r.username || '—') + '</span><span class="cell-sub">游客 #' + esc(r.user_id) + '</span></td>'
      + '<td>' + esc(place) + '</td>'
      + '<td>' + esc(fmtDate(r.start_time)) + '<span class="cell-sub">' + esc(fmtTimeRange(r.start_time, r.end_time)) + '</span></td>'
      + '<td>' + esc(r.party_size) + ' 人<span class="cell-sub">' + esc(r.table_count) + ' 桌 · ' + esc(r.chair_count) + ' 椅</span></td>'
      + '<td>' + statusBadge(r.status, 'reservation') + (r.area_type === 'hall' && r.layout_status ? '<div class="mt-1">' + statusBadge(r.layout_status, 'layout') + '</div>' : '') + '</td>'
      + '<td class="col-actions"><div class="btn-row" style="justify-content:flex-end;">'
      + '<button type="button" class="btn btn--ghost btn--sm" data-admin-res-view="' + r.id + '">' + icon('eye', 15) + '查看</button>'
      + (r.layout_order_id ? '<a class="btn btn--ghost btn--sm" href="#/print/order/' + r.id + '">' + icon('printer', 15) + '摆放单</a>' : '')
      + actions.map((a) => '<button type="button" class="btn btn--sm ' + (a.status === 'completed' ? 'btn--soft' : 'btn--danger-ghost') + '" data-admin-res-action="' + a.status + '" data-admin-res-id="' + r.id + '">' + esc(a.label) + '</button>').join('')
      + '</div></td></tr>';
  }

  function paintBody() {
    const rows = filterRows();
    countEl.textContent = '显示 ' + rows.length + ' / 共 ' + reservations.length + ' 笔预约';
    wrapEl.hidden = !rows.length;
    bodyEl.innerHTML = rows.map(rowHtml).join('');
    if (rows.length) { emptyEl.innerHTML = ''; return; }
    if (!reservations.length) emptyEl.innerHTML = emptyState({ iconName: 'calendar', title: '还没有任何预约', text: '游客提交大厅或包厢预约后会出现在这里。' });
    else emptyEl.innerHTML = emptyState({ iconName: 'filter', title: '没有符合条件的预约', text: '换一个状态、区域或关键词再试试。', action: '<button type="button" class="btn btn--soft btn--sm" data-admin-res-clear>重置筛选</button>' });
    emptyEl.querySelector('[data-admin-res-clear]')?.addEventListener('click', resetFilters);
  }

  function resetFilters() {
    filters.status = 'all'; filters.area = 'all'; filters.keyword = '';
    areaEl.value = 'all'; keywordEl.value = '';
    paintTabs(); paintBody();
  }
  areaEl.addEventListener('change', () => { filters.area = areaEl.value; paintBody(); });
  keywordEl.addEventListener('input', () => { filters.keyword = keywordEl.value; paintBody(); });
  document.getElementById('admin-res-reset').addEventListener('click', resetFilters);

  async function reload() {
    try { reservations = await api('/api/admin/reservations'); }
    catch (err) { if (ctx.isCurrent()) toast('刷新预约列表失败：' + (err.message || '请稍后重试'), 'error', 5000); return; }
    if (!ctx.isCurrent()) return;
    paintStats(); paintTabs(); paintBody();
  }

  function openSnapshot(r) {
    const theme = r.area_type === 'hall' ? 'hall' : (r.room_theme || 'forest');
    const body = '<div class="template-preview-large">' + renderLayoutSvg(r.layout, { theme, showGrid: true, label: '预约 #' + r.id + ' 布局快照' }) + '</div>'
      + '<div class="kv-grid mt-2">'
      + '<div class="kv">预约编号<strong>#' + r.id + '</strong></div>'
      + '<div class="kv">游客<strong>' + esc(r.username || '—') + '</strong></div>'
      + '<div class="kv">区域<strong>' + esc(AREA_LABEL[r.area_type] || r.area_type) + (r.room_name ? ' · ' + esc(r.room_name) : '') + '</strong></div>'
      + '<div class="kv">日期与时间<strong>' + esc(fmtDate(r.start_time)) + ' ' + esc(fmtTimeRange(r.start_time, r.end_time)) + '</strong></div>'
      + '<div class="kv">人数<strong>' + esc(r.party_size) + ' 人</strong></div>'
      + '<div class="kv">桌椅数量<strong>' + esc(r.table_count) + ' 桌 / ' + esc(r.chair_count) + ' 椅</strong></div>'
      + '</div>'
      + '<p class="mt-2">' + statusBadge(r.status, 'reservation') + (r.area_type === 'hall' ? ' <span class="chip">大厅摆放偏好</span>' : r.template_name ? ' <span class="chip">模板：' + esc(r.template_name) + '</span>' : ' <span class="chip">自行定制布局</span>') + '</p>'
      + (r.note ? '<p class="mt-2"><strong>游客备注：</strong>' + esc(r.note) + '</p>' : '')
      + (r.merchant_note ? '<p class="mt-2"><strong>商家 / 管理员说明：</strong>' + esc(r.merchant_note) + '</p>' : '');
    const footer = '<button type="button" class="btn btn--soft" data-admin-res-close>关闭</button>' + (r.layout_order_id ? '<a class="btn btn--primary" href="#/print/order/' + r.id + '">' + icon('printer', 16) + '查看摆放单</a>' : '');
    openModal({ title: '预约 #' + r.id + ' · 布局快照', size: 'lg', body, footer, onMount(dialog, close) { dialog.querySelector('[data-admin-res-close]')?.addEventListener('click', close); } });
  }

  function openAction(r, toStatus) {
    const copies = {
      cancelled: { title: '管理员取消预约', button: '确认取消', warning: '取消后会释放该时段。如果已经生成工作人员摆放单，摆放单会同时作废，无法恢复。' },
      rejected: { title: '管理员驳回预约', button: '确认驳回', warning: '驳回后该预约进入终态，游客不能继续修改或重新提交，请先确认已经与游客沟通。' },
      completed: { title: '标记预约为已完成', button: '确认已完成', warning: '只有已确认的预约可以标记为完成。完成后将不能再修改状态。' }
    };
    const c = copies[toStatus];
    const body = '<p class="confirm-copy">预约 <strong>#' + r.id + '</strong>（' + esc(r.username || '游客') + ' · ' + esc(AREA_LABEL[r.area_type] || r.area_type) + (r.room_name ? ' · ' + esc(r.room_name) : '') + '）<br>当前状态：' + statusBadge(r.status, 'reservation') + ' → 处理为：' + statusBadge(toStatus, 'reservation') + '</p>'
      + '<div class="notice-box notice-box--' + (toStatus === 'completed' ? 'info' : 'danger') + ' mt-2">' + icon('alert', 19) + '<div><strong>' + esc(c.title) + '</strong><p>' + esc(c.warning) + '</p></div></div>'
      + '<label class="field mt-2"><span class="field__label">处理说明（选填，会写入预约的商家备注）</span><textarea class="input" id="admin-res-note" rows="3" maxlength="500" placeholder="例如：通过客服电话确认游客行程有变，同意取消。"></textarea></label>'
      + '<div id="admin-res-error" class="mt-1"></div>';
    const footer = '<button type="button" class="btn btn--ghost" data-admin-res-cancel>先不处理</button><button type="button" class="btn ' + (toStatus === 'completed' ? 'btn--primary' : 'btn--danger') + '" data-admin-res-submit>' + esc(c.button) + '</button>';
    openModal({
      title: c.title, size: 'sm', body, footer,
      onMount(dialog, close) {
        let busy = false;
        const errorEl = dialog.querySelector('#admin-res-error');
        dialog.querySelector('[data-admin-res-cancel]')?.addEventListener('click', close);
        dialog.querySelector('[data-admin-res-submit]')?.addEventListener('click', async (event) => {
          if (busy) return;
          busy = true;
          const btn = event.currentTarget;
          setButtonBusy(btn, true);
          errorEl.innerHTML = '';
          try {
            const note = dialog.querySelector('#admin-res-note').value.trim();
            await api('/api/admin/reservations/' + r.id + '/status', { method: 'PATCH', body: { status: toStatus, note } });
            if (!ctx.isCurrent()) return;
            close();
            toast('预约 #' + r.id + ' 已处理为「' + (RESERVATION_STATUS_META[toStatus]?.label || toStatus) + '」。', 'success');
            await reload();
          } catch (err) {
            if (!ctx.isCurrent()) return;
            errorEl.innerHTML = inlineError(err.message || '处理失败，请稍后重试。');
            toast(err.message || '处理失败，请稍后重试。', 'error', 6000);
          } finally {
            busy = false;
            if (ctx.isCurrent()) setButtonBusy(btn, false);
          }
        });
      }
    });
  }

  bodyEl.addEventListener('click', (event) => {
    const viewBtn = event.target.closest('[data-admin-res-view]');
    if (viewBtn) { const r = reservations.find((x) => x.id === Number(viewBtn.dataset.adminResView)); if (r) openSnapshot(r); return; }
    const actionBtn = event.target.closest('[data-admin-res-action]');
    if (actionBtn) { const r = reservations.find((x) => x.id === Number(actionBtn.dataset.adminResId)); if (r) openAction(r, actionBtn.dataset.adminResAction); }
  });

  paintStats(); paintTabs(); paintBody();
}

/* ------------------------------------------------------------------ */
/* 用户列表                                                             */
/* ------------------------------------------------------------------ */

export async function renderAdminUsersPage(ctx) {
  ctx.setTitle('用户列表');
  ctx.app.innerHTML = '<div class="page">' + loadingBlock('正在读取用户列表…') + '</div>';
  let users;
  try { users = await api('/api/admin/users'); }
  catch (err) { if (!ctx.isCurrent()) return; showLoadingError(ctx, '用户列表没有加载出来', err.message, () => renderAdminUsersPage(ctx)); return; }
  if (!ctx.isCurrent()) return;

  const roleQuery = ctx.query.get('role') || 'all';
  const state = { role: ['all', 'tourist', 'merchant', 'admin'].includes(roleQuery) ? roleQuery : 'all', keyword: '' };

  ctx.app.innerHTML = '<div class="page page--wide">'
    + pageHeading({ eyebrow: 'USERS', title: '用户列表', lead: '查看系统中所有演示账号及其角色、注册时间和预约数量。账号权限由角色控制：游客可预约，商家管理场地，管理员审核并处理异常。', actions: '<a class="btn btn--ghost" href="#/admin">' + icon('arrowLeft', 17) + '返回总览</a>' })
    + '<div class="stat-grid" id="admin-users-stats"></div>'
    + '<div class="tab-list" id="admin-users-tabs"></div>'
    + '<div class="filter-bar mt-1"><label class="field grow"><span class="field__label">搜索用户</span><input class="input input--sm" id="admin-users-keyword" type="search" placeholder="按用户名或用户编号搜索"></label></div>'
    + '<p class="help-text" id="admin-users-count"></p>'
    + '<div class="table-wrap mt-1" id="admin-users-wrap"><table class="data-table"><thead><tr><th>用户</th><th>角色</th><th>注册时间</th><th>预约数</th><th class="col-actions">操作</th></tr></thead><tbody id="admin-users-body"></tbody></table></div>'
    + '<div id="admin-users-empty"></div></div>';

  const statsEl = document.getElementById('admin-users-stats');
  const tabsEl = document.getElementById('admin-users-tabs');
  const keywordEl = document.getElementById('admin-users-keyword');
  const countEl = document.getElementById('admin-users-count');
  const wrapEl = document.getElementById('admin-users-wrap');
  const bodyEl = document.getElementById('admin-users-body');
  const emptyEl = document.getElementById('admin-users-empty');
  const TABS = [['all', '全部'], ['tourist', '游客'], ['merchant', '商家'], ['admin', '管理员']];
  const ROLE_TONE = { tourist: 'info', merchant: 'attention', admin: 'success' };

  function paintStats() {
    const c = (role) => users.filter((u) => u.role === role).length;
    statsEl.innerHTML = statCard({ label: '全部账号', value: users.length, hint: '系统内所有角色', iconName: 'users' })
      + statCard({ label: '游客', value: c('tourist'), hint: '可提交与修改自己的预约', iconName: 'user' })
      + statCard({ label: '商家', value: c('merchant'), hint: '管理场地、模板与预约', iconName: 'door' })
      + statCard({ label: '管理员', value: c('admin'), hint: '审核模板与处理异常', iconName: 'shield' });
  }

  function paintTabs() {
    tabsEl.innerHTML = TABS.map(([value, label]) => {
      const n = value === 'all' ? users.length : users.filter((u) => u.role === value).length;
      return '<button type="button" role="tab" class="' + (state.role === value ? 'is-active' : '') + '" data-admin-user-tab="' + value + '">' + esc(label) + '<span class="tab-list__count">' + n + '</span></button>';
    }).join('');
    tabsEl.querySelectorAll('[data-admin-user-tab]').forEach((b) => b.addEventListener('click', () => { state.role = b.dataset.adminUserTab; paintTabs(); paintBody(); }));
  }

  function paintBody() {
    const q = state.keyword.trim().toLowerCase();
    const rows = users.filter((u) => (state.role === 'all' || u.role === state.role)
      && (!q || (u.username + ' #' + u.id).toLowerCase().includes(q)));
    countEl.textContent = '显示 ' + rows.length + ' / 共 ' + users.length + ' 位用户';
    wrapEl.hidden = !rows.length;
    bodyEl.innerHTML = rows.map((u) =>
      '<tr><td><div class="cell-title"><span class="avatar-letter" aria-hidden="true">' + esc(String(u.username || '?').slice(0, 1).toUpperCase()) + '</span> ' + esc(u.username) + '</div><span class="cell-sub">用户 #' + u.id + '</span></td>'
      + '<td><span class="badge badge--' + (ROLE_TONE[u.role] || 'neutral') + '">' + esc(ROLE_LABEL[u.role] || u.role) + '</span></td>'
      + '<td>' + esc(fmtDateTime(u.created_at)) + '</td>'
      + '<td><strong>' + esc(u.reservation_count ?? 0) + '</strong> 笔</td>'
      + '<td class="col-actions"><a class="btn btn--ghost btn--sm" href="#/admin/audit?user_id=' + u.id + '">' + icon('activity', 15) + '查看日志</a></td></tr>'
    ).join('');
    if (rows.length) { emptyEl.innerHTML = ''; return; }
    emptyEl.innerHTML = emptyState({ iconName: 'users', title: '没有符合条件的用户', text: '换一个角色或关键词再试试。', action: '<button type="button" class="btn btn--soft btn--sm" data-admin-users-clear>重置筛选</button>' });
    emptyEl.querySelector('[data-admin-users-clear]')?.addEventListener('click', () => { state.role = 'all'; state.keyword = ''; keywordEl.value = ''; paintTabs(); paintBody(); });
  }
  keywordEl.addEventListener('input', () => { state.keyword = keywordEl.value; paintBody(); });

  paintStats(); paintTabs(); paintBody();
}

/* ------------------------------------------------------------------ */
/* 审计日志（管理员 / 商家共用展示）                                     */
/* ------------------------------------------------------------------ */

const TARGET_LABEL = { reservation: '预约', template: '模板', order: '摆放单', venue: '场地', room: '包厢', user: '用户' };

function auditIcon(action) {
  if (String(action).startsWith('template.')) return 'layout';
  if (String(action).startsWith('reservation.')) return 'calendar';
  if (String(action).startsWith('order.')) return 'printer';
  if (String(action).startsWith('hall.')) return 'palette';
  if (String(action).startsWith('room.')) return 'door';
  if (String(action).startsWith('auth.')) return 'user';
  return 'activity';
}

export async function renderAdminAuditPage(ctx) {
  return renderAuditLogView(ctx, { merchant: false });
}

export async function renderAuditLogView(ctx, options) {
  const merchant = Boolean(options && options.merchant);
  ctx.setTitle(merchant ? '场景审计日志' : '全局审计日志');
  ctx.app.innerHTML = '<div class="page">' + loadingBlock('正在读取审计日志…') + '</div>';

  let logs, users = [];
  try {
    const logsPromise = merchant ? api('/api/merchant/audit-logs?limit=320') : api('/api/admin/audit-logs?limit=500');
    const usersPromise = merchant ? Promise.resolve([]) : api('/api/admin/users');
    [logs, users] = await Promise.all([logsPromise, usersPromise]);
  } catch (err) {
    if (!ctx.isCurrent()) return;
    showLoadingError(ctx, '审计日志没有加载出来', err.message, () => (merchant ? renderAuditLogView(ctx, { merchant: true }) : renderAdminAuditPage(ctx)));
    return;
  }
  if (!ctx.isCurrent()) return;

  const validUser = !merchant && users.some((u) => String(u.id) === String(ctx.query.get('user_id') || ''));
  const state = {
    action: ctx.query.get('action') || '',
    userId: merchant ? '' : (validUser ? String(ctx.query.get('user_id')) : ''),
    keyword: ''
  };
  const actions = Array.from(new Set(logs.map((l) => l.action || ''))).filter(Boolean).sort((a, b) => String(auditActionLabel(a)).localeCompare(String(auditActionLabel(b)), 'zh-CN'));
  if (state.action && !actions.includes(state.action)) actions.push(state.action);

  const actionOptions = '<option value="">全部操作</option>' + actions.map((a) => '<option value="' + esc(a) + '"' + (a === state.action ? ' selected' : '') + '>' + esc(auditActionLabel(a)) + ' · ' + esc(a) + '</option>').join('');
  const userOptions = merchant ? '' : '<option value="">全部操作者</option>' + users.map((u) => '<option value="' + u.id + '"' + (String(u.id) === state.userId ? ' selected' : '') + '>' + esc(u.username) + '（' + esc(ROLE_LABEL[u.role] || u.role) + '）</option>').join('');

  ctx.app.innerHTML = '<div class="page page--wide">'
    + pageHeading({ eyebrow: 'AUDIT TRAIL', title: merchant ? '场景审计日志' : '全局审计日志', lead: merchant ? '仅显示本场景相关的布局、模板、预约和摆放单操作记录，用于追溯审核与确认过程。' : '记录系统中的关键业务操作：审核、确认、取消、导出与打印等。可按操作类型、操作者或关键词筛选。', actions: '<a class="btn btn--ghost" href="#/' + (merchant ? 'merchant' : 'admin') + '">' + icon('arrowLeft', 17) + '返回' + (merchant ? '工作台' : '总览') + '</a>' })
    + '<div class="filter-bar"><label class="field"><span class="field__label">操作类型</span><select class="input input--sm" id="audit-action-filter">' + actionOptions + '</select></label>'
    + (merchant ? '' : '<label class="field"><span class="field__label">操作者</span><select class="input input--sm" id="audit-user-filter">' + userOptions + '</select></label>')
    + '<label class="field grow"><span class="field__label">在已加载的日志中搜索</span><input class="input input--sm" id="audit-keyword" type="search" placeholder="用户名、对象编号或详情关键词"></label>'
    + '<button type="button" class="btn btn--ghost btn--sm" id="audit-reset">' + icon('refresh', 15) + '重置筛选</button></div>'
    + '<p class="help-text" id="audit-count"></p>'
    + '<div class="table-wrap mt-1" id="audit-table-wrap"><table class="data-table"><thead><tr><th>时间</th><th>操作者</th><th>动作</th><th>对象</th><th>详情</th></tr></thead><tbody id="audit-body"></tbody></table></div>'
    + '<div id="audit-empty"></div></div>';

  const actionEl = document.getElementById('audit-action-filter');
  const userEl = document.getElementById('audit-user-filter');
  const keywordEl = document.getElementById('audit-keyword');
  const countEl = document.getElementById('audit-count');
  const bodyEl = document.getElementById('audit-body');
  const wrapEl = document.getElementById('audit-table-wrap');
  const emptyEl = document.getElementById('audit-empty');

  function paint() {
    const q = state.keyword.trim().toLowerCase();
    const rows = logs.filter((l) => {
      if (state.action && l.action !== state.action) return false;
      if (state.userId && String(l.user_id) !== state.userId) return false;
      if (!q) return true;
      const hay = [l.username, l.action, auditActionLabel(l.action), l.target_type, l.target_id, TARGET_LABEL[l.target_type] || '', formatAuditDetail(l.detail)].join(' ').toLowerCase();
      return hay.includes(q);
    });
    countEl.textContent = '显示 ' + rows.length + ' / 已加载 ' + logs.length + ' 条' + (merchant ? ' · 仅包含本场景的商家操作' : ' · 最多显示最近 500 条');
    wrapEl.hidden = !rows.length;
    bodyEl.innerHTML = rows.map((l) =>
      '<tr><td class="nowrap">' + esc(fmtDateTime(l.created_at)) + '</td>'
      + '<td><span class="cell-title">' + esc(l.username || '系统') + '</span><span class="cell-sub">用户 #' + esc(l.user_id ?? '—') + '</span></td>'
      + '<td><div class="audit-action"><span class="audit-action__tint">' + icon(auditIcon(l.action), 15) + '</span><span class="cell-title">' + esc(auditActionLabel(l.action)) + '</span></div><span class="cell-sub">' + esc(l.action) + '</span></td>'
      + '<td><span class="chip">' + esc(TARGET_LABEL[l.target_type] || l.target_type || '对象') + ' #' + esc(l.target_id ?? '—') + '</span></td>'
      + '<td><div class="audit-table-detail">' + (esc(formatAuditDetail(l.detail)) || '<span class="muted">—</span>') + '</div></td></tr>'
    ).join('');
    if (rows.length) { emptyEl.innerHTML = ''; return; }
    emptyEl.innerHTML = emptyState({ iconName: 'activity', title: logs.length ? '没有符合条件的日志' : '还没有审计日志', text: logs.length ? '换一个操作类型、操作者或关键词再试试。' : '系统会在商家和游客操作后自动记录日志。', action: logs.length ? '<button type="button" class="btn btn--soft btn--sm" data-audit-clear>重置筛选</button>' : '' });
    emptyEl.querySelector('[data-audit-clear]')?.addEventListener('click', reset);
  }

  function reset() {
    state.action = ''; state.userId = ''; state.keyword = '';
    actionEl.value = ''; if (userEl) userEl.value = ''; keywordEl.value = '';
    paint();
  }

  actionEl.addEventListener('change', () => { state.action = actionEl.value; paint(); });
  userEl?.addEventListener('change', () => { state.userId = userEl.value; paint(); });
  keywordEl.addEventListener('input', () => { state.keyword = keywordEl.value; paint(); });
  document.getElementById('audit-reset').addEventListener('click', reset);

  paint();
}
