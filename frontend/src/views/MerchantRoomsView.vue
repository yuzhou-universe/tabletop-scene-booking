<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { api } from '../lib/api.js';
import { formatPrice } from '../lib/ui.js';
import { showToast } from '../stores/toast.js';
import AppIcon from '../components/AppIcon.vue';
import AppModal from '../components/AppModal.vue';
import EmptyState from '../components/EmptyState.vue';
import LayoutPreview from '../components/LayoutPreview.vue';
import LoadingBlock from '../components/LoadingBlock.vue';
import NoticeBox from '../components/NoticeBox.vue';
import PageHeading from '../components/PageHeading.vue';
import StatCard from '../components/StatCard.vue';

const THEMES = [['forest', '林间木屋'], ['starlight', '星轨'], ['ember', '龙巢'], ['ocean', '海洋']];
const NEW_ROOM_DEFAULTS = { name: '', capacity: 6, price: 98, description: '', open_time: '10:00', close_time: '22:00', theme: 'forest', width: 640, height: 460, is_active: true };

const loading = ref(true);
const loadError = ref('');
const rooms = ref([]);
const templates = ref([]);
let disposed = false;

const activeCount = computed(() => rooms.value.filter((r) => r.is_active).length);
const pendingCount = computed(() => templates.value.filter((t) => t.status === 'pending_review').length);
const publishedCount = computed(() => templates.value.filter((t) => t.status === 'published').length);
const cards = computed(() => rooms.value.map((room) => {
  const list = templates.value.filter((t) => t.room_id === room.id);
  const sample = list.find((t) => t.status === 'published') || list[0] || null;
  return { room, list, sample };
}));

/* ---------- 新建 / 编辑包厢弹窗 ---------- */
const roomModal = reactive({
  open: false, editing: false, editingId: null, editingName: '',
  name: '', capacity: 6, price: 98, description: '', theme: 'forest',
  open_time: '10:00', close_time: '22:00', width: 640, height: 460, is_active: true,
  error: '', busy: false
});
const nameInput = ref(null);
const capacityInput = ref(null);
const priceInput = ref(null);
const modalTitle = computed(() => (roomModal.editing ? '编辑包厢 · ' + roomModal.editingName : '新建主题包厢'));

function openRoomForm(room) {
  const editing = Boolean(room);
  const v = room || NEW_ROOM_DEFAULTS;
  Object.assign(roomModal, {
    editing,
    editingId: room ? room.id : null,
    editingName: room ? room.name : '',
    name: v.name || '',
    capacity: v.capacity,
    price: v.price == null ? '' : v.price,
    description: v.description || '',
    theme: v.theme || 'forest',
    open_time: v.open_time || '10:00',
    close_time: v.close_time || '22:00',
    width: v.width,
    height: v.height,
    is_active: editing ? Boolean(v.is_active) : true,
    error: '',
    busy: false
  });
  roomModal.open = true;
}

watch(() => roomModal.open, async (open) => {
  if (!open) return;
  await nextTick();
  await nextTick();
  nameInput.value?.focus();
});

async function saveRoom() {
  if (roomModal.busy) return;
  const editing = roomModal.editing;
  const name = String(roomModal.name ?? '').trim();
  const capacity = Number(String(roomModal.capacity ?? '').trim());
  const priceRaw = roomModal.price == null ? '' : String(roomModal.price).trim();
  const price = priceRaw === '' ? null : Number(priceRaw);
  const width = Number(roomModal.width);
  const height = Number(roomModal.height);
  const open_time = roomModal.open_time || '';
  const close_time = roomModal.close_time || '';
  if (name.length < 2 || name.length > 40) {
    roomModal.error = '包厢名称需要 2–40 个字。';
    nameInput.value?.focus();
    return;
  }
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 50) {
    roomModal.error = '容量必须是 1–50 的整数。';
    capacityInput.value?.focus();
    return;
  }
  if (priceRaw !== '' && (!Number.isFinite(price) || price < 0 || price > 99999)) {
    roomModal.error = '价格须为 0–99999 的数字，或留空表示免费。';
    priceInput.value?.focus();
    return;
  }
  if (!open_time || !close_time || open_time >= close_time) {
    roomModal.error = '营业结束时间必须晚于开始时间。';
    return;
  }
  if (!Number.isInteger(width) || width < 400 || width > 1200 || !Number.isInteger(height) || height < 300 || height > 900) {
    roomModal.error = '场地尺寸需在宽度 400–1200、高度 300–900 的范围内，且为整数。';
    return;
  }
  const payload = {
    name, capacity, price,
    description: String(roomModal.description ?? '').trim(),
    open_time, close_time, theme: roomModal.theme, width, height
  };
  if (editing) payload.is_active = Boolean(roomModal.is_active);
  roomModal.busy = true;
  roomModal.error = '';
  try {
    await api(editing ? '/api/merchant/rooms/' + roomModal.editingId : '/api/merchant/rooms', { method: editing ? 'PUT' : 'POST', body: payload });
    if (disposed) return;
    roomModal.open = false;
    showToast(editing ? '包厢信息已更新。' : '包厢已创建，接下来可以提交它的布局模板。', 'success');
    await reload();
  } catch (err) {
    if (disposed) return;
    roomModal.busy = false;
    roomModal.error = err.message || '保存失败，请稍后重试。';
  }
}

/* ---------- 加载数据 ---------- */
async function fetchRooms() {
  const [roomList, templateList] = await Promise.all([api('/api/merchant/rooms'), api('/api/merchant/templates')]);
  return {
    rooms: Array.isArray(roomList) ? roomList : [],
    templates: Array.isArray(templateList) ? templateList : []
  };
}

async function load() {
  loading.value = true;
  loadError.value = '';
  try {
    const result = await fetchRooms();
    if (disposed) return;
    rooms.value = result.rooms;
    templates.value = result.templates;
  } catch (err) {
    if (disposed) return;
    loadError.value = err.message || '请稍后再试';
  } finally {
    if (!disposed) loading.value = false;
  }
}

async function reload() {
  try {
    const result = await fetchRooms();
    if (disposed) return;
    rooms.value = result.rooms;
    templates.value = result.templates;
  } catch (err) {
    if (disposed) return;
    showToast('刷新失败：' + (err.message || '请稍后重试'), 'error', 6000);
  }
}

onMounted(load);
onBeforeUnmount(() => { disposed = true; });
</script>
<template>
  <div v-if="loading" class="page">
    <LoadingBlock text="正在读取包厢配置…" />
  </div>

  <div v-else-if="loadError" class="page">
    <EmptyState icon-name="alert" title="包厢管理没有加载出来" :text="loadError">
      <button type="button" class="btn btn--primary" data-retry-rooms @click="load"><AppIcon name="refresh" :size="17" />重新加载</button>
    </EmptyState>
  </div>

  <div v-else class="page page--wide">
    <PageHeading
      eyebrow="ROOM MANAGEMENT"
      title="包厢管理"
      lead="管理主题包厢的名称、容量、价格、营业时间和场地尺寸。包厢空位只对已上架且已审核的模板开放，也可以让游客自行定制布局。"
    >
      <template #actions>
        <RouterLink class="btn btn--ghost" to="/merchant"><AppIcon name="arrowLeft" :size="17" />返回工作台</RouterLink>
        <button type="button" class="btn btn--primary" data-new-room @click="openRoomForm(null)"><AppIcon name="plus" :size="17" />新建包厢</button>
      </template>
    </PageHeading>

    <div id="merchant-rooms-summary">
      <div class="stat-grid">
        <StatCard label="包厢总数" :value="rooms.length" :hint="activeCount + ' 间正在接受预约'" icon-name="door" />
        <StatCard label="已上架模板" :value="publishedCount" hint="游客预约时可直接选择" icon-name="layout" />
        <StatCard label="待管理员审核" :value="pendingCount" hint="提交后在管理员后台审核上架" icon-name="clock" />
        <StatCard label="停用包厢" :value="rooms.length - activeCount" hint="停用后不能新建预约，历史记录保留" icon-name="lock" />
      </div>
    </div>

    <div id="merchant-rooms-notice">
      <NoticeBox v-if="pendingCount" tone="wait" title="有模板正在等待管理员审核" text="提交后的模板需要管理员审核通过才会出现在游客的包厢预约页。你可以在模板管理中查看审核状态。" />
    </div>

    <div id="merchant-rooms-grid" class="room-grid mt-2">
      <EmptyState v-if="!rooms.length" icon-name="door" title="还没有包厢" text="创建第一间主题包厢后，就可以为它提交布局模板了。">
        <button type="button" class="btn btn--primary" data-new-room-empty @click="openRoomForm(null)"><AppIcon name="plus" :size="17" />新建包厢</button>
      </EmptyState>

      <article
        v-for="card in cards"
        :key="card.room.id"
        class="room-card"
        :class="'theme-' + card.room.theme"
        :style="card.room.is_active ? undefined : 'opacity:.72'"
      >
        <template v-if="card.sample">
          <div class="room-card__visual" :class="'theme-' + card.room.theme">
            <LayoutPreview :layout="card.sample.layout" :theme="card.room.theme" :label="card.room.name + '模板预览'" />
            <div class="template-card__badge">
              <span v-if="card.room.is_active" class="badge badge--success">接受预约</span>
              <span v-else class="badge badge--muted">已停用</span>
            </div>
          </div>
        </template>
        <template v-else>
          <div class="room-card__visual" :class="'theme-' + card.room.theme" style="display:flex;align-items:center;justify-content:center;min-height:160px;">
            <div style="text-align:center;padding:20px;">
              <div><AppIcon name="layout" :size="32" /></div>
              <p class="small">还没有模板预览</p>
            </div>
            <div class="template-card__badge">
              <span v-if="card.room.is_active" class="badge badge--success">接受预约</span>
              <span v-else class="badge badge--muted">已停用</span>
            </div>
          </div>
        </template>
        <div class="room-card__body">
          <div class="room-card__title-row">
            <h3 class="room-card__title">{{ card.room.name }}</h3>
            <span v-if="card.room.is_active" class="badge badge--success">接受预约</span>
            <span v-else class="badge badge--muted">已停用</span>
          </div>
          <p class="room-card__desc">{{ card.room.description || '还没有填写包厢说明。' }}</p>
          <div class="room-card__meta">
            <span><AppIcon name="users" :size="14" /> 容量 {{ card.room.capacity }} 人</span>
            <span><AppIcon name="clock" :size="14" /> {{ card.room.open_time }}–{{ card.room.close_time }}</span>
            <span><AppIcon name="layout" :size="14" /> {{ card.room.width }}×{{ card.room.height }}</span>
            <span><AppIcon name="layout" :size="14" /> {{ card.list.length }} 个模板</span>
          </div>
          <div class="room-card__foot">
            <div class="room-card__price">{{ formatPrice(card.room.price) }}</div>
            <div class="btn-row">
              <RouterLink class="btn btn--ghost btn--sm" :to="'/merchant/templates?room=' + card.room.id"><AppIcon name="layout" :size="15" />模板</RouterLink>
              <button type="button" class="btn btn--soft btn--sm" :data-edit-room="card.room.id" @click="openRoomForm(card.room)"><AppIcon name="edit" :size="15" />编辑</button>
            </div>
          </div>
        </div>
      </article>
    </div>

    <!-- 新建 / 编辑包厢 -->
    <AppModal :open="roomModal.open" :title="modalTitle" size="lg" @update:open="roomModal.open = $event">
      <form id="room-edit-form" novalidate @submit.prevent="saveRoom">
        <div class="form-grid">
          <label class="field span-2">
            <span class="field__label">包厢名称 <span class="req">*</span></span>
            <input id="room-name" ref="nameInput" v-model="roomModal.name" class="input" maxlength="40" placeholder="例如：星轨包厢">
          </label>
          <label class="field">
            <span class="field__label">容量（人）<span class="req">*</span></span>
            <input id="room-capacity" ref="capacityInput" v-model="roomModal.capacity" class="input" type="number" min="1" max="50" step="1">
          </label>
          <label class="field">
            <span class="field__label">价格（元 / 场，可选）</span>
            <input id="room-price" ref="priceInput" v-model="roomModal.price" class="input" type="number" min="0" max="99999" step="1" placeholder="留空表示免费">
          </label>
          <label class="field span-2">
            <span class="field__label">主题</span>
            <select id="room-theme" v-model="roomModal.theme" class="input">
              <option v-for="[value, label] in THEMES" :key="value" :value="value">{{ label }}</option>
            </select>
            <span class="field__hint">主题只影响预约页和布局画布的配色。</span>
          </label>
          <label class="field">
            <span class="field__label">营业开始</span>
            <input id="room-open" v-model="roomModal.open_time" class="input" type="time">
          </label>
          <label class="field">
            <span class="field__label">营业结束</span>
            <input id="room-close" v-model="roomModal.close_time" class="input" type="time">
          </label>
          <label class="field">
            <span class="field__label">场地宽度（px）</span>
            <input id="room-width" v-model="roomModal.width" class="input" type="number" min="400" max="1200" step="1">
            <span class="field__hint">400–1200</span>
          </label>
          <label class="field">
            <span class="field__label">场地高度（px）</span>
            <input id="room-height" v-model="roomModal.height" class="input" type="number" min="300" max="900" step="1">
            <span class="field__hint">300–900</span>
          </label>
          <label class="field span-all">
            <span class="field__label">包厢说明</span>
            <textarea id="room-description" v-model="roomModal.description" class="input" rows="3" maxlength="500" placeholder="介绍一下主题、适合的桌游与氛围。"></textarea>
          </label>
          <label v-if="roomModal.editing" class="checkbox span-all">
            <input id="room-active" v-model="roomModal.is_active" type="checkbox">
            <span>接受新预约（停用后不再出现在游客的包厢列表，已有预约不受影响）</span>
          </label>
          <div class="span-all help-text">{{ roomModal.editing ? '已有模板或进行中预约的包厢不能修改场地尺寸；容量不能小于已上架模板或进行中预约的人数。' : '新的包厢创建后默认接受预约，还需提交包厢模板并由管理员审核上架。' }}</div>
        </div>
      </form>
      <div id="room-edit-error" class="mt-1" aria-live="polite">
        <div v-if="roomModal.error" class="form-error" role="alert"><AppIcon name="alert" :size="18" /><span>{{ roomModal.error }}</span></div>
      </div>
      <template #footer>
        <button type="button" class="btn btn--ghost" data-room-cancel @click="roomModal.open = false">取消</button>
        <button type="button" class="btn btn--primary" data-room-save :disabled="roomModal.busy" :aria-busy="roomModal.busy ? 'true' : undefined" @click="saveRoom">
          <span v-if="roomModal.busy" class="spinner spinner--sm" aria-hidden="true"></span><AppIcon v-else :name="roomModal.editing ? 'check' : 'plus'" :size="17" />{{ roomModal.busy ? '处理中…' : (roomModal.editing ? '保存修改' : '创建包厢') }}
        </button>
      </template>
    </AppModal>
  </div>
</template>
