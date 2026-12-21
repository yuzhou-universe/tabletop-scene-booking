import { api, downloadWithAuth } from '../api.js';
import { icon } from '../icons.js';
import {
  esc, loadingBlock, emptyState, fmtDate, fmtTimeRange, fmtDateTime, statusBadge, setButtonBusy, toast, ROLE_LABEL, AREA_LABEL
} from '../ui.js';
import { renderLayoutSvg } from '../layout.js';

function backTarget(user, res) {
  if (user?.role === 'merchant') return { href: '#/merchant', label: '返回商家工作台' };
  if (user?.role === 'admin') return { href: '#/admin/reservations', label: '返回全部预约' };
  if (res) return { href: '#/reservations/' + res.id, label: '返回预约详情' };
  return { href: '#/home', label: '返回首页' };
}

function problemHtml(ctx, { title, text, back }) {
  return '<div class="print-page"><div class="print-placeholder">' + emptyState({
    iconName: 'printer', title, text,
    action: '<a class="btn btn--primary" href="' + back.href + '">' + icon('arrowLeft', 16) + esc(back.label) + '</a>'
  }) + '</div></div>';
}

function info(label, value) {
  return '<div class="print-info"><small>' + esc(label) + '</small><strong>' + value + '</strong></div>';
}

export async function renderPrintPage(ctx) {
  ctx.setTitle('工作人员摆放单');
  ctx.app.innerHTML = '<div class="print-page">' + loadingBlock('正在准备工作人员摆放单…') + '</div>';
  const reservationId = Number(ctx.params.reservationId);
  let res = null;
  try {
    res = await api('/api/reservations/' + reservationId);
  } catch (err) {
    if (!ctx.isCurrent()) return;
    const back = backTarget(ctx.user, null);
    ctx.app.innerHTML = problemHtml(ctx, { title: '无法打开这份摆放单', text: err.message || '预约不存在，或者你没有查看它的权限。', back });
    return;
  }
  if (!ctx.isCurrent()) return;

  let order = null;
  try {
    order = await api('/api/reservations/' + reservationId + '/layout-order');
  } catch (err) {
    if (!ctx.isCurrent()) return;
    const back = backTarget(ctx.user, res);
    if (err.status === 404) {
      ctx.app.innerHTML = problemHtml(ctx, { title: '还没有工作人员摆放单', text: '只有商家确认预约后，系统才会生成工作人员摆放单。这份预约目前是「' + (res.status || '未知') + '」状态，请等待商家确认。', back });
    } else {
      ctx.app.innerHTML = problemHtml(ctx, { title: '摆放单加载失败', text: err.message || '请稍后重试。', back });
    }
    return;
  }
  if (!ctx.isCurrent()) return;
  if (!order || !order.layout) {
    ctx.app.innerHTML = problemHtml(ctx, { title: '摆放单数据不完整', text: '该预约缺少布局快照，无法打印。请联系商家重新确认。', back: backTarget(ctx.user, res) });
    return;
  }

  const isMerchant = ctx.user?.role === 'merchant';
  const theme = res.area_type === 'hall' ? 'hall' : (res.room_theme || 'forest');

  document.body.classList.add('print-view');
  ctx.onCleanup(() => document.body.classList.remove('print-view'));

  function paint() {
    if (!ctx.isCurrent()) return;
    const back = backTarget(ctx.user, res);
    const isVoid = order.status === 'void';
    const orderNo = 'TB-' + String(order.id).padStart(5, '0');
    const printedLine = order.status === 'printed'
      ? '已登记打印 · ' + esc(fmtDateTime(order.printed_at))
      : order.status === 'void' ? '已作废，仅供留档' : '待打印 / 待布置';

    const toolbar = '<div class="print-toolbar no-print">'
      + '<a class="btn btn--ghost btn--sm" href="' + back.href + '">' + icon('arrowLeft', 16) + esc(back.label) + '</a>'
      + '<div class="btn-row">'
      + '<button type="button" class="btn btn--soft btn--sm" data-print-action="print">' + icon('printer', 16) + '打印 / 另存为 PDF</button>'
      + (isMerchant ? '<button type="button" class="btn btn--soft btn--sm" data-print-action="export">' + icon('download', 16) + '导出 JSON</button>' : '')
      + (isMerchant && order.status === 'ready' ? '<button type="button" class="btn btn--primary btn--sm" data-print-action="markPrinted">' + icon('check', 16) + '登记已打印</button>' : '')
      + '</div></div>';

    const voidNotice = isVoid
      ? '<div class="notice-box notice-box--danger no-print" style="margin-bottom:14px;">' + icon('alert', 18) + '<div><strong>该摆放单已作废</strong><p>对应预约已被取消或被管理员处理，此文件仅供留档，不能登记打印。</p></div></div>'
      : '';

    const userRole = ROLE_LABEL[ctx.user?.role] || '访客';
    const party = esc(res.party_size) + ' 人';
    const areaName = res.area_type === 'hall' ? '大厅' : '包厢 · ' + esc(res.room_name || '—');
    const templateLine = res.area_type === 'hall' ? '大厅基准布局 + 游客调整' : res.template_name ? esc(res.template_name) : '自行定制布局';
    const notesText = order.note || res.note || '无';
    const merchantNotesText = order.merchant_note || res.merchant_note || '无';
    const orderNoteLabel = res.area_type === 'hall' ? '游客摆放偏好／备注' : '游客预约备注';

    const sheet = '<article class="print-sheet" aria-label="工作人员摆放单 ' + esc(orderNo) + '">'
      + (isVoid ? '<p style="margin:0 0 12px;color:#a6402f;font-weight:700;letter-spacing:.14em;">已作废 · 仅供留档</p>' : '')
      + '<div class="print-sheet__top"><div><div class="print-sheet__brand">回合桌游社 · 城南店 / CITY SOUTH</div><h1 class="print-sheet__title">工作人员摆放单</h1></div>'
      + '<div class="print-sheet__no">摆放单编号<strong>' + esc(orderNo) + '</strong>预约 #' + esc(res.id) + ' · 生成于 ' + esc(fmtDateTime(order.created_at)) + '</div></div>'
      + '<div class="print-info-grid">'
      + info('预约游客', esc(res.username || '—'))
      + info('区域', areaName)
      + info('预约日期', esc(fmtDate(res.start_time)))
      + info('时间段', esc(fmtTimeRange(res.start_time, res.end_time)))
      + info('到店人数', party)
      + info('布局来源', templateLine)
      + info('预约状态', esc(({ confirmed: '已确认', completed: '已完成', cancelled: '已取消', rejected: '已拒绝' }[res.status] || res.status)))
      + info('摆放单状态', printedLine)
      + info('生成人', esc(ctx.user?.username || '—') + '（' + esc(userRole) + '）')
      + '</div>'
      + '<div class="print-counts">'
      + '<div class="print-count"><small>桌子</small><strong>' + esc(order.table_count) + ' 张</strong></div>'
      + '<div class="print-count"><small>椅子</small><strong>' + esc(order.chair_count) + ' 把</strong></div>'
      + '<div class="print-count"><small>到店人数</small><strong>' + esc(res.party_size) + ' 人</strong></div>'
      + '</div>'
      + '<div class="print-layout">' + renderLayoutSvg(order.layout, { theme, showGrid: true, label: res.area_type === 'hall' ? '工作人员摆放单：大厅布局' : '工作人员摆放单：包厢布局' }) + '</div>'
      + '<div class="print-notes"><div class="print-note"><small>' + esc(orderNoteLabel) + '</small>' + esc(notesText) + '</div>'
      + '<div class="print-note"><small>商家确认备注</small>' + esc(merchantNotesText) + '</div></div>'
      + '<div class="print-sign-row"><div><div class="print-sign"></div>摆放工作人员签字 / 日期</div><div><div class="print-sign"></div>商家负责人验收 / 日期</div></div>'
      + '<div class="print-foot">本摆放单由回合桌游场景预约系统自动生成 · ' + esc(orderNo) + ' · 请按浅色网格与布局快照摆放桌椅</div>'
      + '</article>';

    ctx.app.innerHTML = '<div class="print-page">' + toolbar + voidNotice + sheet + '</div>';

    ctx.app.querySelectorAll('[data-print-action]').forEach((btn) => btn.addEventListener('click', async () => {
      const action = btn.dataset.printAction;
      if (action === 'print') {
        window.print();
        return;
      }
      if (btn.disabled) return;
      setButtonBusy(btn, true);
      try {
        if (action === 'export') {
          const filename = await downloadWithAuth('/api/merchant/layout-orders/' + order.id + '/export', 'layout-order-' + order.id + '.json');
          if (ctx.isCurrent()) toast('已导出 ' + filename + '。', 'success');
        } else if (action === 'markPrinted') {
          order = await api('/api/merchant/layout-orders/' + order.id + '/printed', { method: 'POST' });
          if (!ctx.isCurrent()) return;
          toast('已登记摆放单为已打印。', 'success');
          paint();
        }
      } catch (err) {
        if (ctx.isCurrent()) toast(err.message || '操作没有成功，请稍后重试。', 'error', 6000);
      } finally {
        if (ctx.isCurrent() && document.body.contains(btn)) setButtonBusy(btn, false);
      }
    }));
  }

  paint();
}
