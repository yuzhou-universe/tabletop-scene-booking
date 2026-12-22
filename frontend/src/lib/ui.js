import { icon } from './icons.js';

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}

export function formatPrice(value) {
  const n = Number(value || 0);
  if (!Number.isFinite(n) || n <= 0) return '免费';
  return '¥' + n.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + ' / 场';
}

export function parseApiDate(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  let text = String(value).trim();
  if (!text.includes('T')) text += 'T00:00:00';
  if (!/(Z|[+-]\d\d:?\d\d)$/.test(text)) text += '+08:00';
  const d = new Date(text);
  return Number.isNaN(d.getTime()) ? null : d;
}

// 北京时间固定 UTC+8，不依赖浏览器时区。
function beijingParts(d) {
  const shifted = new Date(d.getTime() + 8 * 3600 * 1000);
  const iso = shifted.toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

export function toInputDate(value = new Date()) {
  const d = value instanceof Date ? value : parseApiDate(value);
  return d ? beijingParts(d).date : '';
}

export function toInputTime(value) {
  const d = value instanceof Date ? value : parseApiDate(value);
  return d ? beijingParts(d).time : '';
}

export function beijingToday(offsetDays = 0) {
  return beijingParts(new Date(Date.now() + offsetDays * 86400000)).date;
}

const dateFmt = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric', weekday: 'short' });
const dateFullFmt = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' });
const timeFmt = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function fmtDate(value) {
  const d = parseApiDate(value);
  return d ? dateFmt.format(d) : '—';
}

export function fmtDateFull(value) {
  const d = parseApiDate(value);
  return d ? dateFullFmt.format(d) : '—';
}

export function fmtTime(value) {
  const d = parseApiDate(value);
  return d ? timeFmt.format(d) : '—';
}

export function fmtDateTime(value) {
  const d = parseApiDate(value);
  return d ? fmtDate(d) + ' ' + timeFmt.format(d) : '—';
}

export function fmtDateTimeFull(value) {
  const d = parseApiDate(value);
  return d ? dateFullFmt.format(d) + ' ' + timeFmt.format(d) : '—';
}

export function fmtTimeRange(start, end) {
  return fmtTime(start) + '–' + fmtTime(end);
}

export function fmtDateTimeRange(start, end) {
  return fmtDate(start) + ' ' + fmtTimeRange(start, end);
}

export function isoFromInputs(date, time) {
  return date + 'T' + time + ':00';
}

export function dateTimeInPast(date, time) {
  const d = parseApiDate(date + 'T' + time + ':00');
  return !d || d.getTime() <= Date.now();
}

export function minutesFromTime(value) {
  const [h, m] = String(value || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function timeFromMinutes(total) {
  const t = ((total % 1440) + 1440) % 1440;
  return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
}

export function timeSlots(open, close) {
  const start = minutesFromTime(open || '10:00');
  const end = minutesFromTime(close || '22:00');
  const out = [];
  for (let m = start; m < end; m += 30) out.push(timeFromMinutes(m));
  if (!out.length || out[out.length - 1] !== timeFromMinutes(end)) out.push(timeFromMinutes(end));
  return out;
}

export function defaultSlotRange(open, close) {
  const slots = timeSlots(open, close);
  const starts = slots.slice(0, -1);
  if (!starts.length) return { start: '', end: '' };
  let i = starts.findIndex((t) => minutesFromTime(t) >= 14 * 60);
  if (i < 0) i = 0;
  const endIdx = Math.min(slots.length - 1, i + 4);
  return { start: starts[i], end: slots[endIdx] };
}

export function optionList(values, selected) {
  return values.map((v) => '<option value="' + esc(v) + '"' + (String(v) === String(selected) ? ' selected' : '') + '>' + esc(v) + '</option>').join('');
}

export const RESERVATION_STATUS_META = {
  draft: { label: '草稿', tone: 'neutral' },
  pending_merchant: { label: '待商家确认', tone: 'wait' },
  confirmed: { label: '已确认', tone: 'success' },
  needs_adjust: { label: '需调整', tone: 'attention' },
  rejected: { label: '已拒绝', tone: 'danger' },
  cancelled: { label: '已取消', tone: 'muted' },
  completed: { label: '已完成', tone: 'info' }
};
export const TEMPLATE_STATUS_META = {
  draft: { label: '草稿', tone: 'neutral' },
  pending_review: { label: '待审核', tone: 'wait' },
  published: { label: '已上架', tone: 'success' },
  rejected: { label: '已驳回', tone: 'danger' }
};
export const LAYOUT_STATUS_META = {
  pending: { label: '摆放待确认', tone: 'wait' },
  accepted: { label: '摆放已接受', tone: 'success' },
  needs_adjust: { label: '摆放需调整', tone: 'attention' }
};
export const ORDER_STATUS_META = {
  ready: { label: '待打印', tone: 'wait' },
  printed: { label: '已打印', tone: 'success' },
  void: { label: '已作废', tone: 'muted' }
};
export const ROLE_LABEL = { tourist: '游客', merchant: '商家', admin: '管理员' };
export const AREA_LABEL = { hall: '大厅', room: '包厢' };
export const THEME_LABEL = { forest: '林间木屋', starlight: '星轨', ember: '龙巢', ocean: '海洋' };

export function statusMeta(kind, status) {
  const maps = {
    reservation: RESERVATION_STATUS_META,
    template: TEMPLATE_STATUS_META,
    layout: LAYOUT_STATUS_META,
    order: ORDER_STATUS_META
  };
  const map = maps[kind] || RESERVATION_STATUS_META;
  return map[status] || { label: status || '未知', tone: 'neutral' };
}

export function statusBadge(status, kind = 'reservation') {
  const meta = statusMeta(kind, status);
  return '<span class="badge badge--' + meta.tone + '"><span class="badge__dot" aria-hidden="true"></span>' + esc(meta.label) + '</span>';
}

export function typeLabel(type) {
  return { table_round: '圆桌', table_square: '方桌', table_long: '长桌', chair: '椅子' }[type] || type || '元素';
}

export function toast(message, type = 'info', timeout = 4200) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  while (root.children.length >= 4) root.firstElementChild.remove();
  const el = document.createElement('div');
  el.className = 'toast toast--' + type;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  const iconName = type === 'error' ? 'alert' : type === 'success' ? 'check' : type === 'warning' ? 'alert' : 'info';
  el.innerHTML = '<span class="toast__icon">' + icon(iconName, 19) + '</span><div class="toast__text">' + esc(message) + '</div><button class="toast__close" type="button" aria-label="关闭提示">' + icon('x', 16) + '</button>';
  root.appendChild(el);
  requestAnimationFrame(() => el.classList.add('is-visible'));
  let timer = 0;
  const remove = () => {
    window.clearTimeout(timer);
    el.classList.remove('is-visible');
    el.classList.add('is-leaving');
    window.setTimeout(() => el.remove(), 220);
  };
  timer = window.setTimeout(remove, timeout);
  el.querySelector('.toast__close')?.addEventListener('click', remove);
}

export function setButtonBusy(button, busy) {
  if (!button) return;
  if (busy) {
    if (button.dataset.busy === 'true') return;
    button.dataset.busy = 'true';
    button.dataset.originalHtml = button.innerHTML;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.innerHTML = '<span class="spinner spinner--sm" aria-hidden="true"></span>处理中…';
  } else {
    if (button.dataset.busy !== 'true') return;
    button.dataset.busy = 'false';
    button.innerHTML = button.dataset.originalHtml || '';
    button.disabled = false;
    button.removeAttribute('aria-busy');
  }
}

export function inlineError(message) {
  if (!message) return '';
  return '<div class="form-error" role="alert">' + icon('alert', 18) + '<span>' + esc(message) + '</span></div>';
}

export function noticeBox(tone, title, text = '') {
  const iconName = tone === 'success' ? 'check' : tone === 'danger' ? 'alert' : tone === 'wait' ? 'clock' : 'info';
  return '<div class="notice-box notice-box--' + tone + '"><span class="notice-box__icon">' + icon(iconName, 21) + '</span><div><strong>' + esc(title) + '</strong>' + (text ? '<p>' + esc(text) + '</p>' : '') + '</div></div>';
}

export function emptyState({ iconName = 'sparkle', title, text = '', action = '' }) {
  return '<div class="empty-state"><div class="empty-state__icon">' + icon(iconName, 30) + '</div><h3>' + esc(title) + '</h3>' + (text ? '<p>' + esc(text) + '</p>' : '') + (action ? '<div class="empty-state__action">' + action + '</div>' : '') + '</div>';
}

export function loadingBlock(text = '正在加载…') {
  return '<div class="loading-block" role="status"><span class="spinner" aria-hidden="true"></span><span>' + esc(text) + '</span></div>';
}

export function pageHeading({ eyebrow = '', title, lead = '', actions = '' }) {
  return '<div class="page-heading"><div class="page-heading__copy">' + (eyebrow ? '<div class="eyebrow">' + esc(eyebrow) + '</div>' : '') + '<h1 class="page-title">' + esc(title) + '</h1>' + (lead ? '<p class="page-lead">' + esc(lead) + '</p>' : '') + '</div>' + (actions ? '<div class="page-heading__actions">' + actions + '</div>' : '') + '</div>';
}

export function statCard({ label, value, hint = '', iconName = 'chart', tone = '' }) {
  return '<div class="stat-card ' + (tone ? 'stat-card--' + tone : '') + '"><div class="stat-card__top"><span class="stat-card__label">' + esc(label) + '</span><span class="stat-card__icon">' + icon(iconName, 20) + '</span></div><div class="stat-card__value">' + esc(value) + '</div>' + (hint ? '<div class="stat-card__hint">' + esc(hint) + '</div>' : '') + '</div>';
}

export function auditActionLabel(action) {
  const labels = {
    'auth.login': '登录账号',
    'auth.register': '注册账号',
    'hall.layout_updated': '更新大厅基准布局',
    'room.created': '新建包厢',
    'room.updated': '编辑包厢',
    'template.created': '创建包厢模板',
    'template.updated': '编辑包厢模板',
    'template.submitted': '提交模板审核',
    'template.published': '审核通过并上架模板',
    'template.rejected': '驳回模板',
    'reservation.created': '提交预约',
    'reservation.draft_saved': '保存草稿',
    'reservation.updated': '修改预约',
    'reservation.resubmitted': '重新提交预约',
    'reservation.confirmed': '确认预约',
    'reservation.needs_adjust': '要求游客调整',
    'reservation.rejected': '拒绝预约',
    'reservation.cancelled': '取消预约',
    'reservation.completed': '完成预约',
    'admin.reservation_cancelled': '管理员取消预约',
    'admin.reservation_rejected': '管理员拒绝预约',
    'admin.reservation_completed': '管理员完成预约',
    'order.printed': '登记摆放单已打印',
    'order.exported': '导出摆放单 JSON'
  };
  return labels[action] || action || '操作';
}

export function formatAuditDetail(detail) {
  if (detail == null) return '';
  if (typeof detail === 'string') return detail;
  if (typeof detail !== 'object') return String(detail);
  const labels = {
    reservation_id: '预约编号', id: '编号', status: '状态', from: '原状态', to: '新状态', previous_status: '原状态', new_status: '新状态',
    note: '备注', reason: '原因', username: '用户', name: '名称', table_stock: '桌子库存', chair_stock: '椅子库存', tables: '桌子', chairs: '椅子',
    template_id: '模板编号', room_id: '包厢', area_type: '区域', review_note: '审核说明'
  };
  return Object.entries(detail)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v]) => (labels[k] || k) + '：' + (typeof v === 'object' ? JSON.stringify(v) : String(v)))
    .join('；');
}

let modalSeq = 0;

export function openModal({ title, body = '', footer = '', size = 'md', onMount = null, extraClass = '' }) {
  const id = 'modal-title-' + (++modalSeq);
  const dialog = document.createElement('dialog');
  dialog.className = 'modal modal--' + size + (extraClass ? ' ' + extraClass : '');
  dialog.setAttribute('aria-labelledby', id);
  dialog.innerHTML = '<div class="modal__panel"><header class="modal__header"><h2 id="' + id + '">' + esc(title) + '</h2><button type="button" class="icon-btn modal__close" aria-label="关闭弹窗">' + icon('x', 20) + '</button></header><div class="modal__body">' + body + '</div>' + (footer ? '<footer class="modal__footer">' + footer + '</footer>' : '') + '</div>';
  document.body.appendChild(dialog);
  document.body.classList.add('has-modal');
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    if (dialog.open) dialog.close();
    dialog.remove();
    if (!document.querySelector('dialog.modal[open]')) document.body.classList.remove('has-modal');
  };
  dialog.addEventListener('close', () => {
    if (!closed) {
      closed = true;
      dialog.remove();
      if (!document.querySelector('dialog.modal[open]')) document.body.classList.remove('has-modal');
    }
  });
  dialog.addEventListener('click', (event) => { if (event.target === dialog) close(); });
  dialog.addEventListener('cancel', (event) => { event.preventDefault(); close(); });
  dialog.querySelector('.modal__close').addEventListener('click', close);
  if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
  if (onMount) onMount(dialog, close);
  return { element: dialog, close };
}

export function confirmDialog({ title, message, confirmLabel = '确认', cancelLabel = '取消', tone = 'primary' }) {
  return new Promise((resolve) => {
    let settled = false;
    let modal = null;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
      modal?.close();
    };
    modal = openModal({
      title,
      size: 'sm',
      body: '<div class="confirm-copy">' + message + '</div>',
      footer: '<button type="button" class="btn btn--ghost" data-confirm-cancel>' + esc(cancelLabel) + '</button><button type="button" class="btn ' + (tone === 'danger' ? 'btn--danger' : 'btn--primary') + '" data-confirm-ok>' + esc(confirmLabel) + '</button>',
      onMount(root) {
        root.querySelector('[data-confirm-cancel]')?.addEventListener('click', () => finish(false));
        root.querySelector('[data-confirm-ok]')?.addEventListener('click', () => finish(true));
      }
    });
    modal.element.addEventListener('close', () => { if (!settled) { settled = true; resolve(false); } });
  });
}
