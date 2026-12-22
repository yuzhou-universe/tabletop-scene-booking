import { createRouter, createWebHashHistory } from 'vue-router';
import { auth } from '../stores/auth.js';

// 页面组件全部按路由懒加载；权限（角色）与旧的 hash 路由约定保持一致。
const routes = [
  { path: '/', redirect: '/home' },
  { path: '/home', name: 'home', component: () => import('../views/HomeView.vue'), meta: { public: true, title: '回合桌游 · 场景预约' } },
  { path: '/login', name: 'login', component: () => import('../views/AuthView.vue'), props: { mode: 'login' }, meta: { public: true, title: '登录' } },
  { path: '/register', name: 'register', component: () => import('../views/AuthView.vue'), props: { mode: 'register' }, meta: { public: true, title: '注册' } },
  { path: '/hall', name: 'hall', component: () => import('../views/HallView.vue'), meta: { roles: ['tourist'], title: '大厅预约' } },
  { path: '/rooms', name: 'rooms', component: () => import('../views/RoomsView.vue'), meta: { roles: ['tourist'], title: '主题包厢' } },
  { path: '/rooms/:id', name: 'room-detail', component: () => import('../views/RoomDetailView.vue'), meta: { roles: ['tourist'], title: '包厢预约' } },
  { path: '/reservations', name: 'reservations', component: () => import('../views/ReservationsView.vue'), meta: { roles: ['tourist'], title: '我的预约' } },
  { path: '/reservations/:id', name: 'reservation-detail', component: () => import('../views/ReservationDetailView.vue'), meta: { roles: ['tourist'], title: '预约详情' } },
  { path: '/merchant', name: 'merchant-dashboard', component: () => import('../views/MerchantDashboardView.vue'), meta: { roles: ['merchant'], title: '商家工作台' } },
  { path: '/merchant/hall', name: 'merchant-hall', component: () => import('../views/MerchantHallView.vue'), meta: { roles: ['merchant'], title: '大厅基准布局' } },
  { path: '/merchant/rooms', name: 'merchant-rooms', component: () => import('../views/MerchantRoomsView.vue'), meta: { roles: ['merchant'], title: '包厢管理' } },
  { path: '/merchant/templates', name: 'merchant-templates', component: () => import('../views/MerchantTemplatesView.vue'), meta: { roles: ['merchant'], title: '包厢模板管理' } },
  { path: '/merchant/templates/new', name: 'merchant-template-new', component: () => import('../views/TemplateEditorView.vue'), meta: { roles: ['merchant'], title: '新建包厢模板' } },
  { path: '/merchant/templates/:id/edit', name: 'merchant-template-edit', component: () => import('../views/TemplateEditorView.vue'), meta: { roles: ['merchant'], title: '编辑包厢模板' } },
  { path: '/merchant/audit', name: 'merchant-audit', component: () => import('../views/AuditLogView.vue'), props: { merchant: true }, meta: { roles: ['merchant'], title: '商家审计日志' } },
  { path: '/admin', name: 'admin-dashboard', component: () => import('../views/AdminDashboardView.vue'), meta: { roles: ['admin'], title: '管理总览' } },
  { path: '/admin/templates', name: 'admin-templates', component: () => import('../views/AdminTemplatesView.vue'), meta: { roles: ['admin'], title: '模板审核' } },
  { path: '/admin/reservations', name: 'admin-reservations', component: () => import('../views/AdminReservationsView.vue'), meta: { roles: ['admin'], title: '全部预约' } },
  { path: '/admin/users', name: 'admin-users', component: () => import('../views/AdminUsersView.vue'), meta: { roles: ['admin'], title: '用户列表' } },
  { path: '/admin/audit', name: 'admin-audit', component: () => import('../views/AuditLogView.vue'), props: { merchant: false }, meta: { roles: ['admin'], title: '全局审计日志' } },
  { path: '/print/order/:reservationId', name: 'print', component: () => import('../views/PrintView.vue'), meta: { roles: ['tourist', 'merchant', 'admin'], title: '工作人员摆放单' } },
  { path: '/forbidden', name: 'forbidden', component: () => import('../views/ProblemView.vue'), props: { kind: 'forbidden' }, meta: { public: true, title: '没有访问权限' } },
  { path: '/:pathMatch(.*)*', name: 'notfound', component: () => import('../views/ProblemView.vue'), props: { kind: 'notfound' }, meta: { public: true, title: '页面走丢了' } }
];

const router = createRouter({ history: createWebHashHistory(), routes });

router.beforeEach((to) => {
  const needsAuth = to.meta.public !== true;
  if (!needsAuth) return true;
  if (!auth.token || !auth.user) {
    return { path: '/login', query: { next: to.fullPath, need: '1' } };
  }
  const roles = to.meta.roles;
  if (roles && !roles.includes(auth.user.role)) return { name: 'forbidden' };
  return true;
});

const BASE_TITLE = '回合桌游 · 场景预约';
router.afterEach((to) => {
  const title = to.meta.title;
  document.title = !title ? BASE_TITLE : title.includes('回合桌游') ? title : title + ' · 回合桌游';
  document.body.classList.remove('print-view');
  window.scrollTo(0, 0);
});

export default router;

