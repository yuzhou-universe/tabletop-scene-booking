// 会话与 API 客户端：token 存 localStorage，仅适用于本地演示。
const TOKEN_KEY = 'huibe.token';
const USER_KEY = 'huibe.user';

function readStoredUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

let currentUser = readStoredUser();

export function getToken() {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
}

export function getUser() {
  return currentUser;
}

export function isLoggedIn() {
  return Boolean(getToken() && currentUser);
}

export function setSession(token, user) {
  currentUser = user;
  try {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch { /* 隐私模式下忽略存储失败 */ }
}

export function updateStoredUser(user) {
  currentUser = user;
  try { localStorage.setItem(USER_KEY, JSON.stringify(user)); } catch { /* noop */ }
}

export function clearSession() {
  currentUser = null;
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  } catch { /* noop */ }
}

export class ApiError extends Error {
  constructor(message, status = 0, code = '') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

function extractMessage(data, fallback) {
  if (data == null) return fallback;
  if (typeof data === 'string') return data || fallback;
  const detail = data.detail ?? data.message;
  if (typeof detail === 'string') return detail || fallback;
  if (Array.isArray(detail)) {
    return detail.map((item) => (item && typeof item === 'object' ? item.msg || JSON.stringify(item) : String(item))).join('；') || fallback;
  }
  if (detail && typeof detail === 'object') return detail.message || JSON.stringify(detail);
  return fallback;
}

export async function api(path, { method = 'GET', body, headers = {} } = {}) {
  const requestHeaders = { Accept: 'application/json', ...headers };
  const token = getToken();
  if (token) requestHeaders.Authorization = 'Bearer ' + token;
  const init = { method, headers: requestHeaders };
  if (body !== undefined) {
    if (body instanceof FormData) {
      init.body = body;
    } else {
      requestHeaders['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
  }
  let response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiError('无法连接服务器，请确认后端已启动并刷新页面。', 0, 'network_error');
  }
  if (response.status === 204) return null;
  const text = await response.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = text; }
  }
  if (!response.ok) {
    // 登录/注册失败（含 /api/me 启动校验）由调用方处理；其余带令牌的 401 统一清会话。
    if (response.status === 401 && getToken() && !path.startsWith('/api/auth/') && path !== '/api/me') {
      window.dispatchEvent(new Event('huibe:unauthorized'));
    }
    throw new ApiError(extractMessage(data, '请求失败（' + response.status + '）'), response.status, data && typeof data === 'object' ? data.code || '' : '');
  }
  return data;
}

export async function refreshMe() {
  const me = await api('/api/me');
  updateStoredUser(me);
  return me;
}

// 带 Authorization 的二进制下载；导出接口要求商家登录，不能直接用 <a href>。
export async function downloadWithAuth(path, filename) {
  let response;
  try {
    response = await fetch(path, { headers: { Authorization: 'Bearer ' + getToken() } });
  } catch {
    throw new ApiError('无法连接服务器，下载失败。', 0, 'network_error');
  }
  if (!response.ok) {
    let data = null;
    try { data = await response.json(); } catch { /* noop */ }
    if (response.status === 401 && getToken()) window.dispatchEvent(new Event('huibe:unauthorized'));
    throw new ApiError(extractMessage(data, '下载失败（' + response.status + '）'), response.status, data?.code || '');
  }
  const disposition = response.headers.get('Content-Disposition') || '';
  const headerMatch = disposition.match(/filename="?([^";]+)"?/i);
  const name = headerMatch ? headerMatch[1] : filename || 'download.json';
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  return name;
}
