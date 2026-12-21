import { api } from '../api.js';
import { icon } from '../icons.js';
import { esc, loadingBlock, pageHeading, toast, setButtonBusy, inlineError, noticeBox, emptyState, fmtDateTime } from '../ui.js';
import { LayoutEditor } from '../editor.js';
import { countLayout, analyzeLayout, deepClone } from '../layout.js';

export async function renderMerchantHallPage(ctx) {
  ctx.setTitle('大厅基准布局');
  ctx.app.innerHTML = '<div class="page">' + loadingBlock('正在读取大厅基准布局…') + '</div>';
  let data;
  try {
    data = await api('/api/hall/layout');
  } catch (err) {
    if (!ctx.isCurrent()) return;
    ctx.app.innerHTML = '<div class="page">' + emptyState({ iconName: 'alert', title: '大厅基准布局没有加载出来', text: err.message || '请稍后再试', action: '<button type="button" class="btn btn--primary" data-retry-hall-layout>' + icon('refresh', 17) + '重新加载</button>' }) + '</div>';
    ctx.app.querySelector('[data-retry-hall-layout]')?.addEventListener('click', () => renderMerchantHallPage(ctx));
    return;
  }
  if (!ctx.isCurrent()) return;

  let editor = null;
  let state = null;
  let stockTables = Number(data.hall_table_stock);
  let stockChairs = Number(data.hall_chair_stock);
  let savedLayout = deepClone(data.layout);

  ctx.app.innerHTML = '<div class="page page--wide">'
    + pageHeading({ eyebrow: 'HALL BASE LAYOUT', title: '大厅基准布局', lead: '这份布局是每次游客大厅预约的起稿。游客会在副本上拖动、旋转和自行添加桌椅，提交心仪摆放偏好；你在这里维护起点和库存。', actions: '<a class="btn btn--ghost" href="#/merchant">' + icon('arrowLeft', 17) + '返回工作台</a>' })
    + noticeBox('info', '保存后立即影响新的大厅预约', '修改基准布局或库存不会改动已经提交的预约快照。游客不能删除基准元素，只能移动、旋转或自行添加。若降低库存，请确保不低于其他待确认预约同时段的占用。')
    + '<div class="booking-shell" style="margin-top:18px;"><div class="booking-main">'
    + '<div class="card card--pad"><div class="section-title-sm">' + icon('layout', 19) + ' 编辑可用的桌椅起点</div><p class="help-text">从工具栏添加圆桌、方桌、长桌或椅子；拖动元素移动（10px 网格吸附；方向键微调），拖圆点旋转（15° 吸附，按住 Shift 自由旋转），Delete 可删除选中的元素。此页面可删除任意元素，保存后所有元素都会成为新的基准元素。</p></div>'
    + '<div id="merchant-hall-editor-mount" class="mt-2"></div>'
    + '<div class="card card--pad mt-2"><div class="section-title-sm">' + icon('info', 19) + ' 使用时会发生什么</div><div class="detail-grid mt-2"><div><strong>游客编辑器</strong><p class="help-text">自动复制此基准布局，基准元素锁定不可删除；游客可添加自己的桌椅。库存与桌椅数量会在后端强制校验。</p></div><div><strong>工作人员摆放单</strong><p class="help-text">你确认大厅预约后生成，包含该预约的布局快照、桌椅数量与备注。</p></div></div></div>'
    + '</div><aside class="booking-summary"><div class="summary-card">'
    + '<div class="summary-title">' + icon('chart', 18) + ' 库存与校验</div>'
    + '<div class="stock-boxes"><div class="stock-box" id="hall-stock-table-box"><div class="stock-box__label">桌子库存</div><div class="stock-box__value"><span id="hall-used-tables">0</span><small> / <span id="hall-stock-tables">0</span> 张</small></div></div><div class="stock-box" id="hall-stock-chair-box"><div class="stock-box__label">椅子库存</div><div class="stock-box__value"><span id="hall-used-chairs">0</span><small> / <span id="hall-stock-chairs">0</span> 把</small></div></div></div>'
    + '<div class="form-grid mt-2"><label class="field"><span class="field__label">可用桌子库存</span><input class="input input--sm" id="hall-stock-table-input" type="number" min="0" max="100" step="1" value="' + esc(data.hall_table_stock) + '"><span class="field__hint">0–100 张</span></label><label class="field"><span class="field__label">可用椅子库存</span><input class="input input--sm" id="hall-stock-chair-input" type="number" min="0" max="200" step="1" value="' + esc(data.hall_chair_stock) + '"><span class="field__hint">0–200 把</span></label></div>'
    + '<div id="hall-layout-checklist" class="checklist mt-2"></div>'
    + '<p class="help-text" id="hall-layout-time-info">营业时间 ' + esc(data.open_time) + '–' + esc(data.close_time) + ' · 场地 ' + esc(data.width) + ' × ' + esc(data.height) + '</p>'
    + '<p class="help-text" id="hall-layout-updated">上次保存：' + esc(fmtDateTime(data.updated_at)) + '</p>'
    + '<div id="hall-layout-feedback" aria-live="polite"></div>'
    + '<div class="summary-actions"><button type="button" class="btn btn--primary btn--block" id="save-hall-layout">' + icon('check', 17) + '保存基准布局与库存</button><button type="button" class="btn btn--ghost btn--block" id="reset-hall-layout">' + icon('refresh', 17) + '恢复到上次保存</button></div>'
    + '<p class="help-text">“恢复到上次保存”只会撤销本次尚未保存的改动。</p>'
    + '</div></aside></div></div>';

  const mount = document.getElementById('merchant-hall-editor-mount');
  const tableInput = document.getElementById('hall-stock-table-input');
  const chairInput = document.getElementById('hall-stock-chair-input');
  const feedback = document.getElementById('hall-layout-feedback');
  const saveBtn = document.getElementById('save-hall-layout');

  editor = new LayoutEditor(mount, {
    layout: savedLayout,
    width: data.width,
    height: data.height,
    theme: 'hall',
    grid: 10,
    preserveBaseDeletes: false,
    newOrigin: 'base',
    maxItems: 120,
    onChange(nextState) { state = nextState; updateSummary(); },
    onNotice(message, tone) { toast(message, tone || 'info'); }
  });
  state = editor.getState();
  const baseLegend = mount.querySelector('.legend-swatch--base')?.parentElement;
  if (baseLegend) baseLegend.lastChild.textContent = '基准元素（可自由编辑）';
  ctx.onCleanup(() => { if (editor) { editor.destroy(); editor = null; } });

  function readStocks() {
    const t = Number(tableInput.value);
    const c = Number(chairInput.value);
    return { t, c, valid: Number.isInteger(t) && Number.isInteger(c) && t >= 0 && t <= 100 && c >= 0 && c <= 200 };
  }

  function updateSummary() {
    if (!state) return;
    const stocks = readStocks();
    stockTables = stocks.t; stockChairs = stocks.c;
    const { counts, analysis } = state;
    document.getElementById('hall-used-tables').textContent = counts.tables;
    document.getElementById('hall-used-chairs').textContent = counts.chairs;
    document.getElementById('hall-stock-tables').textContent = Number.isFinite(stocks.t) ? stocks.t : '—';
    document.getElementById('hall-stock-chairs').textContent = Number.isFinite(stocks.c) ? stocks.c : '—';
    document.getElementById('hall-stock-table-box').classList.toggle('is-over', stocks.t < counts.tables);
    document.getElementById('hall-stock-chair-box').classList.toggle('is-over', stocks.c < counts.chairs);
    const out = analysis.outOfBounds.length;
    const severe = analysis.severeOverlaps.length;
    const light = analysis.overlaps.length - severe;
    const stockOk = stocks.valid && counts.tables <= stocks.t && counts.chairs <= stocks.c;
    const geometryOk = out === 0 && severe === 0;
    const items = [];
    items.push('<li class="' + (out === 0 ? 'is-ok' : 'is-bad') + '">' + icon(out === 0 ? 'check' : 'alert', 16) + (out === 0 ? '所有元素都在场地边界内' : out + ' 个元素超出场地边界，无法保存') + '</li>');
    items.push('<li class="' + (severe === 0 ? 'is-ok' : 'is-bad') + '">' + icon(severe === 0 ? 'check' : 'alert', 16) + (severe === 0 ? '没有严重重叠的元素' : severe + ' 组元素严重重叠（≥ 50%），无法保存') + '</li>');
    if (light > 0) items.push('<li class="is-warn">' + icon('alert', 16) + light + ' 组轻微重叠提醒（可保存，但建议留出间隔）</li>');
    items.push('<li class="' + (stockOk ? 'is-ok' : 'is-bad') + '">' + icon(stockOk ? 'check' : 'alert', 16) + (stockOk ? '桌椅数量未超过库存：' + counts.tables + ' 桌 / ' + counts.chairs + ' 椅' : (stocks.valid ? '当前布局需要 ' + counts.tables + ' 桌、' + counts.chairs + ' 椅，已超过库存' : '库存必须填写允许范围内的整数')) + '</li>');
    const checklist = document.getElementById('hall-layout-checklist');
    checklist.innerHTML = items.join('');
    const canSave = geometryOk && stockOk;
    saveBtn.disabled = !canSave;
    saveBtn.title = canSave ? '' : '请先处理清单中标红的问题';
    if (!canSave && !feedback.dataset.locked) {
      feedback.innerHTML = inlineError(!geometryOk ? '请先移回越界或严重重叠的元素，再保存基准布局。' : '请先调高库存，或减少桌椅数量后再保存。');
    } else if (!feedback.dataset.locked) {
      feedback.innerHTML = '';
    }
  }

  tableInput.addEventListener('input', () => { delete feedback.dataset.locked; updateSummary(); });
  chairInput.addEventListener('input', () => { delete feedback.dataset.locked; updateSummary(); });

  document.getElementById('reset-hall-layout').addEventListener('click', async () => {
    if (!editor) return;
    editor.layout = deepClone(savedLayout);
    editor.selectedId = null;
    editor.refresh();
    tableInput.value = data.hall_table_stock;
    chairInput.value = data.hall_chair_stock;
    delete feedback.dataset.locked;
    feedback.innerHTML = '';
    toast('已恢复到上次保存的基准布局和库存。', 'info');
  });

  saveBtn.addEventListener('click', async () => {
    if (!editor || !state) return;
    const stocks = readStocks();
    if (!stocks.valid) {
      feedback.innerHTML = inlineError('库存必须是 0–100 的桌子和 0–200 的椅子整数。');
      return;
    }
    const { counts, analysis } = state;
    if (analysis.outOfBounds.length || analysis.severeOverlaps.length) {
      feedback.innerHTML = inlineError('布局仍有越界或严重重叠，请先调整。');
      return;
    }
    if (counts.tables > stocks.t || counts.chairs > stocks.c) {
      feedback.innerHTML = inlineError('桌椅数量超过库存，请先调整库存或删除部分元素。');
      return;
    }
    setButtonBusy(saveBtn, true);
    feedback.dataset.locked = '1';
    feedback.innerHTML = '';
    try {
      const updated = await api('/api/merchant/hall/layout', {
        method: 'PUT',
        body: { layout: state.layout, hall_table_stock: stocks.t, hall_chair_stock: stocks.c }
      });
      if (!ctx.isCurrent()) return;
      data = updated;
      savedLayout = deepClone(updated.layout);
      stockTables = Number(updated.hall_table_stock); stockChairs = Number(updated.hall_chair_stock);
      tableInput.value = stockTables; chairInput.value = stockChairs;
      document.getElementById('hall-layout-updated').textContent = '上次保存：' + fmtDateTime(updated.updated_at);
      delete feedback.dataset.locked;
      toast('大厅基准布局与库存已保存，新的游客预约将使用这份起点。', 'success', 5200);
      updateSummary();
    } catch (err) {
      if (!ctx.isCurrent()) return;
      delete feedback.dataset.locked;
      feedback.innerHTML = inlineError(err.message || '保存失败，请稍后重试。');
      toast(err.message || '保存失败，请稍后重试。', 'error', 6000);
    } finally {
      setButtonBusy(saveBtn, false);
    }
  });

  updateSummary();
}
