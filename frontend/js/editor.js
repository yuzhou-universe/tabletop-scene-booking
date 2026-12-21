import { icon, typeIcon } from './icons.js';
import { toast, typeLabel } from './ui.js';
import {
  analyzeLayout, clampToBounds, countLayout, deepClone, findFreeSpot, layoutSvgInner,
  overlapIdSets, renderLayoutSvg
} from './layout.js';

const ITEM_DEFAULTS = {
  table_round: { width: 88, height: 88, seats: 4, prefix: 'tr' },
  table_square: { width: 76, height: 76, seats: 4, prefix: 'ts' },
  table_long: { width: 140, height: 60, seats: 6, prefix: 'tl' },
  chair: { width: 36, height: 36, prefix: 'ch' }
};
const ROTATE_STEP = 15;
let editorSeq = 0;

/**
 * SVG + Pointer Events 的布局编辑器。
 * 每项用 <g transform="translate(x,y) rotate(deg)"> 表示，x/y 为元素中心。
 */
export class LayoutEditor {
  constructor(root, options = {}) {
    this.root = root;
    this.width = Number(options.width ?? options.layout?.width ?? 640);
    this.height = Number(options.height ?? options.layout?.height ?? 460);
    const source = deepClone(options.layout || { width: this.width, height: this.height, items: [] });
    source.width = this.width;
    source.height = this.height;
    source.items = Array.isArray(source.items) ? source.items : [];
    this.layout = source;
    this.grid = Number(options.grid ?? 10);
    this.theme = options.theme || 'forest';
    this.preserveBaseDeletes = Boolean(options.preserveBaseDeletes);
    this.maxItems = Number(options.maxItems ?? 120);
    this.newOrigin = options.newOrigin || 'added';
    this.interactive = options.interactive !== false;
    this.onChange = typeof options.onChange === 'function' ? options.onChange : null;
    this.onNotice = typeof options.onNotice === 'function' ? options.onNotice : (message, tone) => toast(message, tone || 'info');
    this.selectedId = null;
    this.drag = null;
    this.idSeq = 0;
    this.analysis = analyzeLayout(this.layout, this.width, this.height);
    this.editorId = 'editor-' + (++editorSeq);
    this.ariaLabel = options.ariaLabel || '桌椅布局编辑画布';
    this.root.innerHTML = this.shellHtml();
    this.svg = this.root.querySelector('svg.layout-svg');
    this.bindEvents();
    this.refresh(false);
  }

  shellHtml() {
    return '<div class="layout-editor" data-editor-id="' + this.editorId + '">'
      + '<div class="editor-toolbar" role="toolbar" aria-label="布局工具栏">'
      + '<div class="editor-toolbar__group"><span class="editor-toolbar__label">添加</span>'
      + '<button type="button" class="tool-btn" data-add-type="table_round" title="添加圆桌">' + typeIcon('table_round', 18) + '<span>圆桌</span></button>'
      + '<button type="button" class="tool-btn" data-add-type="table_square" title="添加方桌">' + typeIcon('table_square', 18) + '<span>方桌</span></button>'
      + '<button type="button" class="tool-btn" data-add-type="table_long" title="添加长桌">' + typeIcon('table_long', 18) + '<span>长桌</span></button>'
      + '<button type="button" class="tool-btn" data-add-type="chair" title="添加椅子">' + typeIcon('chair', 18) + '<span>椅子</span></button>'
      + '</div>'
      + '<div class="editor-toolbar__group editor-toolbar__group--end">'
      + '<button type="button" class="tool-btn tool-btn--quiet" data-editor-action="delete" title="删除选中的自增元素" disabled>' + icon('trash', 17) + '<span>删除选中</span></button>'
      + '<button type="button" class="tool-btn tool-btn--quiet" data-editor-action="clear" disabled>' + icon('x', 17) + '<span>取消选择</span></button>'
      + '</div></div>'
      + '<div class="editor-statusbar"><span class="editor-status" data-editor-status aria-live="polite">点击或拖动桌椅以编辑</span>'
      + '<span class="editor-hint">网格 ' + this.grid + 'px · 旋转 ' + ROTATE_STEP + '° 吸附（Shift 自由旋转）</span></div>'
      + '<div class="editor-warning" data-editor-warning role="status" hidden></div>'
      + '<div class="editor-stage">' + renderLayoutSvg(this.layout, { theme: this.theme, interactive: true, showGrid: true, label: this.ariaLabel, analysis: this.analysis }) + '</div>'
      + '<div class="editor-legend">'
      + '<span class="editor-legend__item"><span class="legend-swatch legend-swatch--base"></span>基准元素（只可移动/旋转）</span>'
      + '<span class="editor-legend__item"><span class="legend-swatch legend-swatch--added"></span>自行添加</span>'
      + '<span class="editor-legend__item"><span class="legend-swatch legend-swatch--overlap"></span>重叠提醒</span>'
      + '<span class="editor-legend__tip">拖动移动 · 拖橙色圆点旋转 · 方向键微调 · R 旋转 · Delete 删除</span>'
      + '</div></div>';
  }

  bindEvents() {
    this.root.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      const addButton = target.closest('[data-add-type]');
      if (addButton) {
        this.addItem(addButton.dataset.addType);
        return;
      }
      const actionButton = target.closest('[data-editor-action]');
      if (!actionButton || actionButton.disabled) return;
      if (actionButton.dataset.editorAction === 'delete') this.deleteSelected();
      else if (actionButton.dataset.editorAction === 'clear') this.clearSelection();
    });
    this.svg.addEventListener('pointerdown', (event) => this.onPointerDown(event));
    this.svg.addEventListener('pointermove', (event) => this.onPointerMove(event));
    this.svg.addEventListener('pointerup', (event) => this.onPointerUp(event));
    this.svg.addEventListener('pointercancel', (event) => this.onPointerUp(event));
    this.svg.addEventListener('lostpointercapture', (event) => {
      if (this.drag && event.pointerId === this.drag.pointerId) this.drag = null;
    });
    this.svg.addEventListener('keydown', (event) => this.onKeyDown(event));
  }

  findItem(id) {
    return this.layout.items.find((item) => item.id === id) || null;
  }

  getSelected() {
    return this.selectedId ? this.findItem(this.selectedId) : null;
  }

  canDelete(item) {
    if (!item) return false;
    if (this.preserveBaseDeletes && item.origin === 'base') return false;
    return true;
  }

  canDeleteSelected() {
    return this.canDelete(this.getSelected());
  }

  snap(value) {
    if (!(this.grid > 0)) return Math.round(value * 100) / 100;
    return Math.round(value / this.grid) * this.grid;
  }

  nextId(type) {
    const prefix = ITEM_DEFAULTS[type]?.prefix || 'el';
    let id = '';
    do {
      id = prefix + '-' + Date.now().toString(36) + '-' + (++this.idSeq).toString(36);
    } while (this.layout.items.some((item) => item.id === id));
    return id;
  }

  addItem(type) {
    if (!this.interactive) return;
    const defaults = ITEM_DEFAULTS[type];
    if (!defaults) return;
    if (this.layout.items.length >= this.maxItems) {
      this.onNotice('最多可放置 ' + this.maxItems + ' 个桌椅元素，已达到上限。', 'warning');
      return;
    }
    const base = { type, width: defaults.width, height: defaults.height, rotation: 0 };
    if (defaults.seats != null) base.seats = defaults.seats;
    const spot = findFreeSpot(this.layout, base, this.grid);
    const item = { id: this.nextId(type), ...base, x: spot.x, y: spot.y, origin: this.newOrigin };
    this.layout.items.push(item);
    this.selectedId = item.id;
    this.refresh();
    if (!spot.free) this.onNotice('场地内没有找到足够空位，新元素已放在中央，请手动移开重叠。', 'warning');
    return item;
  }

  deleteSelected() {
    const item = this.getSelected();
    if (!item) return;
    if (!this.canDelete(item)) {
      this.onNotice('大厅基准布局中的桌椅不可删除，只能移动、旋转或自行添加新的桌椅。', 'warning');
      return;
    }
    this.layout.items = this.layout.items.filter((it) => it.id !== item.id);
    this.selectedId = null;
    this.refresh();
  }

  clearSelection() {
    if (!this.selectedId) return;
    this.selectedId = null;
    this.refresh();
  }

  rotateSelected(delta) {
    const item = this.getSelected();
    if (!item) return;
    const rotation = Math.round((((Number(item.rotation || 0) + delta) % 360) + 360) % 360 * 100) / 100;
    const bounded = clampToBounds({ ...item, rotation }, this.width, this.height, this.grid);
    item.rotation = rotation;
    item.x = bounded.x;
    item.y = bounded.y;
    this.refresh();
  }

  getState() {
    const selected = this.getSelected();
    return {
      layout: deepClone(this.layout),
      counts: countLayout(this.layout),
      analysis: this.analysis,
      selected: selected ? { ...selected } : null,
      canDeleteSelected: this.canDeleteSelected(),
      itemCount: this.layout.items.length
    };
  }

  refresh(emit = true) {
    this.analysis = analyzeLayout(this.layout, this.width, this.height);
    const sets = overlapIdSets(this.analysis);
    this.svg.innerHTML = layoutSvgInner(this.layout, {
      analysis: this.analysis,
      overlapIds: sets.overlapIds,
      severeIds: sets.severeIds,
      interactive: this.interactive,
      selectedId: this.selectedId,
      showGrid: true
    });
    this.updateChrome();
    if (emit && this.onChange) this.onChange(this.getState());
  }

  updateChrome() {
    const selected = this.getSelected();
    const deleteButton = this.root.querySelector('[data-editor-action="delete"]');
    const clearButton = this.root.querySelector('[data-editor-action="clear"]');
    if (deleteButton) {
      deleteButton.disabled = !selected || !this.canDeleteSelected();
      deleteButton.title = selected && !this.canDeleteSelected() ? '大厅基准布局中的桌椅不可删除，只能移动或旋转' : '删除选中的自增元素';
    }
    if (clearButton) clearButton.disabled = !selected;
    const status = this.root.querySelector('[data-editor-status]');
    if (status) {
      if (selected) {
        status.textContent = '已选中：' + typeLabel(selected.type) + ' · 坐标 (' + Math.round(selected.x) + ', ' + Math.round(selected.y) + ') · ' + Math.round(selected.rotation || 0) + '°' + (selected.origin === 'base' ? ' · 基准元素' : '');
      } else if (!this.layout.items.length) {
        status.textContent = '画布还是空的，从上方工具栏添加第一张桌椅吧';
      } else {
        status.textContent = '点击或拖动桌椅以编辑';
      }
    }
    const warning = this.root.querySelector('[data-editor-warning]');
    if (warning) {
      const { outOfBounds, overlaps, severeOverlaps } = this.analysis;
      const messages = [];
      if (outOfBounds.length) messages.push(outOfBounds.length + ' 个元素超出场地边界');
      if (severeOverlaps.length) messages.push(severeOverlaps.length + ' 组严重重叠（重叠面积 ≥ 50%）');
      if (!severeOverlaps.length && overlaps.length) messages.push(overlaps.length + ' 组重叠提醒（可调整，严重重叠无法提交）');
      warning.hidden = messages.length === 0;
      warning.className = 'editor-warning' + (outOfBounds.length || severeOverlaps.length ? ' editor-warning--danger' : '');
      warning.innerHTML = messages.length ? icon('alert', 18) + '<span>' + messages.join('；') + '</span>' : '';
    }
  }

  eventPoint(event) {
    const ctm = this.svg.getScreenCTM();
    if (!ctm) return { x: NaN, y: NaN };
    const point = this.svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const local = point.matrixTransform(ctm.inverse());
    return { x: local.x, y: local.y };
  }

  onPointerDown(event) {
    if (!this.interactive) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (this.drag) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const group = target.closest('[data-item-id]');
    if (!group || !this.svg.contains(group)) {
      if (this.selectedId) {
        this.selectedId = null;
        this.refresh();
      }
      return;
    }
    const id = group.dataset.itemId;
    const item = this.findItem(id);
    if (!item) return;
    const isHandle = Boolean(target.closest('[data-role="rotate"]'));
    const point = this.eventPoint(event);
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
    this.selectedId = id;
    if (isHandle) {
      this.drag = { kind: 'rotate', pointerId: event.pointerId, id };
    } else {
      this.drag = {
        kind: 'move', pointerId: event.pointerId, id,
        offsetX: point.x - Number(item.x), offsetY: point.y - Number(item.y), moved: false
      };
    }
    this.refresh();
    try { this.svg.setPointerCapture(event.pointerId); } catch { /* noop */ }
    this.svg.focus({ preventScroll: true });
    event.preventDefault();
  }

  onPointerMove(event) {
    if (!this.drag || event.pointerId !== this.drag.pointerId) return;
    const item = this.findItem(this.drag.id);
    if (!item) return;
    const point = this.eventPoint(event);
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
    let changed = false;
    if (this.drag.kind === 'move') {
      let nextX = this.snap(point.x - this.drag.offsetX);
      let nextY = this.snap(point.y - this.drag.offsetY);
      const bounded = clampToBounds({ ...item, x: nextX, y: nextY }, this.width, this.height, this.grid);
      if (bounded.x !== item.x || bounded.y !== item.y) {
        item.x = bounded.x;
        item.y = bounded.y;
        this.drag.moved = true;
        changed = true;
      }
    } else if (this.drag.kind === 'rotate') {
      let angle = Math.atan2(point.y - Number(item.y), point.x - Number(item.x)) * 180 / Math.PI + 90;
      angle = ((angle % 360) + 360) % 360;
      if (!event.shiftKey) angle = Math.round(angle / ROTATE_STEP) * ROTATE_STEP;
      angle = Math.round((angle % 360) * 100) / 100;
      const bounded = clampToBounds({ ...item, rotation: angle }, this.width, this.height, this.grid);
      if (item.rotation !== angle || bounded.x !== item.x || bounded.y !== item.y) {
        item.rotation = angle;
        item.x = bounded.x;
        item.y = bounded.y;
        changed = true;
      }
    }
    if (changed) this.refresh();
    event.preventDefault();
  }

  onPointerUp(event) {
    if (!this.drag || event.pointerId !== this.drag.pointerId) return;
    this.drag = null;
    try {
      if (this.svg.hasPointerCapture(event.pointerId)) this.svg.releasePointerCapture(event.pointerId);
    } catch { /* noop */ }
  }

  onKeyDown(event) {
    if (!this.interactive) return;
    const item = this.getSelected();
    if (!item) return;
    const key = event.key;
    if (key === 'Escape') {
      this.clearSelection();
      event.preventDefault();
      return;
    }
    if (key === 'Delete' || key === 'Backspace') {
      event.preventDefault();
      this.deleteSelected();
      return;
    }
    if (key === 'r' || key === 'R') {
      event.preventDefault();
      this.rotateSelected(event.shiftKey ? -ROTATE_STEP : ROTATE_STEP);
      return;
    }
    let dx = 0;
    let dy = 0;
    if (key === 'ArrowLeft') dx = -this.grid;
    else if (key === 'ArrowRight') dx = this.grid;
    else if (key === 'ArrowUp') dy = -this.grid;
    else if (key === 'ArrowDown') dy = this.grid;
    if (!dx && !dy) return;
    event.preventDefault();
    const bounded = clampToBounds({ ...item, x: item.x + dx, y: item.y + dy }, this.width, this.height, this.grid);
    if (bounded.x !== item.x || bounded.y !== item.y) {
      item.x = bounded.x;
      item.y = bounded.y;
      this.refresh();
    }
  }

  destroy() {
    this.drag = null;
    this.root.innerHTML = '';
    this.onChange = null;
  }
}

export { ITEM_DEFAULTS };
