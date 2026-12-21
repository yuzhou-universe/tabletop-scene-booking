import { api } from '../api.js';
import { icon, typeIcon } from '../icons.js';
import { esc, formatPrice, loadingBlock, pageHeading, emptyState, fmtDateTime, fmtDate, fmtTimeRange, toInputDate, toInputTime, timeSlots, optionList, isoFromInputs, dateTimeInPast, beijingToday, toast, setButtonBusy, inlineError, openModal } from '../ui.js';
import { renderLayoutSvg, countLayout, analyzeLayout, deepClone } from '../layout.js';
import { LayoutEditor } from '../editor.js';

function defaultRange(room) {
  const slots = timeSlots(room.open_time, room.close_time);
  if (!slots.length) return { start: '', end: '' };
  let i = slots.findIndex((t) => t >= '14:00' && t < room.close_time);
  if (i < 0) i = 0;
  const endIndex = Math.min(slots.length - 1, i + 4);
  return { start: slots[i], end: slots[Math.max(i + 1, endIndex)] };
}

function isTemplateChoice(state) { return typeof state.choice === 'string' && state.choice.startsWith('template:'); }
function templateIdFromChoice(state) { return isTemplateChoice(state) ? Number(state.choice.split(':')[1]) : null; }

function findTemplate(templates, id) { return templates.find((t) => t.id === id) || null; }

function customBaseLabel(state) {
  if (state.customBase === 'saved') return '上次保存的布局';
  if (typeof state.customBase === 'string' && state.customBase.startsWith('template:')) {
    const t = findTemplate(state.templates, Number(state.customBase.split(':')[1]));
    return t ? '模板「' + t.name + '」的副本' : '模板副本';
  }
  return '空白画布';
}

function choiceSummary(state) {
  if (isTemplateChoice(state)) {
    const t = findTemplate(state.templates, templateIdFromChoice(state));
    return t ? '模板 · ' + t.name : '模板';
  }
  return '自行定制 · ' + customBaseLabel(state);
}

function roomHero(room, templates) {
  const first = templates[0] || { layout: { width: room.width, height: room.height, items: [] } };
  return '<section class="room-hero theme-' + esc(room.theme) + '">'
    + '<div><div class="eyebrow">PRIVATE ROOM · 包厢预约</div>'
    + '<h1>' + esc(room.name) + '</h1>'
    + '<p>' + esc(room.description || '一间等待你们开局的专属包厢。') + '</p>'
    + '<div class="room-hero__stats">'
    + '<span class="chip">' + icon('users', 14) + '可坐 ' + esc(room.capacity) + ' 人</span>'
    + '<span class="chip">' + icon('clock', 14) + esc(room.open_time) + '–' + esc(room.close_time) + '</span>'
    + '<span class="chip">' + icon('layout', 14) + esc(room.width) + ' × ' + esc(room.height) + '</span>'
    + '<span class="chip">' + icon('book', 14) + esc(formatPrice(room.price)) + '</span>'
    + '</div></div>'
    + '<div class="room-hero__art">' + renderLayoutSvg(first.layout, { theme: room.theme, showGrid: false, label: room.name + '布置示意' }) + '</div>'
    + '</section>';
}

function templateCard(t, state) {
  const checked = state.choice === 'template:' + t.id ? ' checked' : '';
  return '<article class="card template-card" data-template-card="' + t.id + '">'
    + '<div class="template-card__visual">' + renderLayoutSvg(t.layout, { theme: t.room_theme || 'forest', showGrid: false, label: t.name + '模板预览' }) + '</div>'
    + '<div class="template-card__body">'
    + '<h3 class="template-card__name">' + esc(t.name) + '</h3>'
    + '<p class="template-card__desc">' + esc(t.description || '商家已上架的包厢布局模板。') + '</p>'
    + '<div class="template-card__facts">'
    + '<span class="chip">' + icon('users', 13) + '适合 ' + esc(t.capacity) + ' 人</span>'
    + '<span class="chip">' + esc(t.table_count) + ' 桌 · ' + esc(t.chair_count) + ' 椅</span>'
    + '</div>'
    + '<div class="template-card__actions">'
    + '<label class="chip chip--brand" style="cursor:pointer;"><input type="radio" name="room-choice" value="template:' + t.id + '"' + checked + '> 选择此模板</label>'
    + '<button type="button" class="btn btn--soft btn--sm" data-template-preview="' + t.id + '">' + icon('eye', 16) + '查看大图</button>'
    + '<button type="button" class="btn btn--ghost btn--sm" data-template-customize="' + t.id + '">' + icon('edit', 15) + '以此为底稿定制</button>'
    + '</div></div></article>';
}

function customOption(state) {
  const checked = state.choice === 'custom' ? ' checked' : '';
  let options = '<option value="blank"' + (state.customBase === 'blank' ? ' selected' : '') + '>空白画布</option>';
  if (state.savedCustomLayout) options += '<option value="saved"' + (state.customBase === 'saved' ? ' selected' : '') + '>当前预约保存的布局</option>';
  state.templates.forEach((t) => {
    const value = 'template:' + t.id;
    options += '<option value="' + value + '"' + (state.customBase === value ? ' selected' : '') + '>模板「' + esc(t.name) + '」的副本</option>';
  });
  return '<div class="custom-option" id="room-custom-option">'
    + '<span class="custom-option__icon">' + icon('edit', 22) + '</span>'
    + '<div style="flex:1;min-width:210px;"><h3>自行定制布局</h3>'
    + '<p>从空白画布开始，或复制一份已上架模板作为底稿；进入编辑器后可自由增删、拖动、旋转桌椅。</p>'
    + '<div class="field mt-1"><label for="room-custom-base">定制起点</label><select id="room-custom-base" class="input input--sm" data-custom-base>' + options + '</select></div></div>'
    + '<label class="chip chip--brand" style="cursor:pointer;"><input type="radio" name="room-choice" value="custom"' + checked + '> 自行定制</label>'
    + '</div>';
}

function stepOneHtml(room, state) {
  const slots = timeSlots(room.open_time, room.close_time);
  const endSlots = slots.filter((t) => t > state.start);
  const firstTemplate = state.templates[0] || null;
  const customHtml = customOption(state);
  return '<div class="booking-shell"><div class="booking-main">'
    + '<section class="card card--pad"><div class="section-title-sm">' + icon('calendar', 19) + ' 1 · 选择日期与时段</div>'
    + '<div class="form-grid form-grid--3 mt-2">'
    + '<div class="field"><label for="room-date">日期</label><input type="date" class="input" id="room-date" min="' + beijingToday(0) + '" value="' + esc(state.date) + '"></div>'
    + '<div class="field"><label for="room-start">开场时间</label><select class="input" id="room-start">' + optionList(slots, state.start) + '</select></div>'
    + '<div class="field"><label for="room-end">结束时间</label><select class="input" id="room-end">' + optionList(endSlots, state.end) + '</select></div>'
    + '<div class="field"><label for="room-party">预计人数</label><input type="number" class="input" id="room-party" min="1" max="' + room.capacity + '" step="1" value="' + esc(state.party) + '"><span class="help-text">本包厢最多 ' + esc(room.capacity) + ' 人</span></div>'
    + '</div><div id="room-step1-feedback" class="mt-2"></div></section>'
    + '<section class="section"><div class="section__head"><div><div class="eyebrow">LAYOUT</div><h2 class="section__title">2 · 选择模板，或自行定制</h2>'
    + '<p class="section__lead">已上架模板由管理员审核。选择模板后会以只读快照提交；也可以在模板副本或空白画布上自由布置。</p></div></div>'
    + (state.templates.length ? '<div class="template-grid">' + state.templates.map((t) => templateCard(t, state)).join('') + '</div>' : '<div class="notice-box notice-box--info">' + icon('info', 20) + '<div><strong>这间包厢暂时没有已上架模板</strong><p>你仍然可以自行定制一份布局后提交预约。</p></div></div>')
    + '<div class="mt-2">' + customHtml + '</div></section>'
    + (firstTemplate ? '' : '')
    + '</div>'
    + '<aside class="booking-summary"><div class="summary-card">'
    + '<div class="summary-title">' + icon('clipboard', 18) + ' 预约摘要</div>'
    + '<div class="summary-grid">'
    + '<span class="muted">包厢</span><strong>' + esc(room.name) + '</strong>'
    + '<span class="muted">日期</span><strong id="room-sum-date">' + esc(fmtDate(state.date)) + '</strong>'
    + '<span class="muted">时段</span><strong id="room-sum-time">' + esc(state.start + '–' + state.end) + '</strong>'
    + '<span class="muted">人数</span><strong id="room-sum-party">' + esc(state.party) + ' 人</strong>'
    + '<span class="muted">布置方式</span><strong id="room-sum-choice">' + esc(choiceSummary(state)) + '</strong>'
    + '</div>'
    + '<div class="summary-actions"><button type="button" class="btn btn--primary btn--lg btn--block" data-room-next>' + (isTemplateChoice(state) ? '下一步：确认模板布局' : '下一步：进入布局编辑器') + ' ' + icon('arrowRight', 18) + '</button>'
    + '<a href="#/rooms" class="btn btn--ghost btn--block">' + icon('arrowLeft', 17) + '返回包厢列表</a></div>'
    + '<p class="help-text">提交后由商家确认；如时段已被占用，后端会拒绝并说明原因。</p>'
    + '</div></aside></div>';
}

function stepTwoTemplateHtml(room, state, template) {
  const counts = countLayout(template.layout);
  return '<div class="booking-shell"><div class="booking-main">'
    + '<section class="card card--pad"><div class="section__head"><div><div class="eyebrow">TEMPLATE SNAPSHOT</div><h2 class="section__title">' + esc(template.name) + '</h2>'
    + '<p class="section__lead">' + esc(template.description || '商家提供的已上架模板。') + '</p></div>' + '<span class="badge badge--success">已上架模板</span></div>'
    + '<div class="template-preview-large">' + renderLayoutSvg(template.layout, { theme: room.theme, showGrid: true, label: template.name + '布局预览' }) + '</div>'
    + '<div class="row mt-2"><span class="chip">' + icon('users', 14) + '模板适合 ' + esc(template.capacity) + ' 人</span><span class="chip">' + icon('table', 14) + esc(counts.tables) + ' 张桌</span><span class="chip">' + icon('chair', 14) + esc(counts.chairs) + ' 把椅</span></div>'
    + '<div class="notice-box notice-box--info mt-2">' + icon('info', 20) + '<div><strong>使用模板的预约会保存一份布局快照</strong><p>提交后商家看到的就是这份布局。想调整桌椅？点击“以这个模板为底稿定制”即可进入可编辑副本。</p></div></div>'
    + '</section>'
    + '<section class="card card--pad mt-2"><label class="field" for="room-note"><span>给商家的备注（可选）</span></label><textarea id="room-note" class="input" rows="3" maxlength="500" placeholder="例如：需要布置投影、庆祝活动等（不承诺一定满足）。">' + esc(state.note) + '</textarea></section>'
    + '<div id="room-step2-feedback" class="mt-2"></div>'
    + '</div>'
    + '<aside class="booking-summary"><div class="summary-card">'
    + '<div class="summary-title">' + icon('clipboard', 18) + ' 预约摘要</div>'
    + '<div class="summary-grid"><span class="muted">包厢</span><strong>' + esc(room.name) + '</strong><span class="muted">日期</span><strong>' + esc(fmtDate(state.date)) + '</strong><span class="muted">时段</span><strong>' + esc(state.start + '–' + state.end) + '</strong><span class="muted">人数</span><strong>' + esc(state.party) + ' 人</strong><span class="muted">布置方式</span><strong>模板 · ' + esc(template.name) + '</strong><span class="muted">桌椅</span><strong>' + esc(counts.tables) + ' 桌 · ' + esc(counts.chairs) + ' 椅</strong></div>'
    + '<div class="summary-actions"><button type="button" class="btn btn--primary btn--lg btn--block" data-submit-room>' + icon('check', 18) + '提交包厢预约</button>'
    + '<button type="button" class="btn btn--soft btn--block" data-save-room-draft>保存为草稿</button>'
    + '<button type="button" class="btn btn--ghost btn--block" data-customize-current>' + icon('edit', 16) + '以这个模板为底稿定制</button>'
    + '<button type="button" class="btn btn--ghost btn--block" data-room-back>' + icon('arrowLeft', 17) + '返回上一步</button></div>'
    + '<p class="help-text">确认前不会占用包厢。提交后状态为“待商家确认”。</p>'
    + '</div></aside></div>';
}

function stepTwoCustomHtml(room, state) {
  return '<div class="booking-shell"><div class="booking-main">'
    + '<div class="row row--between mb-2"><div><div class="eyebrow">CUSTOM LAYOUT</div><h2 class="section__title">定制「' + esc(room.name) + '」的布局</h2><p class="section__lead">底稿：' + esc(customBaseLabel(state)) + '。从工具栏添加桌椅，拖动移动，拖橙色手柄旋转；重叠会高亮，严重重叠或越界不能提交。</p></div></div>'
    + '<section class="editor-panel"><div class="editor-panel__head"><div><div class="section-title-sm">布局画布</div><div class="small muted">SVG 画布 · 10px 网格吸附 · 场地 ' + esc(room.width) + ' × ' + esc(room.height) + '</div></div>'
    + '<div class="row"><span class="chip" data-room-table-count>0 张桌</span><span class="chip" data-room-chair-count>0 把椅</span></div></div>'
    + '<div id="room-editor-mount"></div></section>'
    + '<section class="card card--pad mt-2"><label class="field" for="room-note"><span>给商家的备注（可选）</span></label><textarea id="room-note" class="input" rows="3" maxlength="500" placeholder="例如：希望留出投影区、需要靠墙的椅子等。">' + esc(state.note) + '</textarea></section>'
    + '<div id="room-step2-feedback" class="mt-2"></div>'
    + '</div>'
    + '<aside class="booking-summary"><div class="summary-card">'
    + '<div class="summary-title">' + icon('clipboard', 18) + ' 预约摘要</div>'
    + '<div class="summary-grid"><span class="muted">包厢</span><strong>' + esc(room.name) + '</strong><span class="muted">日期</span><strong>' + esc(fmtDate(state.date)) + '</strong><span class="muted">时段</span><strong>' + esc(state.start + '–' + state.end) + '</strong><span class="muted">人数</span><strong>' + esc(state.party) + ' 人</strong><span class="muted">布置方式</span><strong>自行定制</strong></div>'
    + '<ul class="checklist mt-2" data-room-checklist>'
    + '<li data-room-check-bounds class="is-ok">' + icon('check', 16) + ' 没有元素超出场地边界</li>'
    + '<li data-room-check-overlap class="is-ok">' + icon('check', 16) + ' 没有严重重叠</li>'
    + '<li data-room-check-count class="is-ok">' + icon('table', 16) + ' 已放置 0 张桌、0 把椅</li>'
    + '</ul>'
    + '<div class="summary-actions"><button type="button" class="btn btn--primary btn--lg btn--block" data-submit-room>' + icon('check', 18) + '提交包厢预约</button>'
    + '<button type="button" class="btn btn--soft btn--block" data-save-room-draft>保存为草稿</button>'
    + '<button type="button" class="btn btn--ghost btn--block" data-room-back>' + icon('arrowLeft', 17) + '返回上一步</button></div>'
    + '<p class="help-text">提交后商家会看到这份定制布局的快照，并会检查该包厢时段是否冲突。</p>'
    + '</div></aside></div>';
}

export async function renderRoomsPage(ctx) {
  ctx.setTitle('主题包厢');
  ctx.app.innerHTML = '<div class="page">' + loadingBlock('正在打开主题包厢…') + '</div>';
  let rooms;
  try {
    rooms = await api('/api/rooms');
  } catch (err) {
    if (!ctx.isCurrent()) return;
    ctx.app.innerHTML = '<div class="page">' + emptyState({ iconName: 'alert', title: '包厢列表没有加载出来', text: err.message || '请稍后再试', action: '<button type="button" class="btn btn--primary" data-retry-rooms>' + icon('refresh', 17) + '重新加载</button>' }) + '</div>';
    ctx.app.querySelector('[data-retry-rooms]')?.addEventListener('click', () => renderRoomsPage(ctx));
    return;
  }
  if (!ctx.isCurrent()) return;
  const activeRooms = rooms.filter((room) => room.is_active);
  const templatesPerRoom = await Promise.all(activeRooms.map((room) => api('/api/rooms/' + room.id + '/templates').catch(() => [])));
  if (!ctx.isCurrent()) return;
  const cards = activeRooms.map((room, index) => {
    const templates = templatesPerRoom[index] || [];
    const first = templates[0] || null;
    const visual = first && first.layout
      ? renderLayoutSvg(first.layout, { theme: room.theme, showGrid: false, label: room.name + '模板预览' })
      : '<div style="padding:34px 8px;color:var(--ink-faint);font-size:12px;text-align:center;">商家还没有发布模板，可自行定制布局</div>';
    return '<article class="card card--interactive room-card">'
      + '<div class="room-card__visual theme-' + esc(room.theme) + '">' + visual + '</div>'
      + '<div class="room-card__body"><div class="room-card__title-row"><h3 class="room-card__title">' + esc(room.name) + '</h3><span class="chip chip--brand">' + icon('users', 13) + '可坐 ' + esc(room.capacity) + ' 人</span></div>'
      + '<p class="room-card__desc">' + esc(room.description || '一间等待你们开局的专属包厢。') + '</p>'
      + '<div class="room-card__meta"><span class="chip">' + icon('clock', 13) + esc(room.open_time) + '–' + esc(room.close_time) + '</span><span class="chip">' + icon('layout', 13) + '可坐 ' + esc(room.capacity) + ' 人 · ' + esc(room.width) + '×' + esc(room.height) + '</span></div>'
      + '<div class="room-card__foot"><span class="room-card__price">' + esc(formatPrice(room.price)) + '<small> · 按场预约</small></span>'
      + '<a class="btn btn--primary btn--sm" href="#/rooms/' + room.id + '">查看模板并预约 ' + icon('arrowRight', 17) + '</a></div></div></article>';
  }).join('');
  ctx.app.innerHTML = '<div class="page">'
    + pageHeading({ eyebrow: 'ROOMS', title: '挑一间包厢，把布局也安排好', lead: '每间包厢都有商家提交、管理员审核上架的布置模板；选一个喜欢的模板，也可以复制为底稿或从空白开始自行定制。', actions: '<a class="btn btn--ghost" href="#/hall">' + icon('layout', 17) + '去大厅提交摆放偏好</a><a class="btn btn--soft" href="#/reservations">' + icon('list', 17) + '我的预约</a>' })
    + (activeRooms.length ? '<div class="room-grid">' + cards + '</div>' : emptyState({ iconName: 'door', title: '暂时没有开放的包厢', text: '商家上线包厢后会显示在这里。' }))
    + '<div class="notice-box notice-box--info mt-3">' + icon('info', 20) + '<div><strong>包厢按整间计时，同一包厢同一时段只能有一个占用预约</strong><p>提交时后端会再次检查时间冲突；被拒绝冲突不会产生重复占用。你也可以在“我的预约”中查看每次提交的布局快照。</p></div></div>'
    + '</div>';
}

export async function renderRoomDetailPage(ctx) {
  ctx.setTitle('包厢预约');
  ctx.app.innerHTML = '<div class="page">' + loadingBlock('正在准备包厢预约…') + '</div>';
  const roomId = Number(ctx.params.id);
  let room, templates;
  try {
    [room, templates] = await Promise.all([api('/api/rooms/' + roomId), api('/api/rooms/' + roomId + '/templates')]);
  } catch (err) {
    if (!ctx.isCurrent()) return;
    ctx.app.innerHTML = '<div class="page">' + emptyState({ iconName: 'door', title: '没有找到这间包厢', text: err.message || '它可能已下架。', action: '<a class="btn btn--primary" href="#/rooms">' + icon('arrowLeft', 17) + '返回包厢列表</a>' }) + '</div>';
    return;
  }
  if (!ctx.isCurrent()) return;

  const editIdRaw = ctx.query.get('edit');
  const editId = editIdRaw ? Number(editIdRaw) : null;
  let editReservation = null;
  let editWarning = '';
  if (editId) {
    try {
      editReservation = await api('/api/reservations/' + editId);
      if (!ctx.isCurrent()) return;
      const editable = editReservation.status === 'draft' || editReservation.status === 'needs_adjust';
      if (editReservation.area_type !== 'room' || editReservation.room_id !== roomId || !editable) {
        editWarning = '这条预约当前不可修改：只有本包厢的草稿或“需调整”预约可以编辑。';
        editReservation = null;
      }
    } catch (err) {
      if (!ctx.isCurrent()) return;
      editWarning = err.message || '无法读取要修改的预约。';
    }
  }

  const range = defaultRange(room);
  const state = {
    room, templates,
    date: beijingToday(1), start: range.start, end: range.end,
    party: Math.min(4, room.capacity), note: '', choice: '',
    customBase: 'blank', savedCustomLayout: null, draftCustomLayout: null,
    step: 1, editor: null, editId: editReservation ? editReservation.id : null,
    editWarning, submitting: false
  };

  if (editReservation) {
    state.date = toInputDate(editReservation.start_time);
    state.start = toInputTime(editReservation.start_time);
    state.end = toInputTime(editReservation.end_time);
    state.party = editReservation.party_size;
    state.note = editReservation.note || '';
    const editTemplate = editReservation.template_id ? findTemplate(templates, editReservation.template_id) : null;
    if (editTemplate) {
      state.choice = 'template:' + editTemplate.id;
    } else {
      state.choice = 'custom';
      state.customBase = 'saved';
      state.savedCustomLayout = deepClone(editReservation.layout || editReservation.layout_json);
    }
  } else if (templates.length) {
    state.choice = 'template:' + templates[0].id;
  } else {
    state.choice = 'custom';
  }

  const heroHtml = roomHero(room, templates);
  const editNotice = editReservation
    ? '<div class="notice-box notice-box--wait" style="margin-bottom:16px;">' + icon('edit', 20) + '<div><strong>正在修改预约 #' + esc(editReservation.id) + '</strong><p>修改后提交会重新进入“待商家确认”。</p></div></div>'
    : editWarning ? '<div class="notice-box notice-box--danger" style="margin-bottom:16px;">' + icon('alert', 20) + '<div><strong>未进入编辑模式</strong><p>' + esc(editWarning) + '</p></div></div>' : '';

  function selectedTemplate() {
    if (!isTemplateChoice(state)) return null;
    return findTemplate(templates, templateIdFromChoice(state));
  }

  function buildCustomLayout() {
    if (state.draftCustomLayout) return deepClone(state.draftCustomLayout);
    if (state.customBase === 'saved' && state.savedCustomLayout) return deepClone(state.savedCustomLayout);
    if (typeof state.customBase === 'string' && state.customBase.startsWith('template:')) {
      const source = findTemplate(templates, Number(state.customBase.split(':')[1]));
      if (source && source.layout) {
        const copy = deepClone(source.layout);
        copy.width = room.width;
        copy.height = room.height;
        copy.items = (copy.items || []).map((item) => ({ ...item, origin: 'custom' }));
        return copy;
      }
    }
    return { width: room.width, height: room.height, items: [] };
  }

  function destroyEditor() {
    if (state.editor) {
      state.editor.destroy();
      state.editor = null;
    }
  }

  function paint() {
    destroyEditor();
    let contentHtml = '';
    if (state.step === 1) contentHtml = stepOneHtml(room, state);
    else if (isTemplateChoice(state)) {
      const t = selectedTemplate();
      contentHtml = t ? stepTwoTemplateHtml(room, state, t) : stepOneHtml(room, state);
    } else contentHtml = stepTwoCustomHtml(room, state);
    ctx.app.innerHTML = '<div class="page">' + heroHtml + editNotice + contentHtml + '</div>';
    if (state.step === 1) bindStepOne(); else bindStepTwo();
  }

  function refreshSummary() {
    const dateEl = document.getElementById('room-sum-date');
    if (dateEl) dateEl.textContent = fmtDate(state.date);
    const timeEl = document.getElementById('room-sum-time');
    if (timeEl) timeEl.textContent = state.start + '–' + state.end;
    const partyEl = document.getElementById('room-sum-party');
    if (partyEl) partyEl.textContent = String(state.party) + ' 人';
    const choiceEl = document.getElementById('room-sum-choice');
    if (choiceEl) choiceEl.textContent = choiceSummary(state);
    const nextBtn = document.querySelector('[data-room-next]');
    if (nextBtn) nextBtn.innerHTML = (isTemplateChoice(state) ? '下一步：确认模板布局' : '下一步：进入布局编辑器') + ' ' + icon('arrowRight', 18);
  }

  function showStepOneFeedback(message) {
    const host = document.getElementById('room-step1-feedback');
    if (host) host.innerHTML = inlineError(message);
  }

  function syncChoiceInputs() {
    document.querySelectorAll('input[name="room-choice"]').forEach((input) => { input.checked = input.value === state.choice; });
    const baseSelect = document.getElementById('room-custom-base');
    if (baseSelect) baseSelect.value = state.customBase;
    refreshSummary();
  }

  function setCustomBase(value) {
    state.customBase = value;
    state.draftCustomLayout = null;
    state.choice = 'custom';
    syncChoiceInputs();
  }

  function openTemplatePreview(template) {
    const counts = countLayout(template.layout);
    const modal = openModal({
      title: template.name,
      size: 'lg',
      body: '<div class="template-preview-large">' + renderLayoutSvg(template.layout, { theme: room.theme, showGrid: true, label: template.name + '大图预览' }) + '</div>'
        + '<p class="muted">' + esc(template.description || '商家已上架的布局模板。') + '</p>'
        + '<div class="row mt-2"><span class="chip">' + icon('users', 14) + '适合 ' + esc(template.capacity) + ' 人</span><span class="chip">' + icon('table', 14) + esc(counts.tables) + ' 张桌</span><span class="chip">' + icon('chair', 14) + esc(counts.chairs) + ' 把椅</span></div>',
      footer: '<button type="button" class="btn btn--ghost" data-preview-customize>' + icon('edit', 16) + '以此为底稿定制</button><button type="button" class="btn btn--primary" data-preview-choose>' + icon('check', 17) + '使用此模板</button>',
      onMount(dialog, close) {
        dialog.querySelector('[data-preview-choose]')?.addEventListener('click', () => {
          state.choice = 'template:' + template.id;
          syncChoiceInputs();
          close();
        });
        dialog.querySelector('[data-preview-customize]')?.addEventListener('click', () => {
          state.customBase = 'template:' + template.id;
          state.draftCustomLayout = null;
          state.choice = 'custom';
          syncChoiceInputs();
          close();
          goNext();
        });
      }
    });
    return modal;
  }

  function bindStepOne() {
    const dateEl = document.getElementById('room-date');
    const startEl = document.getElementById('room-start');
    const endEl = document.getElementById('room-end');
    const partyEl = document.getElementById('room-party');
    const baseSelect = document.getElementById('room-custom-base');
    if (!dateEl || !startEl || !endEl || !partyEl) return;

    dateEl.addEventListener('change', () => { state.date = dateEl.value; refreshSummary(); });
    partyEl.addEventListener('input', () => { state.party = partyEl.value; refreshSummary(); });
    startEl.addEventListener('change', () => {
      state.start = startEl.value;
      const slots = timeSlots(room.open_time, room.close_time).filter((t) => t > state.start);
      if (!slots.includes(state.end)) state.end = slots[0] || '';
      endEl.innerHTML = optionList(slots, state.end);
      refreshSummary();
    });
    endEl.addEventListener('change', () => { state.end = endEl.value; refreshSummary(); });
    document.querySelectorAll('input[name="room-choice"]').forEach((input) => input.addEventListener('change', () => {
      state.choice = input.value;
      if (isTemplateChoice(state)) state.choice = 'template:' + input.value.split(':')[1];
      refreshSummary();
    }));
    if (baseSelect) baseSelect.addEventListener('change', () => setCustomBase(baseSelect.value));
    ctx.app.querySelectorAll('[data-template-preview]').forEach((button) => button.addEventListener('click', () => {
      const t = findTemplate(templates, Number(button.dataset.templatePreview));
      if (t) openTemplatePreview(t);
    }));
    ctx.app.querySelectorAll('[data-template-customize]').forEach((button) => button.addEventListener('click', () => {
      state.customBase = 'template:' + button.dataset.templateCustomize;
      state.draftCustomLayout = null;
      state.choice = 'custom';
      syncChoiceInputs();
      goNext();
    }));
    ctx.app.querySelector('[data-room-next]')?.addEventListener('click', goNext);
  }

  function goNext() {
    const dateEl = document.getElementById('room-date');
    const startEl = document.getElementById('room-start');
    const endEl = document.getElementById('room-end');
    const partyEl = document.getElementById('room-party');
    if (dateEl) state.date = dateEl.value || state.date;
    if (startEl) state.start = startEl.value || state.start;
    if (endEl) state.end = endEl.value || state.end;
    if (partyEl) state.party = partyEl.value || state.party;
    document.querySelectorAll('input[name="room-choice"]:checked').forEach((input) => { state.choice = input.value; });
    const baseSelect = document.getElementById('room-custom-base');
    if (baseSelect && state.choice === 'custom') state.customBase = baseSelect.value;
    if (!state.date || !state.start || !state.end) { showStepOneFeedback('请选择完整的预约日期与起止时间。'); return; }
    if (state.end <= state.start) { showStepOneFeedback('结束时间必须晚于开始时间，请重新选择时段。'); return; }
    if (dateTimeInPast(state.date, state.start)) { showStepOneFeedback('预约开始时间必须晚于当前时间，请选择更晚的时段或日期。'); return; }
    const party = Number(state.party);
    if (!Number.isInteger(party) || party < 1 || party > room.capacity) { showStepOneFeedback('预约人数须为 1–' + room.capacity + ' 之间的整数。'); return; }
    state.party = party;
    if (isTemplateChoice(state)) {
      const t = selectedTemplate();
      if (!t) { showStepOneFeedback('所选模板已不可用，请刷新页面后重新选择。'); return; }
    }
    state.step = 2;
    paint();
  }

  function bindStepTwo() {
    const noteEl = document.getElementById('room-note');
    if (noteEl) noteEl.addEventListener('input', () => { state.note = noteEl.value; });
    document.querySelectorAll('[data-room-back]').forEach((button) => button.addEventListener('click', () => {
      if (noteEl) state.note = noteEl.value;
      state.step = 1;
      paint();
    }));
    document.querySelectorAll('[data-submit-room]').forEach((button) => button.addEventListener('click', () => submitReservation(false, button)));
    document.querySelectorAll('[data-save-room-draft]').forEach((button) => button.addEventListener('click', () => submitReservation(true, button)));
    ctx.app.querySelector('[data-customize-current]')?.addEventListener('click', () => {
      if (noteEl) state.note = noteEl.value;
      const template = selectedTemplate();
      if (!template) return;
      state.customBase = 'template:' + template.id;
      state.draftCustomLayout = null;
      state.choice = 'custom';
      paint();
    });
    if (!isTemplateChoice(state)) setupCustomEditor();
  }

  function updateCustomValidation() {
    if (!state.editor) return;
    const s = state.editor.getState();
    state.draftCustomLayout = deepClone(s.layout);
    const { tables, chairs } = s.counts;
    const oob = s.analysis.outOfBounds.length;
    const severe = s.analysis.severeOverlaps.length;
    const overlaps = s.analysis.overlaps.length;
    const tableChip = ctx.app.querySelector('[data-room-table-count]');
    if (tableChip) tableChip.textContent = tables + ' 张桌';
    const chairChip = ctx.app.querySelector('[data-room-chair-count]');
    if (chairChip) chairChip.textContent = chairs + ' 把椅';
    const boundsEl = ctx.app.querySelector('[data-room-check-bounds]');
    if (boundsEl) { boundsEl.className = oob ? 'is-bad' : 'is-ok'; boundsEl.innerHTML = icon(oob ? 'alert' : 'check', 16) + ' ' + (oob ? oob + ' 个元素超出场地边界' : '全部元素都在场地边界内'); }
    const overlapEl = ctx.app.querySelector('[data-room-check-overlap]');
    if (overlapEl) { overlapEl.className = severe ? 'is-bad' : overlaps ? 'is-warn' : 'is-ok'; overlapEl.innerHTML = icon(severe || overlaps ? 'alert' : 'check', 16) + ' ' + (severe ? severe + ' 组严重重叠（≥50%）无法提交' : overlaps ? overlaps + ' 组轻微重叠可保留' : '没有严重重叠'); }
    const countEl = ctx.app.querySelector('[data-room-check-count]');
    if (countEl) { countEl.className = tables + chairs === 0 ? 'is-warn' : 'is-ok'; countEl.innerHTML = icon('table', 16) + ' 已放置 ' + tables + ' 张桌、' + chairs + ' 把椅' + (tables + chairs === 0 ? '（建议至少放一张桌椅）' : ''); }
    const submitBtn = ctx.app.querySelector('[data-submit-room]');
    if (submitBtn) submitBtn.disabled = Boolean(oob || severe || state.submitting);
    const draftBtn = ctx.app.querySelector('[data-save-room-draft]');
    if (draftBtn) draftBtn.disabled = Boolean(oob || state.submitting);
  }

  function setupCustomEditor() {
    const mount = document.getElementById('room-editor-mount');
    if (!mount) return;
    state.editor = new LayoutEditor(mount, {
      layout: buildCustomLayout(), width: room.width, height: room.height, grid: 10,
      theme: room.theme, preserveBaseDeletes: false, newOrigin: 'custom', maxItems: 120,
      ariaLabel: room.name + '定制布局编辑画布',
      onChange: () => updateCustomValidation(),
      onNotice: (message, tone) => toast(message, tone || 'info')
    });
    updateCustomValidation();
  }

  async function submitReservation(saveDraft, button) {
    if (state.submitting) return;
    const noteEl = document.getElementById('room-note');
    if (noteEl) state.note = noteEl.value;
    const feedback = document.getElementById('room-step2-feedback');
    const fail = (message) => { if (feedback) feedback.innerHTML = inlineError(message); };
    if (feedback) feedback.innerHTML = '';
    if (!saveDraft && dateTimeInPast(state.date, state.start)) { fail('预约开始时间已过去，请返回上一步重新选择时段。'); return; }
    const template = isTemplateChoice(state) ? selectedTemplate() : null;
    if (isTemplateChoice(state) && !template) { fail('所选模板已不可用，请返回上一步重新选择。'); return; }
    let layout = null;
    if (!template) {
      if (!state.editor) { fail('布局编辑器还没有准备好，请返回上一步重试。'); return; }
      const editorState = state.editor.getState();
      state.draftCustomLayout = deepClone(editorState.layout);
      if (editorState.analysis.outOfBounds.length) { fail('布局有元素超出场地边界，请把它们拖回画布内再提交。'); return; }
      if (!saveDraft && editorState.analysis.severeOverlaps.length) { fail('布局中有严重重叠（重叠面积 ≥ 50%），请移开桌椅后再提交，或先保存为草稿。'); return; }
      layout = editorState.layout;
    } else {
      layout = deepClone(template.layout);
    }
    const body = {
      start_time: isoFromInputs(state.date, state.start), end_time: isoFromInputs(state.date, state.end),
      party_size: Number(state.party), note: state.note.trim(), save_as_draft: Boolean(saveDraft),
      template_id: template ? template.id : null, layout
    };
    state.submitting = true;
    setButtonBusy(button, true);
    const allButtons = ctx.app.querySelectorAll('[data-submit-room], [data-save-room-draft]');
    allButtons.forEach((b) => { if (b !== button) b.disabled = true; });
    try {
      let saved;
      if (state.editId) saved = await api('/api/reservations/' + state.editId, { method: 'PATCH', body });
      else saved = await api('/api/reservations', { method: 'POST', body: { ...body, area_type: 'room', room_id: room.id } });
      if (!ctx.isCurrent()) return;
      toast(saveDraft ? '包厢预约草稿已保存。' : '包厢预约已提交，等待商家确认。', 'success');
      ctx.navigate('/reservations/' + saved.id);
    } catch (err) {
      if (!ctx.isCurrent()) return;
      state.submitting = false;
      setButtonBusy(button, false);
      if (err.code === 'room_time_conflict') {
        fail(err.message || '包厢时间冲突：所选时间段已被预约，请更换时间或选择其他包厢。');
        toast('包厢时间冲突，请更换时段。', 'error');
      } else {
        fail(err.message || '提交失败，请稍后重试。');
      }
      if (!isTemplateChoice(state)) updateCustomValidation();
      else allButtons.forEach((b) => { b.disabled = false; });
    }
  }

  ctx.onCleanup(() => destroyEditor());
  paint();
}
