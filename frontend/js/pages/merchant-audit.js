import { renderAuditLogView } from './admin.js';

// 商家审计日志复用管理员的日志表格与筛选，只是数据范围限定为本场景商家操作。
export async function renderMerchantAuditPage(ctx) {
  return renderAuditLogView(ctx, { merchant: true });
}
