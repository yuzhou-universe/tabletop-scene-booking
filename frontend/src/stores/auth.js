import { reactive, computed } from 'vue';
import { getToken, getUser, setSession, clearSession, refreshMe } from '../lib/api.js';

// 整个应用共享的一份响应式会话。token 仍存 localStorage，刷新后由 /api/me 重新校验。
export const auth = reactive({ token: getToken(), user: getToken() ? getUser() : null });
export const isLoggedIn = computed(() => Boolean(auth.token && auth.user));

export function acceptSession(token, user) {
  setSession(token, user);
  auth.token = token;
  auth.user = user;
}

export function dropSession() {
  clearSession();
  auth.token = '';
  auth.user = null;
}

export function roleHome(user = auth.user) {
  return user?.role === 'merchant' ? '/merchant' : user?.role === 'admin' ? '/admin' : '/home';
}

export async function bootstrapAuth() {
  if (!auth.token) return 'anonymous';
  try {
    auth.user = await refreshMe();
    return 'ok';
  } catch (error) {
    if (error?.status === 401) {
      dropSession();
      return 'expired';
    }
    return 'offline';
  }
}

