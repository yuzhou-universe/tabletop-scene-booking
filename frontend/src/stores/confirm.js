import { reactive } from 'vue';

export const confirmState = reactive({ open: false, title: '', message: '', confirmLabel: '确认', cancelLabel: '取消', tone: 'primary', resolve: null });

// Promise 风格的确认框，可在任意视图的 async 流程里 await。
export function confirmDialog({ title, message, confirmLabel = '确认', cancelLabel = '取消', tone = 'primary' }) {
  return new Promise((resolve) => {
    Object.assign(confirmState, { open: true, title, message, confirmLabel, cancelLabel, tone, resolve });
  });
}

export function answerConfirm(value) {
  const resolve = confirmState.resolve;
  confirmState.open = false;
  confirmState.resolve = null;
  if (resolve) resolve(value);
}

