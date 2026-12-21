import { api } from '../api.js';
import { icon } from '../icons.js';
import { esc, loadingBlock, pageHeading, statCard, formatPrice, fmtDateTime, emptyState, openModal, toast, setButtonBusy, inlineError, noticeBox } from '../ui.js';
import { renderLayoutSvg, countLayout } from '../layout.js';

const THEMES = [['forest', '林间木屋'], ['starlight', '星轨'], ['ember', '龙巢'], ['ocean', '海洋']];

function themeOptions(selected) {
  return THEMES.map(([v, label]) => '<option value="' + v + '"' + (v === selected ? ' selected' : '') + '>' + esc(label) + '</option>').join('');
}

export async function renderMerchantRoomsPage(ctx) {
  ctx.setTitle('包厢管理');
  ctx.app.innerHTML = '<div class="page">' + loadingBlock('正在读取包厢配置…') + '</div>';
  let rooms = [], templates = [];
  try { ({ rooms, templates } = await loadRooms()); }
  catch (err) {
    if (!ctx.isCurrent()) return;
    ctx.app.innerHTML = '<div class="page">' + emptyState({ iconName: 'alert', title: '包厢管理没有加载出来', text: err.message || '请稍后再试', action: '<button type="button" class="btn btn--primary" data-retry-rooms>' + icon('refresh', 17) + '重新加载</button>' }) + '</div>';
    ctx.app.querySelector('[data-retry-rooms]')?.addEventListener('click', () => renderMerchantRoomsPage(ctx));
    return;
  }
  if (!ctx.isCurrent()) return;

  ctx.app.innerHTML = '<div class="page page--wide">'
    + pageHeading({ eyebrow: 'ROOM MANAGEMENT', title: '包厢管理', lead: '管理主题包厢的名称、容量、价格、营业时间和场地尺寸。包厢空位只对已上架且已审核的模板开放，也可以让游客自行定制布局。', actions: '<a class="btn btn--ghost" href="#/merchant">' + icon('arrowLeft', 17) + '返回工作台</a><a class="btn btn--primary" data-new-room>' + icon('plus', 17) + '新建包厢</a>' })
    + '<div id="merchant-rooms-summary"></div>'
    + '<div id="merchant-rooms-notice"></div>'
    + '<div id="merchant-rooms-grid" class="room-grid mt-2"></div>'
    + '</div>';

  const summaryEl = document.getElementById('merchant-rooms-summary');
  const noticeEl = document.getElementById('merchant-rooms-notice');
  const gridEl = document.getElementById('merchant-rooms-grid');

  function paint() {
    const active = rooms.filter((r) => r.is_active).length;
    const pending = templates.filter((t) => t.status === 'pending_review').length;
    const published = templates.filter((t) => t.status === 'published').length;
    summaryEl.innerHTML = '<div class="stat-grid">'
      + statCard({ label: '包厢总数', value: rooms.length, hint: active + ' 间正在接受预约', iconName: 'door' })
      + statCard({ label: '已上架模板', value: published, hint: '游客预约时可直接选择', iconName: 'layout' })
      + statCard({ label: '待管理员审核', value: pending, hint: '提交后在管理员后台审核上架', iconName: 'clock' })
      + statCard({ label: '停用包厢', value: rooms.length - active, hint: '停用后不能新建预约，历史记录保留', iconName: 'lock' })
      + '</div>';
    if (pending) noticeEl.innerHTML = noticeBox('wait', '有模板正在等待管理员审核', '提交后的模板需要管理员审核通过才会出现在游客的包厢预约页。你可以在模板管理中查看审核状态。');
    else noticeEl.innerHTML = '';
    if (!rooms.length) {
      gridEl.innerHTML = emptyState({ iconName: 'door', title: '还没有包厢', text: '创建第一间主题包厢后，就可以为它提交布局模板了。', action: '<button type="button" class="btn btn--primary" data-new-room-empty>' + icon('plus', 17) + '新建包厢</button>' });
      gridEl.querySelector('[data-new-room-empty]')?.addEventListener('click', () => openRoomForm(null));
      return;
    }
    gridEl.innerHTML = rooms.map(roomCard).join('');
  }

  function roomCard(room) {
    const list = templates.filter((t) => t.room_id === room.id);
    const sample = list.find((t) => t.status === 'published') || list[0];
    const counts = sample ? countLayout(sample.layout) : { tables: 0, chairs: 0 };
    const visual = sample
      ? '<div class="room-card__visual theme-' + esc(room.theme) + '">' + renderLayoutSvg(sample.layout, { theme: room.theme, showGrid: false, label: room.name + '模板预览' }) + '<div class="template-card__badge">' + (room.is_active ? '<span class="badge badge--success">接受预约</span>' : '<span class="badge badge--muted">已停用</span>') + '</div></div>'
      : '<div class="room-card__visual theme-' + esc(room.theme) + '" style="display:flex;align-items:center;justify-content:center;min-height:160px;"><div style="text-align:center;padding:20px;"><div>' + icon('layout', 32) + '</div><p class="small">还没有模板预览</p></div>' + '<div class="template-card__badge">' + (room.is_active ? '<span class="badge badge--success">接受预约</span>' : '<span class="badge badge--muted">已停用</span>') + '</div></div>';
    const meta = '<span>' + icon('users', 14) + ' 容量 ' + esc(room.capacity) + ' 人</span><span>' + icon('clock', 14) + ' ' + esc(room.open_time) + '–' + esc(room.close_time) + '</span><span>' + icon('layout', 14) + ' ' + esc(room.width) + '×' + esc(room.height) + '</span><span>' + icon('layout', 14) + ' ' + list.length + ' 个模板</span>';
    return '<article class="room-card theme-' + esc(room.theme) + '"' + (room.is_active ? '' : ' style="opacity:.72"') + '>'
      + visual
      + '<div class="room-card__body"><div class="room-card__title-row"><h3 class="room-card__title">' + esc(room.name) + '</h3>' + (room.is_active ? '<span class="badge badge--success">接受预约</span>' : '<span class="badge badge--muted">已停用</span>') + '</div>'
      + '<p class="room-card__desc">' + esc(room.description || '还没有填写包厢说明。') + '</p>'
      + '<div class="room-card__meta">' + meta + '</div>'
      + '<div class="room-card__foot"><div class="room-card__price">' + esc(formatPrice(room.price)) + '</div><div class="btn-row"><a class="btn btn--ghost btn--sm" href="#/merchant/templates?room=' + room.id + '">' + icon('layout', 15) + '模板</a><button type="button" class="btn btn--soft btn--sm" data-edit-room="' + room.id + '">' + icon('edit', 15) + '编辑</button></div></div>'
      + '</div></article>';
  }

  async function reload() {
    try {
      ({ rooms, templates } = await loadRooms());
      if (!ctx.isCurrent()) return;
      paint();
    } catch (err) {
      if (!ctx.isCurrent()) return;
      toast('刷新失败：' + (err.message || '请稍后重试'), 'error', 6000);
    }
  }

  ctx.app.querySelector('[data-new-room]')?.addEventListener('click', () => openRoomForm(null));
  gridEl.addEventListener('click', (event) => {
    const edit = event.target.closest('[data-edit-room]');
    if (!edit) return;
    const room = rooms.find((r) => r.id === Number(edit.dataset.editRoom));
    if (room) openRoomForm(room);
  });

  function openRoomForm(room) {
    const editing = Boolean(room);
    const v = room || { name: '', capacity: 6, price: 98, description: '', open_time: '10:00', close_time: '22:00', theme: 'forest', width: 640, height: 460, is_active: true };
    const body = '<form id="room-edit-form" novalidate>'
      + '<div class="form-grid"><label class="field span-2"><span class="field__label">包厢名称 <span class="req">*</span></span><input class="input" id="room-name" maxlength="40" value="' + esc(v.name) + '" placeholder="例如：星轨包厢"></label>'
      + '<label class="field"><span class="field__label">容量（人）<span class="req">*</span></span><input class="input" id="room-capacity" type="number" min="1" max="50" step="1" value="' + esc(v.capacity) + '"></label>'
      + '<label class="field"><span class="field__label">价格（元 / 场，可选）</span><input class="input" id="room-price" type="number" min="0" max="99999" step="1" value="' + esc(v.price == null ? '' : v.price) + '" placeholder="留空表示免费"></label>'
      + '<label class="field span-2"><span class="field__label">主题</span><select class="input" id="room-theme">' + themeOptions(v.theme) + '</select><span class="field__hint">主题只影响预约页和布局画布的配色。</span></label>'
      + '<label class="field"><span class="field__label">营业开始</span><input class="input" id="room-open" type="time" value="' + esc(v.open_time) + '"></label>'
      + '<label class="field"><span class="field__label">营业结束</span><input class="input" id="room-close" type="time" value="' + esc(v.close_time) + '"></label>'
      + '<label class="field"><span class="field__label">场地宽度（px）</span><input class="input" id="room-width" type="number" min="400" max="1200" step="1" value="' + esc(v.width) + '"><span class="field__hint">400–1200</span></label>'
      + '<label class="field"><span class="field__label">场地高度（px）</span><input class="input" id="room-height" type="number" min="300" max="900" step="1" value="' + esc(v.height) + '"><span class="field__hint">300–900</span></label>'
      + '<label class="field span-all"><span class="field__label">包厢说明</span><textarea class="input" id="room-description" rows="3" maxlength="500" placeholder="介绍一下主题、适合的桌游与氛围。">' + esc(v.description || '') + '</textarea></label>'
      + (editing ? '<label class="checkbox span-all"><input type="checkbox" id="room-active"' + (v.is_active ? ' checked' : '') + '><span>接受新预约（停用后不再出现在游客的包厢列表，已有预约不受影响）</span></label>' : '')
      + '<div class="span-all help-text">' + (editing ? '已有模板或进行中预约的包厢不能修改场地尺寸；容量不能小于已上架模板或进行中预约的人数。' : '新的包厢创建后默认接受预约，还需提交包厢模板并由管理员审核上架。') + '</div>'
      + '</form><div id="room-edit-error" class="mt-1" aria-live="polite"></div>';
    const footer = '<button type="button" class="btn btn--ghost" data-room-cancel>取消</button><button type="button" class="btn btn--primary" data-room-save>' + icon(editing ? 'check' : 'plus', 17) + (editing ? '保存修改' : '创建包厢') + '</button>';
    openModal({
      title: editing ? '编辑包厢 · ' + room.name : '新建主题包厢', size: 'lg', body, footer,
      onMount(dialog, close) {
        dialog.querySelector('[data-room-cancel]')?.addEventListener('click', close);
        dialog.querySelector('#room-name')?.focus();
        const btn = dialog.querySelector('[data-room-save]');
        const errHost = dialog.querySelector('#room-edit-error');
        btn.addEventListener('click', async () => {
          const val = (id) => (dialog.querySelector('#' + id)?.value || '').trim();
          const name = val('room-name');
          const capacity = Number(val('room-capacity'));
          const priceRaw = val('room-price');
          const price = priceRaw === '' ? null : Number(priceRaw);
          const width = Number(val('room-width'));
          const height = Number(val('room-height'));
          const open_time = val('room-open'); const close_time = val('room-close');
          if (name.length < 2 || name.length > 40) { errHost.innerHTML = inlineError('包厢名称需要 2–40 个字。'); dialog.querySelector('#room-name')?.focus(); return; }
          if (!Number.isInteger(capacity) || capacity < 1 || capacity > 50) { errHost.innerHTML = inlineError('容量必须是 1–50 的整数。'); dialog.querySelector('#room-capacity')?.focus(); return; }
          if (priceRaw !== '' && (!Number.isFinite(price) || price < 0 || price > 99999)) { errHost.innerHTML = inlineError('价格须为 0–99999 的数字，或留空表示免费。'); dialog.querySelector('#room-price')?.focus(); return; }
          if (!open_time || !close_time || open_time >= close_time) { errHost.innerHTML = inlineError('营业结束时间必须晚于开始时间。'); return; }
          if (!Number.isInteger(width) || width < 400 || width > 1200 || !Number.isInteger(height) || height < 300 || height > 900) { errHost.innerHTML = inlineError('场地尺寸需在宽度 400–1200、高度 300–900 的范围内，且为整数。'); return; }
          const payload = { name, capacity, price, description: val('room-description'), open_time, close_time, theme: val('room-theme'), width, height };
          if (editing) payload.is_active = Boolean(dialog.querySelector('#room-active')?.checked);
          setButtonBusy(btn, true);
          errHost.innerHTML = '';
          try {
            await api(editing ? '/api/merchant/rooms/' + room.id : '/api/merchant/rooms', { method: editing ? 'PUT' : 'POST', body: payload });
            if (!ctx.isCurrent()) return;
            close();
            toast(editing ? '包厢信息已更新。' : '包厢已创建，接下来可以提交它的布局模板。', 'success');
            await reload();
          } catch (err) {
            if (!ctx.isCurrent()) return;
            setButtonBusy(btn, false);
            errHost.innerHTML = inlineError(err.message || '保存失败，请稍后重试。');
          }
        });
      }
    });
  }

  paint();
}

async function loadRooms() {
  const [rooms, templates] = await Promise.all([api('/api/merchant/rooms'), api('/api/merchant/templates')]);
  return { rooms, templates };
}
