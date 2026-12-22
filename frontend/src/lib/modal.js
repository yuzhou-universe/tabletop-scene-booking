// <dialog> 打开时禁止页面滚动；多个弹窗叠加时只在全部关闭后解除。
export function syncBodyModalClass() {
  document.body.classList.toggle('has-modal', Boolean(document.querySelector('dialog.modal[open]')));
}

