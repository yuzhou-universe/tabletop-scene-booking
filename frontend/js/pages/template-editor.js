import { api } from '../api.js';
import { icon } from '../icons.js';
import { esc, loadingBlock, pageHeading, statusBadge, toast, setButtonBusy, inlineError, noticeBox, emptyState, confirmDialog } from '../ui.js';
import { LayoutEditor } from '../editor.js';
import { deepClone } from '../layout.js';

const EDITABLE = ['draft', 'rejected'];

export async function renderTemplateEditorPage(ctx) {
  const templateId = ctx.params.id ? Number(ctx.params.id) : null;
  ctx.setTitle(templateId ? '编辑包厢模板' : '新建包厢模板');
  ctx.app.innerHTML = '<div class="page">' + loadingBlock('正在准备模板编辑器…') + '</div>';

  let rooms = [], templates = [];
  try {
    [rooms, templates] = await Promise.all([api('/api/merchant/rooms'), api('/api/merchant/templates')]);
  } catch (err) {
    if (!ctx.isCurrent()) return;
    showProblem(ctx, '模板编辑器没有加载出来', err.message || '请稍后重试', '<button type="button" class="btn btn--primary" data-retry-template-editor>' + icon('refresh', 17) + '重新加载</button>');
    ctx.app.querySelector('[data-retry-template-editor]')?.addEventListener('click', () => renderTemplateEditorPage(ctx));
    return;
  }
  if (!ctx.isCurrent()) return;

  let template = templateId ? templates.find((t) => t.id === templateId) : null;
  if (templateId && !template) {
    showProblem(ctx, '找不到这个模板', '它可能已被删除，或地址中的编号不正确。', '<a class="btn btn--primary" href="#/merchant/templates">返回模板管理</a>');
    return;
  }
  if (template && !EDITABLE.includes(template.status)) {
    const locked = template.status === 'pending_review' ? '该模板正在等待管理员审核，暂时不能编辑。' : '该模板已经上架，不能直接修改；如需调整，请新建一份模板。';
    showProblem(ctx, '当前模板不可编辑', locked, '<a class="btn btn--primary" href="#/merchant/templates">返回模板管理</a>');
    return;
  }

  const activeRooms = rooms.filter((r) => r.is_active);
  const wantedRoomId = Number(ctx.query.get('room') || 0);
  let currentRoom = template
    ? rooms.find((r) => r.id === template.room_id)
    : (activeRooms.find((r) => r.id === wantedRoomId) || activeRooms[0] || null);
  if (!currentRoom) {
    showProblem(ctx, '还没有可用的包厢', '请先在“包厢管理”中新建一个启用中的包厢，再回来设计模板。', '<a class="btn btn--primary" href="#/merchant/rooms">去管理包厢</a><a class="btn btn--ghost" href="#/merchant/templates">返回模板管理</a>');
    return;
  }

  let editor = null;
  let state = null;
  let savedSnapshot = '';
  let actionError = '';
  let busy = false;

  const hasInitialLayout = Boolean(template && template.layout && Array.isArray(template.layout.items));
  const initialLayout = hasInitialLayout ? deepClone(template.layout) : { width: currentRoom.width, height: currentRoom.height, items: [] };

  const roomField = template
    ? '<div class="field"><span class="field__label">所属包厢</span><div class="input" style="display:flex;align-items:center;gap:8px;background:var(--soft,#f7f4ec);"><span>' + icon('door', 16) + '</span><span>' + esc(currentRoom.name) + ' · ' + esc(currentRoom.width) + ' × ' + esc(currentRoom.height) + '</span></div><p class="help-text">模板保存后不能改换包厢；如需换包厢，请新建模板。</p></div>'
    : '<label class="field"><span class="field__label">所属包厢</span><select class="input" id="tpl-room">' + activeRooms.map((r) => '<option value="' + r.id + '"' + (r.id === currentRoom.id ? ' selected' : '') + '>' + esc(r.name) + ' · ' + esc(r.width) + ' × ' + esc(r.height) + ' · 可容纳 ' + esc(r.capacity) + ' 人</option>').join('') + '</select></label>';

  ctx.app.innerHTML = '<div class="page page--wide">'
    + pageHeading({ eyebrow: 'ROOM TEMPLATE EDITOR', title: template ? '编辑包厢模板' : '新建包厢模板', lead: '在包厢尺寸内布置桌椅。保存为草稿后可稍后继续；提交审核后由管理员决定是否上架。审核通过前，游客看不到这份模板。', actions: '<a class="btn btn--ghost" href="#/merchant/templates">' + icon('arrowLeft', 17) + '返回模板管理</a>' })
    + (template && template.status === 'rejected' ? noticeBox('danger', '该模板上次被驳回', esc(template.review_note || '请按照审核意见调整后重新提交。')) : '')
    + '<div class="booking-shell"><div class="booking-main">'
    + '<section class="card card--pad"><div class="section-title-sm">模板信息</div><div class="form-grid">'
    + roomField
    + '<label class="field"><span class="field__label">模板名称</span><input class="input" id="tpl-name" type="text" maxlength="60" placeholder="例如：星轨圆桌 · 六人局" value="' + esc(template?.name || '') + '"></label>'
    + '<label class="field"><span class="field__label">容纳人数上限</span><input class="input" id="tpl-capacity" type="number" min="1" max="' + esc(currentRoom.capacity) + '" value="' + esc(template ? template.capacity : currentRoom.capacity) + '"><p class="help-text">不能超过包厢容量 ' + esc(currentRoom.capacity) + ' 人。</p></label>'
    + '<label class="field span-all"><span class="field__label">模板说明</span><textarea class="input" id="tpl-description" rows="3" maxlength="500" placeholder="适合什么类型的桌游、适合几人对局、有什么摆位特点…">' + esc(template?.description || '') + '</textarea></label>'
    + '</div></section>'
    + '<section class="section"><div class="section__head"><div><h2 class="section__title">桌椅布局</h2><p class="section__lead">拖动移动、拖旋转手柄旋转，10px 网格吸附；添加桌椅后请留意边界与重叠提示。</p></div></div>'
    + '<div id="tpl-editor-mount"></div></section>'
    + '</div><aside class="booking-summary"><div class="summary-card"><div class="summary-title">' + icon('clipboard', 18) + ' 模板核对</div><div id="tpl-summary-body"></div>'
    + '<div id="tpl-feedback" class="mt-2"></div>'
    + '<div class="summary-actions"><button type="button" class="btn btn--primary btn--lg btn--block" id="tpl-save">' + icon('check', 18) + '保存草稿</button><button type="button" class="btn btn--soft btn--block" id="tpl-save-submit">' + icon('shield', 17) + '保存并提交审核</button></div>'
    + '<p class="help-text">提交审核后模板进入“待审核”，审核期间不可编辑；被驳回可以修改后重新提交。</p></div></aside></div></div>';

  const mount = document.getElementById('tpl-editor-mount');
  const summaryBody = document.getElementById('tpl-summary-body');
  const feedback = document.getElementById('tpl-feedback');
  const saveBtn = document.getElementById('tpl-save');
  const submitBtn = document.getElementById('tpl-save-submit');
  const nameEl = document.getElementById('tpl-name');
  const capacityEl = document.getElementById('tpl-capacity');
  const descriptionEl = document.getElementById('tpl-description');
  const roomEl = document.getElementById('tpl-room');

  function createEditor(layout) {
    if (editor) { try { editor.destroy(); } catch (_) {} editor = null; }
    mount.innerHTML = '';
    editor = new LayoutEditor(mount, {
      layout, width: currentRoom.width, height: currentRoom.height, grid: 10, theme: currentRoom.theme || 'forest',
      preserveBaseDeletes: false, newOrigin: 'template', maxItems: 120,
      onChange(next) { state = next; paintSummary(); },
      onNotice(message, tone) { toast(message, tone || 'info'); }
    });
    state = editor.getState();
    savedSnapshot = JSON.stringify(state.layout);
    ctx.onCleanup(() => { if (editor) { try { editor.destroy(); } catch (_) {} editor = null; } });
  }

  function readForm() {
    const name = nameEl.value.trim();
    const capacityRaw = capacityEl.value.trim();
    const capacity = Number(capacityRaw);
    const description = descriptionEl.value.trim();
    let error = '';
    if (!currentRoom) error = '请选择一个所属包厢。';
    else if (name.length < 2 || name.length > 60) error = '模板名称需要 2–60 个字符。';
    else if (!/^\d+$/.test(capacityRaw) || !Number.isInteger(capacity) || capacity < 1 || capacity > 50) error = '容纳人数必须是 1–50 的整数。';
    else if (capacity > currentRoom.capacity) error = '模板容纳人数不能超过包厢容量（' + currentRoom.capacity + ' 人）。';
    else if (description.length > 500) error = '模板说明不能超过 500 个字符。';
    return { ok: !error, error, name, capacity, description, roomId: currentRoom.id };
  }

  function blockers() {
    const f = readForm();
    const st = state || (editor ? editor.getState() : null);
    if (!f.ok) return { draft: f.error, submit: f.error };
    if (!st) return { draft: '布局尚未准备好。', submit: '布局尚未准备好。' };
    if (st.analysis.outOfBounds.length) return { draft: '有 ' + st.analysis.outOfBounds.length + ' 个元素超出场地边界，请先把它们拖回场地内。', submit: '有元素超出场地边界。' };
    if (st.analysis.severeOverlaps.length) return { draft: '有 ' + st.analysis.severeOverlaps.length + ' 处严重重叠（重叠面积达到较小元素的一半），请错开后再保存。', submit: '有桌椅严重重叠，请错开后再提交。' };
    if (st.counts.tables < 1) return { draft: '', submit: '提交审核前至少需要放置 1 张桌子。' };
    if (st.counts.chairs < 1) return { draft: '', submit: '提交审核前至少需要放置 1 把椅子。' };
    return { draft: '', submit: '' };
  }

  function paintSummary() {
    if (!editor || !state) return;
    const f = readForm();
    const st = state;
    const oob = st.analysis.outOfBounds.length;
    const severe = st.analysis.severeOverlaps.length;
    const lightCount = st.analysis.overlaps.filter((o) => !o.severe).length;
    summaryBody.innerHTML = '<div class="summary-grid">'
      + '<div class="summary-row"><span>所属包厢</span><strong>' + esc(currentRoom.name) + '</strong></div>'
      + '<div class="summary-row"><span>画布尺寸</span><strong>' + esc(currentRoom.width) + ' × ' + esc(currentRoom.height) + '</strong></div>'
      + '<div class="summary-row"><span>桌子 / 椅子</span><strong>' + esc(st.counts.tables) + ' 张 / ' + esc(st.counts.chairs) + ' 把</strong></div>'
      + '<div class="summary-row"><span>元素总数</span><strong>' + esc(st.layout.items.length) + ' 个</strong></div>'
      + '</div>'
      + '<ul class="checklist mt-2">'
      + '<li class="' + (st.counts.tables >= 1 ? 'is-ok' : 'is-warn') + '">' + icon(st.counts.tables >= 1 ? 'check' : 'info', 15) + ' 至少 1 张桌子<span class="muted">（' + esc(st.counts.tables) + ' 张）</span></li>'
      + '<li class="' + (st.counts.chairs >= 1 ? 'is-ok' : 'is-warn') + '">' + icon(st.counts.chairs >= 1 ? 'check' : 'info', 15) + ' 至少 1 把椅子<span class="muted">（' + esc(st.counts.chairs) + ' 把）</span></li>'
      + '<li class="' + (oob ? 'is-bad' : 'is-ok') + '">' + icon(oob ? 'x' : 'check', 15) + (oob ? ' 有 ' + oob + ' 个元素超出场地边界' : ' 所有元素都在场地边界内') + '</li>'
      + '<li class="' + (severe ? 'is-bad' : 'is-ok') + '">' + icon(severe ? 'x' : 'check', 15) + (severe ? ' 有 ' + severe + ' 处严重重叠（会阻止保存）' : ' 没有严重重叠（重叠面积 ≥ 较小元素的 50%）') + '</li>'
      + (lightCount ? '<li class="is-warn">' + icon('alert', 15) + ' 有 ' + lightCount + ' 处轻微重叠，建议调整；提交审核可能被管理员要求修改</li>' : '')
      + '</ul>'
      + '<p class="help-text">拖动元素时会自动吸附 10px 网格；可点击元素后用工具栏或键盘微调。' + (st.selected ? '已选中元素，可继续拖动或旋转。' : '') + '</p>';

    const b = blockers();
    if (actionError) feedback.innerHTML = inlineError(actionError);
    else if (b.draft) feedback.innerHTML = inlineError(b.draft);
    else if (!f.ok) feedback.innerHTML = inlineError(f.error);
    else feedback.innerHTML = '';

    saveBtn.disabled = busy || Boolean(b.draft);
    submitBtn.disabled = busy || Boolean(b.submit);
  }

  async function save(submit) {
    if (busy) return;
    const f = readForm();
    const b = blockers();
    const reason = submit ? b.submit : b.draft;
    if (reason) { actionError = reason; paintSummary(); toast(reason, 'error', 6000); return; }
    if (submit) {
      const ok = await confirmDialog({ title: '提交模板给管理员审核？', message: '模板「' + esc(f.name) + '」保存后会进入“待审核”，审核期间不能编辑。管理员通过后，游客才能在包厢预约中选择它。', confirmLabel: '保存并提交审核', cancelLabel: '先不提交' });
      if (!ok || !ctx.isCurrent()) return;
    }
    const st = editor.getState();
    if (st.analysis.outOfBounds.length || st.analysis.severeOverlaps.length) { actionError = '布局需要先修正边界或严重重叠问题。'; paintSummary(); return; }
    busy = true; actionError = ''; paintSummary();
    const btn = submit ? submitBtn : saveBtn;
    setButtonBusy(btn, true);
    try {
      let saved;
      if (template) {
        saved = await api('/api/merchant/templates/' + template.id, { method: 'PUT', body: { name: f.name, description: f.description, capacity: f.capacity, layout: st.layout } });
      } else {
        saved = await api('/api/merchant/templates', { method: 'POST', body: { room_id: f.roomId, name: f.name, description: f.description, capacity: f.capacity, layout: st.layout } });
      }
      if (!ctx.isCurrent()) return;
      template = saved;
      if (submit) {
        await api('/api/merchant/templates/' + saved.id + '/submit', { method: 'POST' });
        if (!ctx.isCurrent()) return;
        toast('模板已提交给管理员审核。', 'success');
        ctx.navigate('/merchant/templates');
        return;
      }
      toast('模板草稿已保存。', 'success');
      if (!templateId) { ctx.navigate('/merchant/templates/' + saved.id + '/edit'); return; }
      savedSnapshot = JSON.stringify(st.layout);
      // 服务端保存后的 origin 均为 template，编辑器布局已经是同一形态。
      actionError = '';
      paintSummary();
    } catch (err) {
      if (!ctx.isCurrent()) return;
      actionError = err.message || '保存模板时发生错误，请稍后重试。';
      paintSummary();
      toast(actionError, 'error', 6000);
    } finally {
      busy = false;
      if (ctx.isCurrent()) { setButtonBusy(btn, false); paintSummary(); }
    }
  }

  [nameEl, capacityEl, descriptionEl].forEach((el) => el.addEventListener('input', () => { actionError = ''; paintSummary(); }));
  saveBtn.addEventListener('click', () => save(false));
  submitBtn.addEventListener('click', () => save(true));

  if (roomEl) {
    roomEl.addEventListener('change', async () => {
      const nextRoom = rooms.find((r) => r.id === Number(roomEl.value));
      if (!nextRoom || nextRoom.id === currentRoom.id) return;
      if (editor && JSON.stringify(editor.getState().layout) !== savedSnapshot) {
        const ok = await confirmDialog({ title: '切换包厢并清空当前布局？', message: '不同包厢的画布尺寸可能不同。切换后会得到一个全新的空白布局，当前尚未保存的修改将丢失。', confirmLabel: '切换包厢', cancelLabel: '留在此包厢', tone: 'danger' });
        if (!ok || !ctx.isCurrent()) { roomEl.value = String(currentRoom.id); return; }
      }
      currentRoom = nextRoom;
      capacityEl.max = String(nextRoom.capacity);
      capacityEl.value = String(nextRoom.capacity);
      createEditor({ width: nextRoom.width, height: nextRoom.height, items: [] });
      actionError = '';
      paintSummary();
    });
  }

  createEditor(initialLayout);
  paintSummary();
}

function showProblem(ctx, title, text, action) {
  ctx.app.innerHTML = '<div class="page page--narrow">' + emptyState({ iconName: 'alert', title, text, action }) + '</div>';
}
