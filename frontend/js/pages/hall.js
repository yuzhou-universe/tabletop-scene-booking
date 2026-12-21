import { api } from '../api.js';
import { icon } from '../icons.js';
import {
  pageHeading, loadingBlock, noticeBox, toast, esc, inlineError,
  beijingToday, fmtDateFull, fmtTimeRange, timeSlots, optionList,
  minutesFromTime, isoFromInputs, dateTimeInPast, setButtonBusy,
  emptyState, statusBadge
} from '../ui.js';
import { LayoutEditor } from '../editor.js';
import { deepClone, countLayout, analyzeLayout } from '../layout.js';

function tomorrow() {
  return beijingToday(1);
}

function defaultRange(open, close) {
  const slots = timeSlots(open, close);
  let index = slots.findIndex((t) => minutesFromTime(t) >= 18 * 60);
  if (index < 0 || index >= slots.length - 1) index = Math.max(0, slots.findIndex((t) => minutesFromTime(t) >= 14 * 60));
  if (index < 0 || index >= slots.length - 1) return { start: slots[0] || '', end: slots[slots.length - 1] || '' };
  return { start: slots[index], end: slots[Math.min(slots.length - 1, index + 4)] };
}

function makeWorkingLayout(base, saved) {
  const clean = deepClone(base || { width: 960, height: 620, items: [] });
  clean.items = Array.isArray(clean.items) ? clean.items : [];
  const baseItems = clean.items.map((item) => ({ ...item, origin: 'base' }));
  if (!saved || !Array.isArray(saved.items) || Number(saved.width) !== Number(clean.width) || Number(saved.height) !== Number(clean.height)) {
    return { width: Number(clean.width), height: Number(clean.height), items: baseItems };
  }
  const baseById = new Map(baseItems.map((item) => [item.id, item]));
  const seen = new Set();
  const items = [];
  for (const item of saved.items) {
    if (!item || seen.has(item.id)) continue;
    const baseline = baseById.get(item.id);
    if (baseline) {
      if (item.type !== baseline.type) continue;
      seen.add(item.id);
      items.push({ ...item, width: baseline.width, height: baseline.height, origin: 'base' });
    } else {
      seen.add(item.id);
      items.push({ ...item, origin: 'added' });
    }
  }
  for (const item of baseItems) {
    if (!seen.has(item.id)) items.push(item);
  }
  return { width: Number(clean.width), height: Number(clean.height), items };
}

export async function renderHallPage(ctx) {
  ctx.setTitle('大厅预约');
  ctx.app.innerHTML = '<div class="page page--wide">' + loadingBlock('正在准备大厅基准布局…') + '</div>';

  let hall;
  try {
    hall = await api('/api/hall/layout');
  } catch (error) {
    if (!ctx.isCurrent()) return;
    ctx.app.innerHTML = '<div class="page page--wide">' + pageHeading({ eyebrow: '大厅预约', title: '暂时无法打开大厅布局' }) + '<div class="card card--pad">' + emptyState({ iconName: 'alert', title: '没能加载大厅信息', text: error.message || '请稍后再试。', action: '<button type="button" class="btn btn--primary" data-retry-hall>' + icon('refresh', 17) + '重新加载</button>' }) + '</div></div>';
    ctx.app.querySelector('[data-retry-hall]')?.addEventListener('click', () => renderHallPage(ctx));
    return;
  }
  if (!ctx.isCurrent()) return;

  const slots = timeSlots(hall.open_time, hall.close_time);
  const range = defaultRange(hall.open_time, hall.close_time);
  const base = hall.base_layout || hall.layout;
  let editing = null;
  let savedLayout = null;
  let state = {
    step: 1,
    date: tomorrow(),
    start: range.start,
    end: range.end,
    party: 4,
    note: '',
    editId: null
  };

  const editId = Number(ctx.query.get('edit') || 0);
  if (Number.isInteger(editId) && editId > 0) {
    try {
      editing = await api('/api/reservations/' + editId);
    } catch (error) {
      if (!ctx.isCurrent()) return;
      ctx.app.innerHTML = '<div class="page page--wide">' + pageHeading({ eyebrow: '大厅预约', title: '无法打开这份预约' }) + '<div class="card card--pad">' + emptyState({ iconName: 'alert', title: '没有找到可以修改的大厅预约', text: error.message || '请从“我的预约”重新进入。', action: '<a class="btn btn--primary" href="#/reservations">' + icon('list', 17) + '返回我的预约</a>' }) + '</div></div>';
      return;
    }
    if (!ctx.isCurrent()) return;
    if (editing.area_type !== 'hall' || !['draft', 'needs_adjust'].includes(editing.status)) {
      ctx.app.innerHTML = '<div class="page page--wide">' + pageHeading({ eyebrow: '大厅预约', title: '这份预约当前不可修改' }) + '<div class="card card--pad">' + emptyState({ iconName: 'lock', title: '只有草稿或“需调整”的大厅预约可以重新编辑', text: '这份预约当前状态为“' + (editing.status || '未知') + '”。你可以查看详情，或重新发起一份大厅预约。', action: '<div class="btn-row" style="justify-content:center;"><a class="btn btn--primary" href="#/reservations/' + editing.id + '">查看预约详情</a><a class="btn btn--ghost" href="#/hall">新建大厅预约</a></div>' }) + '</div></div>';
      return;
    }
    savedLayout = editing.layout || editing.layout_json;
    state = {
      step: 2,
      date: String(editing.start_time || '').slice(0, 10),
      start: String(editing.start_time || '').slice(11, 16),
      end: String(editing.end_time || '').slice(11, 16),
      party: editing.party_size || 4,
      note: editing.note || '',
      editId: editing.id
    };
  }

  const working = makeWorkingLayout(base, savedLayout);
  let editor = null;
  let submitting = false;
  let uiState = { analysis: analyzeLayout(working, working.width, working.height), counts: countLayout(working) };

  const canSubmit = () => Boolean(state.date && state.start && state.end && minutesFromTime(state.end) > minutesFromTime(state.start) && !dateTimeInPast(state.date, state.start));
  const stockState = () => {
    const counts = uiState.counts;
    const overTables = counts.tables > hall.hall_table_stock;
    const overChairs = counts.chairs > hall.hall_chair_stock;
    const hasOut = (uiState.analysis.outOfBounds || []).length > 0;
    const severe = (uiState.analysis.severeOverlaps || []).length;
    const overlaps = (uiState.analysis.overlaps || []).length;
    return { counts, overTables, overChairs, hasOut, severe, overlaps, blocking: hasOut || severe > 0 || overTables || overChairs };
  };

  const venueNote = '营业时间 ' + esc(hall.open_time) + '–' + esc(hall.close_time) + '。提交后由商家确认，确认后会生成工作人员摆放单；轻量重叠只提醒，严重重叠（重叠面积 ≥ 50%）不能提交。';

  const baseHTML = [
    '<div class="page page--wide">',
    pageHeading({
      eyebrow: '大厅预约 · HALL BOOKING',
      title: '把今晚的桌面，摆成你们的主场',
      lead: '先在商家的基准布局上选个好时段，再像拼积木一样拖动桌椅。你提交的是“心仪摆放偏好”，商家确认后会变成可执行的工作人员摆放单。',
      actions: '<a class="btn btn--ghost" href="#/reservations">' + icon('list', 17) + '我的预约</a>'
    }),
    editing ? noticeBox('info', '正在修改预约 #' + editing.id, editing.status === 'needs_adjust' ? ('商家反馈：' + (editing.merchant_note || '请调整时间或摆放后重新提交。')) : '这是你保存的草稿。确认好时间和摆放后，可以重新提交给商家。') : '',
    '<div class="booking-shell">',
    '<div class="booking-main">',
    '<section class="card card--pad" id="hall-step-one"' + (state.step === 2 ? ' hidden' : '') + '>',
    '<div class="eyebrow">STEP 01 · 选择时段</div>',
    '<h2 class="section-title-sm" style="margin-top:4px;">先定下时间，再慢慢布置</h2>',
    '<p class="help-text">日期与时段确认后，就可以进入大厅的 SVG 布局编辑器。若时间不方便，之后也可以返回重选。</p>',
    '<form id="hall-time-form" novalidate class="mt-2">',
    '<div class="form-grid">',
    '<label class="field"><span>游玩日期</span><input id="hall-date" class="input" type="date" required min="' + esc(beijingToday()) + '" value="' + esc(state.date) + '"></label>',
    '<label class="field"><span>开始时间</span><select id="hall-start" class="input">' + optionList(slots.slice(0, -1), state.start) + '</select></label>',
    '<label class="field"><span>结束时间</span><select id="hall-end" class="input">' + optionList(slots, state.end) + '</select></label>',
    '<label class="field"><span>预计人数</span><input id="hall-party" class="input" type="number" inputmode="numeric" min="1" max="50" step="1" value="' + esc(state.party) + '"></label>',
    '</div>',
    '<p class="help-text">' + venueNote + '</p>',
    '<div id="hall-step1-error" aria-live="polite"></div>',
    '<div class="btn-row mt-2"><button type="submit" id="hall-next" class="btn btn--primary btn--lg">' + icon('layout', 18) + '下一步：进入布局编辑器' + icon('arrowRight', 18) + '</button></div>',
    '</form>',
    '</section>',
    '<section class="card card--pad" id="hall-step-two"' + (state.step === 1 ? ' hidden' : '') + '>',
    '<div class="row" style="justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">',
    '<div><div class="eyebrow">STEP 02 · 布置大厅</div><h2 class="section-title-sm" style="margin-top:4px;">在基准布局上布置你的主场</h2></div>',
    '<button type="button" class="btn btn--ghost btn--sm" id="hall-back-time">' + icon('calendar', 16) + '重新选时间</button>',
    '</div>',
    '<p class="help-text">基准桌椅会保留（只能移动或旋转）；你可以从工具栏添加新的桌子或椅子，移动自己添加的元素、旋转或删除它。拖动会吸附到 10px 网格，越界和严重重叠都会被阻止提交。</p>',
    '<div id="hall-editor-mount" class="mt-2"></div>',
    '<label class="field mt-2" for="hall-note"><span>给商家的备注 <span class="muted">（选填，最多 500 字）</span></span><textarea id="hall-note" class="input" rows="2" maxlength="500" placeholder="例如：想留出一块讲规则的空地，或给寿星留个靠中间的位置。">' + esc(state.note) + '</textarea></label>',
    '<p class="help-text">提交时将校验此时段的大厅总库存，并可能被同时间段其他预约占用。若库存紧张，后端会告诉你还差多少。</p>',
    '</section>',
    '</div>',
    '<aside class="booking-summary" aria-label="摆放偏好摘要">',
    '<div class="summary-card" id="hall-summary" aria-live="polite"></div>',
    '<div class="card card--flat" style="padding:14px 16px;"><div class="eyebrow">小提示</div><div class="help-text" style="margin-top:5px;">拖动桌椅摆放 · 拖橙色手柄旋转 · 方向键微调 · R 键旋转 · Delete 删除你添加的元素。基础元素不能删除。</div></div>',
    '</aside>',
    '</div>',
    '</div>'
  ].join('');

  ctx.app.innerHTML = baseHTML;

  const stepOne = ctx.app.querySelector('#hall-step-one');
  const stepTwo = ctx.app.querySelector('#hall-step-two');
  const summaryHost = ctx.app.querySelector('#hall-summary');
  const dateInput = ctx.app.querySelector('#hall-date');
  const startSelect = ctx.app.querySelector('#hall-start');
  const endSelect = ctx.app.querySelector('#hall-end');
  const partyInput = ctx.app.querySelector('#hall-party');
  const noteInput = ctx.app.querySelector('#hall-note');
  const stepOneError = ctx.app.querySelector('#hall-step1-error');

  function endOptionsFor(start) {
    return slots.filter((t) => minutesFromTime(t) > minutesFromTime(start));
  }

  function refillEndOptions() {
    const valid = endOptionsFor(state.start);
    if (!valid.includes(state.end)) state.end = valid[0] || '';
    endSelect.innerHTML = optionList(valid, state.end);
  }

  function readTimeForm() {
    if (dateInput) state.date = dateInput.value || '';
    if (startSelect) state.start = startSelect.value || '';
    if (endSelect) state.end = endSelect.value || '';
    if (partyInput) state.party = partyInput.value;
    if (noteInput) state.note = noteInput.value;
  }

  function timeError() {
    if (!state.date) return '请先选择游玩日期。';
    if (!state.start || !state.end) return '请选择开始和结束时间。';
    if (minutesFromTime(state.end) <= minutesFromTime(state.start)) return '结束时间必须晚于开始时间。';
    if (dateTimeInPast(state.date, state.start)) return '开始时间已经过去了，请选择一个未来的时段。';
    const party = Number(state.party);
    if (!Number.isInteger(party) || party < 1 || party > 50) return '预计人数需为 1–50 之间的整数。';
    return '';
  }

  function summaryHTML() {
    const s = stockState();
    const { counts, overTables, overChairs } = s;
    const tablePct = hall.hall_table_stock > 0 ? Math.min(100, Math.round(counts.tables / hall.hall_table_stock * 100)) : 100;
    const chairPct = hall.hall_chair_stock > 0 ? Math.min(100, Math.round(counts.chairs / hall.hall_chair_stock * 100)) : 100;
    const hasTime = canSubmit();
    const blocking = s.blocking || !hasTime;
    const checks = [];
    checks.push(s.hasOut
      ? '<li class="is-bad">' + icon('x', 14) + '<span>' + s.analysis.outOfBounds.length + ' 个元素超出场地边界，请拖回场内</span></li>'
      : '<li class="is-ok">' + icon('check', 14) + '<span>所有元素都在场地边界内</span></li>');
    if (s.severe > 0) checks.push('<li class="is-bad">' + icon('x', 14) + '<span>' + s.severe + ' 组严重重叠（重叠面积 ≥ 50%），请把元素移开</span></li>');
    else if (s.overlaps > 0) checks.push('<li class="is-warn">' + icon('info', 14) + '<span>有 ' + s.overlaps + ' 组轻微重叠，可提交但建议调整</span></li>');
    else checks.push('<li class="is-ok">' + icon('check', 14) + '<span>没有检测到桌椅重叠</span></li>');
    if (overTables || overChairs) {
      if (overTables) checks.push('<li class="is-bad">' + icon('x', 14) + '<span>桌子超过库存 ' + (counts.tables - hall.hall_table_stock) + ' 张</span></li>');
      if (overChairs) checks.push('<li class="is-bad">' + icon('x', 14) + '<span>椅子超过库存 ' + (counts.chairs - hall.hall_chair_stock) + ' 把</span></li>');
    } else {
      checks.push('<li class="is-ok">' + icon('check', 14) + '<span>桌椅数量未超过大厅库存</span></li>');
    }
    return [
      '<div class="eyebrow">LIVE · 摆放偏好单</div>',
      '<h2 class="summary-title">' + (state.editId ? '修改中的大厅预约' : '我的大厅摆放偏好') + '</h2>',
      '<div class="summary-grid">',
      '<div class="summary-row"><span>日期</span><strong>' + esc(state.date || '待选择') + '</strong></div>',
      '<div class="summary-row"><span>时段</span><strong>' + esc(hasTime ? fmtTimeRange(state.date + 'T' + state.start + ':00', state.date + 'T' + state.end + ':00') : '待选择') + '</strong></div>',
      '<div class="summary-row"><span>人数</span><strong>' + esc(state.party || '待填写') + ' 人</strong></div>',
      '</div>',
      '<div class="divider" style="margin:12px 0;"></div>',
      '<div class="stock-boxes">',
      '<div class="stock-box' + (overTables ? ' is-over' : '') + '"><div class="stock-box__label">' + icon('table', 13) + ' 桌子 · ' + (overTables ? '超出 ' + (counts.tables - hall.hall_table_stock) : '可用 ' + Math.max(0, hall.hall_table_stock - counts.tables)) + '</div><div class="stock-box__value">' + counts.tables + '<small> / ' + hall.hall_table_stock + ' 张</small></div><div class="meter"><div class="meter__fill' + (overTables ? ' is-over' : tablePct >= 90 ? ' is-warn' : '') + '" style="width:' + tablePct + '%"></div></div></div>',
      '<div class="stock-box' + (overChairs ? ' is-over' : '') + '"><div class="stock-box__label">' + icon('chair', 13) + ' 椅子 · ' + (overChairs ? '超出 ' + (counts.chairs - hall.hall_chair_stock) : '可用 ' + Math.max(0, hall.hall_chair_stock - counts.chairs)) + '</div><div class="stock-box__value">' + counts.chairs + '<small> / ' + hall.hall_chair_stock + ' 把</small></div><div class="meter"><div class="meter__fill' + (overChairs ? ' is-over' : chairPct >= 90 ? ' is-warn' : '') + '" style="width:' + chairPct + '%"></div></div></div>',
      '</div>',
      '<div class="summary-row" style="margin-top:9px;"><span>当前使用 / 库存</span><strong>' + counts.tables + '/' + hall.hall_table_stock + ' 桌 · ' + counts.chairs + '/' + hall.hall_chair_stock + ' 椅</strong></div>',
      '<ul class="checklist">' + checks.join('') + '</ul>',
      '<div id="hall-submit-feedback" class="mt-1" aria-live="polite"></div>',
      '<div class="summary-actions">',
      '<button type="button" class="btn btn--primary btn--lg" data-submit-hall' + (blocking ? ' disabled' : '') + '>' + icon('check', 18) + (state.editId ? '重新提交给商家' : '提交摆放偏好') + '</button>',
      '<button type="button" class="btn btn--ghost btn--sm" data-save-draft' + (s.hasOut || !state.date ? ' disabled' : '') + '>' + icon('book', 16) + '保存为草稿</button>',
      '</div>',
      '<p class="help-text" style="margin-top:8px;">' + (state.step === 1 ? '填好时间并进入编辑器后即可提交。' : (blocking ? '还有未通过的检查项，处理后才能提交。' : '检查通过。提交后状态变为“待商家确认”。')) + '</p>'
    ].join('');
  }

  function renderSummary() {
    summaryHost.innerHTML = summaryHTML();
  }

  function syncFromEditor() {
    if (!editor) return;
    const data = editor.getState();
    uiState = { analysis: data.analysis, counts: data.counts };
    renderSummary();
  }

  function ensureEditor() {
    if (editor) return;
    const mount = ctx.app.querySelector('#hall-editor-mount');
    if (!mount) return;
    editor = new LayoutEditor(mount, {
      layout: working,
      width: working.width,
      height: working.height,
      theme: 'hall',
      preserveBaseDeletes: true,
      newOrigin: 'added',
      ariaLabel: '大厅布局编辑器：拖动、旋转、添加桌椅',
      onNotice: (message, tone) => toast(message, tone === 'warning' ? 'warning' : 'info'),
      onChange: () => { if (ctx.isCurrent()) syncFromEditor(); }
    });
    uiState = { analysis: editor.analysis, counts: countLayout(editor.layout) };
    ctx.onCleanup(() => { if (editor) editor.destroy(); editor = null; });
  }

  function showStep(step) {
    readTimeForm();
    state.step = step;
    stepOne.hidden = step !== 1;
    stepTwo.hidden = step !== 2;
    if (step === 2) ensureEditor();
    renderSummary();
    if (step === 2) ctx.app.querySelector('#hall-step-two')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  async function submitBooking(draft) {
    if (submitting) return;
    readTimeForm();
    if (state.step !== 2 || !editor) return;
    const s = stockState();
    if (draft && s.hasOut) { toast('还有元素超出场地边界，请拖回场内后再保存草稿。', 'warning'); return; }
    if (!draft) {
      const timeProblem = timeError();
      if (timeProblem) {
        const box = ctx.app.querySelector('#hall-submit-feedback');
        if (box) box.innerHTML = inlineError(timeProblem);
        toast(timeProblem, 'error');
        return;
      }
      if (s.blocking) {
        const problem = s.severe > 0 ? '还存在严重重叠，请把元素移开后再提交。' : (s.overTables || s.overChairs ? '桌椅数量超过大厅库存，请删除一些自行添加的元素。' : '还有元素超出场地边界。');
        const box = ctx.app.querySelector('#hall-submit-feedback');
        if (box) box.innerHTML = inlineError(problem);
        toast(problem, 'error');
        return;
      }
    } else {
      const timeProblem = timeError();
      if (timeProblem) {
        const box = ctx.app.querySelector('#hall-submit-feedback');
        if (box) box.innerHTML = inlineError(timeProblem);
        toast(timeProblem, 'error');
        return;
      }
    }
    submitting = true;
    const clickButton = summaryHost.querySelector(draft ? '[data-save-draft]' : '[data-submit-hall]');
    setButtonBusy(clickButton, true);
    const payload = {
      start_time: isoFromInputs(state.date, state.start),
      end_time: isoFromInputs(state.date, state.end),
      party_size: Number(state.party),
      layout: deepClone(editor.layout),
      note: state.note || '',
      save_as_draft: Boolean(draft)
    };
    try {
      let saved;
      if (state.editId) {
        saved = await api('/api/reservations/' + state.editId, { method: 'PATCH', body: payload });
      } else {
        saved = await api('/api/reservations', { method: 'POST', body: { area_type: 'hall', ...payload } });
      }
      if (!ctx.isCurrent()) return;
      toast(draft ? '大厅预约草稿已保存，可以稍后继续编辑。' : (state.editId ? '已重新提交给商家，请留意“需调整”反馈。' : '摆放偏好已提交，等待商家确认。'), 'success');
      ctx.navigate('/reservations/' + saved.id);
    } catch (error) {
      if (!ctx.isCurrent()) return;
      setButtonBusy(clickButton, false);
      const box = ctx.app.querySelector('#hall-submit-feedback');
      if (box) box.innerHTML = inlineError(error.message || '提交失败，请稍后再试。');
      toast(error.message || '提交失败，请稍后再试。', 'error');
    } finally {
      submitting = false;
    }
  }

  ctx.app.querySelector('#hall-time-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    readTimeForm();
    const problem = timeError();
    if (problem) {
      stepOneError.innerHTML = inlineError(problem);
      toast(problem, 'error');
      return;
    }
    stepOneError.innerHTML = '';
    showStep(2);
  });

  dateInput?.addEventListener('change', () => { readTimeForm(); renderSummary(); });
  startSelect?.addEventListener('change', () => {
    readTimeForm();
    refillEndOptions();
    readTimeForm();
    renderSummary();
  });
  endSelect?.addEventListener('change', () => { readTimeForm(); renderSummary(); });
  partyInput?.addEventListener('input', () => { readTimeForm(); renderSummary(); });
  noteInput?.addEventListener('input', () => { state.note = noteInput.value; });
  ctx.app.querySelector('#hall-back-time')?.addEventListener('click', () => {
    readTimeForm();
    state.step = 1;
    stepTwo.hidden = true;
    stepOne.hidden = false;
    dateInput.value = state.date;
    startSelect.value = state.start;
    endSelect.innerHTML = optionList(slots, state.end);
    partyInput.value = state.party;
    renderSummary();
    stepOne.scrollIntoView({ block: 'start', behavior: 'smooth' });
  });
  summaryHost.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (target.closest('[data-submit-hall]')) submitBooking(false);
    else if (target.closest('[data-save-draft]')) submitBooking(true);
  });

  if (state.step === 2) {
    ensureEditor();
    stepOne.hidden = true;
    stepTwo.hidden = false;
  }
  refillEndOptions();
  renderSummary();
}
