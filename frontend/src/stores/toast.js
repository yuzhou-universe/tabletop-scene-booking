import { reactive } from 'vue';

export const toasts = reactive([]);
let seq = 0;

export function dismissToast(id) {
  const index = toasts.findIndex((item) => item.id === id);
  if (index >= 0) toasts.splice(index, 1);
}

// Vue 响应式的全局提示队列，对应原 toast() 的调用语义。
export function showToast(message, type = 'info', timeout = 4200) {
  const id = ++seq;
  toasts.push({ id, message: String(message ?? ''), type });
  while (toasts.length > 4) toasts.shift();
  window.setTimeout(() => dismissToast(id), timeout);
  return id;
}

