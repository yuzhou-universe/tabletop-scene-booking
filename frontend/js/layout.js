import { esc, typeLabel } from './ui.js';

export const TABLE_TYPES = ['table_round', 'table_square', 'table_long'];
export const SEVERE_OVERLAP_RATIO = 0.5;
export const OVERLAP_WARN_RATIO = 0.02;

export function isTableType(type) {
  return TABLE_TYPES.includes(type);
}

export function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function countLayout(layout) {
  let tables = 0;
  let chairs = 0;
  for (const item of layout?.items || []) {
    if (isTableType(item.type)) tables += 1;
    else if (item.type === 'chair') chairs += 1;
  }
  return { tables, chairs };
}

function round2(value) {
  return Math.round(Number(value) * 100) / 100;
}

// 旋转后的轴对齐包围盒 [minX, minY, maxX, maxY]；SVG 的 x/y 是元素中心。
export function rotatedAABB(item) {
  const rad = (Number(item.rotation || 0) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const w = Number(item.width) || 0;
  const h = Number(item.height) || 0;
  const halfW = (w * cos + h * sin) / 2;
  const halfH = (w * sin + h * cos) / 2;
  const x = Number(item.x) || 0;
  const y = Number(item.y) || 0;
  return [x - halfW, y - halfH, x + halfW, y + halfH];
}

export function overlapRatio(a, b) {
  const [ax1, ay1, ax2, ay2] = rotatedAABB(a);
  const [bx1, by1, bx2, by2] = rotatedAABB(b);
  const iw = Math.min(ax2, bx2) - Math.max(ax1, bx1);
  const ih = Math.min(ay2, by2) - Math.max(ay1, by1);
  if (iw <= 0 || ih <= 0) return 0;
  const areaA = Math.max(1, (ax2 - ax1) * (ay2 - ay1));
  const areaB = Math.max(1, (bx2 - bx1) * (by2 - by1));
  return (iw * ih) / Math.min(areaA, areaB);
}

export function analyzeLayout(layout, width = Number(layout?.width), height = Number(layout?.height)) {
  const items = layout?.items || [];
  const w = Number(width) || Number(layout?.width) || 0;
  const h = Number(height) || Number(layout?.height) || 0;
  const outOfBounds = [];
  for (const item of items) {
    const [x1, y1, x2, y2] = rotatedAABB(item);
    if (x1 < -0.01 || y1 < -0.01 || x2 > w + 0.01 || y2 > h + 0.01) {
      outOfBounds.push({ id: item.id, label: typeLabel(item.type) });
    }
  }
  const overlaps = [];
  for (let i = 0; i < items.length; i += 1) {
    for (let j = i + 1; j < items.length; j += 1) {
      const ratio = overlapRatio(items[i], items[j]);
      if (ratio > OVERLAP_WARN_RATIO) {
        overlaps.push({ a: items[i].id, b: items[j].id, ratio: round2(ratio), severe: ratio >= SEVERE_OVERLAP_RATIO });
      }
    }
  }
  return {
    outOfBounds,
    overlaps,
    severeOverlaps: overlaps.filter((o) => o.severe),
    severityThreshold: SEVERE_OVERLAP_RATIO
  };
}

export function overlapIdSets(analysis) {
  const overlapIds = new Set();
  const severeIds = new Set();
  for (const o of analysis.overlaps || []) {
    overlapIds.add(o.a);
    overlapIds.add(o.b);
    if (o.severe) {
      severeIds.add(o.a);
      severeIds.add(o.b);
    }
  }
  return { overlapIds, severeIds };
}

// 以旋转后的 AABB 把元素限制在场地内；x/y 吸附到 grid。若旋转后连场地都放不下，回到场地中央。
export function clampToBounds(item, width, height, grid = 10) {
  const [minX, minY, maxX, maxY] = rotatedAABB(item);
  const halfW = (maxX - minX) / 2;
  const halfH = (maxY - minY) / 2;
  const g = grid > 0 ? grid : 1;
  let loX = Math.ceil((halfW - 1e-6) / g) * g;
  let hiX = Math.floor((width - halfW + 1e-6) / g) * g;
  let loY = Math.ceil((halfH - 1e-6) / g) * g;
  let hiY = Math.floor((height - halfH + 1e-6) / g) * g;
  if (loX > hiX) loX = hiX = round2(width / 2);
  if (loY > hiY) loY = hiY = round2(height / 2);
  const snapClamp = (value, lo, hi) => {
    let v = Number(value) || 0;
    if (grid > 0) v = Math.round(v / grid) * grid;
    if (v < lo) v = lo;
    if (v > hi) v = hi;
    return round2(v);
  };
  return { x: snapClamp(item.x, loX, hiX), y: snapClamp(item.y, loY, hiY) };
}

// 在场地内从左上到右下寻找无重叠（重叠 < 2%）的落点，给新添加的家具使用。
export function findFreeSpot(layout, item, grid = 10) {
  const width = Number(layout.width);
  const height = Number(layout.height);
  const items = layout.items || [];
  const [minX, minY, maxX, maxY] = rotatedAABB({ ...item, x: 0, y: 0 });
  const halfW = (maxX - minX) / 2;
  const halfH = (maxY - minY) / 2;
  const g = grid > 0 ? grid : 10;
  const startX = Math.ceil((halfW - 1e-6) / g) * g;
  const endX = Math.floor((width - halfW + 1e-6) / g) * g;
  const startY = Math.ceil((halfH - 1e-6) / g) * g;
  const endY = Math.floor((height - halfH + 1e-6) / g) * g;
  for (let y = startY; y <= endY; y += g) {
    for (let x = startX; x <= endX; x += g) {
      const candidate = { ...item, x, y };
      let blocked = false;
      for (const other of items) {
        if (overlapRatio(candidate, other) > OVERLAP_WARN_RATIO) { blocked = true; break; }
      }
      if (!blocked) return { x, y, free: true };
    }
  }
  const center = clampToBounds({ ...item, x: width / 2, y: height / 2 }, width, height, grid);
  return { x: center.x, y: center.y, free: false };
}

let svgSeq = 0;

function num(value) {
  const v = Number(value);
  if (!Number.isFinite(v)) return '0';
  return String(Math.round(v * 100) / 100);
}

function itemDescription(item) {
  let text = typeLabel(item.type);
  if (item.seats != null && isTableType(item.type)) text += ' · ' + item.seats + ' 座';
  if (item.origin === 'base') text += ' · 基准';
  if (item.origin === 'added') text += ' · 自增';
  return text;
}

function shapeMarkup(item) {
  const w = Number(item.width) || 1;
  const h = Number(item.height) || 1;
  const type = item.type;
  if (type === 'chair') {
    const backW = w * 0.58;
    const backH = Math.max(4, h * 0.17);
    const backY = -h / 2 + Math.max(4, h * 0.14);
    return '<rect class="item-shape" x="' + num(-w / 2) + '" y="' + num(-h / 2) + '" width="' + num(w) + '" height="' + num(h) + '" rx="' + num(Math.min(9, w * 0.24)) + '"/>'
      + '<rect class="item-chair-back" x="' + num(-backW / 2) + '" y="' + num(backY) + '" width="' + num(backW) + '" height="' + num(backH) + '" rx="' + num(Math.min(3, backH / 2)) + '"/>';
  }
  if (type === 'table_square') {
    const inset = Math.min(7, Math.min(w, h) * 0.12);
    return '<rect class="item-shape" x="' + num(-w / 2) + '" y="' + num(-h / 2) + '" width="' + num(w) + '" height="' + num(h) + '" rx="' + num(Math.min(13, w * 0.16)) + '"/>'
      + '<rect class="item-detail" x="' + num(-w / 2 + inset) + '" y="' + num(-h / 2 + inset) + '" width="' + num(w - inset * 2) + '" height="' + num(h - inset * 2) + '" rx="' + num(Math.min(8, w * 0.1)) + '"/>'
      + '<circle class="item-center" r="' + num(Math.min(4.5, Math.min(w, h) * 0.075)) + '"/>';
  }
  if (type === 'table_long') {
    const rx = Math.min(16, h * 0.3);
    const lineHalf = Math.max(w / 2 - 15, 0);
    return '<rect class="item-shape" x="' + num(-w / 2) + '" y="' + num(-h / 2) + '" width="' + num(w) + '" height="' + num(h) + '" rx="' + num(rx) + '"/>'
      + '<path class="item-detail" d="M ' + num(-lineHalf) + ' 0 H ' + num(lineHalf) + '"/>'
      + '<circle class="item-center" r="' + num(Math.min(4.5, h * 0.09)) + '"/>';
  }
  // 默认圆桌
  return '<ellipse class="item-shape" cx="0" cy="0" rx="' + num(w / 2) + '" ry="' + num(h / 2) + '"/>'
    + '<ellipse class="item-detail" cx="0" cy="0" rx="' + num(Math.max(w / 2 - 7, 1)) + '" ry="' + num(Math.max(h / 2 - 7, 1)) + '"/>'
    + '<circle class="item-center" r="' + num(Math.min(4.5, Math.min(w, h) * 0.075)) + '"/>';
}

function handleMarkup(item) {
  const h = Number(item.height) || 1;
  const cy = -h / 2 + Math.min(17, h / 3.2);
  return '<g class="layout-handle" data-role="rotate">'
    + '<circle class="handle-hit" cx="0" cy="' + num(cy) + '" r="18"/>'
    + '<circle class="handle-dot" cx="0" cy="' + num(cy) + '" r="8.5"/>'
    + '<path class="handle-glyph" d="M -3.2 ' + num(cy + 0.2) + ' a 4 4 0 1 1 2.8 -4.4"/>'
    + '<path class="handle-glyph" d="M -3.2 ' + num(cy + 0.2) + ' l 0.3 -3.6 l 3.3 1.4"/>'
    + '</g>';
}

export function layoutSvgInner(layout, options = {}) {
  const width = Number(layout.width) || 1;
  const height = Number(layout.height) || 1;
  const items = layout.items || [];
  const analysis = options.analysis || analyzeLayout(layout, width, height);
  const sets = overlapIdSets(analysis);
  const overlapIds = options.overlapIds || sets.overlapIds;
  const severeIds = options.severeIds || sets.severeIds;
  const showGrid = options.showGrid !== false;
  const interactive = Boolean(options.interactive);
  const selectedId = options.selectedId || null;
  const uid = 'lg' + (++svgSeq);
  const parts = [];
  if (showGrid) {
    parts.push('<defs><pattern id="' + uid + '" width="10" height="10" patternUnits="userSpaceOnUse"><path class="grid-line" d="M 10 0 L 0 0 0 10"/></pattern></defs>');
  }
  parts.push('<rect class="layout-floor" x="0" y="0" width="' + num(width) + '" height="' + num(height) + '"/>');
  if (showGrid) parts.push('<rect class="layout-grid" pointer-events="none" x="0" y="0" width="' + num(width) + '" height="' + num(height) + '" fill="url(#' + uid + ')"/>');
  parts.push('<rect class="layout-frame" pointer-events="none" x="1.5" y="1.5" width="' + num(Math.max(width - 3, 0)) + '" height="' + num(Math.max(height - 3, 0)) + '" rx="12"/>');
  for (const item of items) {
    const id = String(item.id);
    const isSelected = id === selectedId;
    const classes = ['layout-item', 'type-' + item.type];
    if (item.origin === 'base') classes.push('is-base');
    if (isSelected) classes.push('is-selected');
    if (overlapIds.has(id)) classes.push('is-overlap');
    if (severeIds.has(id)) classes.push('is-severe');
    const transform = 'translate(' + num(item.x) + ',' + num(item.y) + ') rotate(' + num(item.rotation || 0) + ')';
    parts.push('<g class="' + classes.join(' ') + '" data-item-id="' + esc(id) + '" transform="' + transform + '"' + (interactive ? ' data-interactive="true"' : '') + '>');
    parts.push('<title>' + esc(itemDescription(item)) + '</title>');
    parts.push(shapeMarkup(item));
    if (interactive && isSelected) parts.push(handleMarkup(item));
    parts.push('</g>');
  }
  return parts.join('');
}

export function renderLayoutSvg(layout, options = {}) {
  const width = Number(layout?.width) || 1;
  const height = Number(layout?.height) || 1;
  const theme = ['forest', 'starlight', 'ember', 'ocean', 'hall'].includes(options.theme) ? options.theme : 'forest';
  const interactive = Boolean(options.interactive);
  const cls = 'layout-svg theme-' + theme + (interactive ? ' is-interactive' : '') + (options.className ? ' ' + options.className : '');
  const label = options.label || '桌椅布局图';
  return '<svg class="' + cls + '" viewBox="0 0 ' + width + ' ' + height + '" width="' + width + '" height="' + height + '" preserveAspectRatio="xMidYMid meet" role="' + (interactive ? 'application' : 'img') + '" aria-label="' + esc(label) + '"' + (interactive ? ' tabindex="0"' : '') + '>' + layoutSvgInner(layout, options) + '</svg>';
}

export function describeCounts(layout) {
  const c = countLayout(layout);
  return '桌子 ' + c.tables + ' 张 · 椅子 ' + c.chairs + ' 把';
}
