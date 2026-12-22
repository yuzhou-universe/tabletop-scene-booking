<script setup>
import { computed, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../lib/api.js';
import { analyzeLayout, countLayout, deepClone } from '../lib/layout.js';
import { esc } from '../lib/ui.js';
import { showToast } from '../stores/toast.js';
import { confirmDialog } from '../stores/confirm.js';
import AppIcon from '../components/AppIcon.vue';
import PageHeading from '../components/PageHeading.vue';
import NoticeBox from '../components/NoticeBox.vue';
import EmptyState from '../components/EmptyState.vue';
import LoadingBlock from '../components/LoadingBlock.vue';
import LayoutEditor from '../components/LayoutEditor.vue';

const EDITABLE = ['draft', 'rejected'];

const route = useRoute();
const router = useRouter();

const loading = ref(true);
const problem = ref(null);
const rooms = ref([]);
const templates = ref([]);
const currentTemplate = ref(null);
const currentRoom = ref(null);
const form = reactive({ name: '', capacity: '', description: '' });
const editorLayout = shallowRef(null);
const editorState = shallowRef(null);
const editorKey = ref(0);
const savedSnapshot = ref('');
const actionError = ref('');
const busy = ref(false);
const busyAction = ref('');

let loadSeq = 0;

const activeRooms = computed(() => rooms.value.filter((room) => room.is_active));
const isEdit = computed(() => Boolean(currentTemplate.value));

function buildState(layout, width, height) {
  const cloned = deepClone(layout);
  const w = Number(width) || Number(cloned.width) || 0;
  const h = Number(height) || Number(cloned.height) || 0;
  cloned.width = w;
  cloned.height = h;
  cloned.items = Array.isArray(cloned.items) ? cloned.items : [];
  return {
    layout: cloned,
    counts: countLayout(cloned),
    analysis: analyzeLayout(cloned, w, h),
    selected: null,
    itemCount: cloned.items.length
  };
}

function readForm() {
  const name = form.name.trim();
  const capacityRaw = String(form.capacity ?? '').trim();
  const capacity = Number(capacityRaw);
  const description = form.description.trim();
  const room = currentRoom.value;
  let error = '';
  if (!room) error = '请选择一个所属包厢。';
  else if (name.length < 2 || name.length > 60) error = '模板名称需要 2–60 个字符。';
  else if (!/^\d+$/.test(capacityRaw) || !Number.isInteger(capacity) || capacity < 1 || capacity > 50) error = '容纳人数必须是 1–50 的整数。';
  else if (capacity > room.capacity) error = '模板容纳人数不能超过包厢容量（' + room.capacity + ' 人）。';
  else if (description.length > 500) error = '模板说明不能超过 500 个字符。';
  return { ok: !error, error, name, capacity, description, roomId: room ? room.id : null };
}

const formCheck = computed(() => readForm());

const blockers = computed(() => {
  const f = formCheck.value;
  const st = editorState.value;
  if (!f.ok) return { draft: f.error, submit: f.error };
  if (!st) return { draft: '布局尚未准备好。', submit: '布局尚未准备好。' };
  if (st.analysis.outOfBounds.length) {
    return {
      draft: '有 ' + st.analysis.outOfBounds.length + ' 个元素超出场地边界，请先把它们拖回场地内。',
      submit: '有元素超出场地边界。'
    };
  }
  if (st.analysis.severeOverlaps.length) {
    return {
      draft: '有 ' + st.analysis.severeOverlaps.length + ' 处严重重叠（重叠面积达到较小元素的一半），请错开后再保存。',
      submit: '有桌椅严重重叠，请错开后再提交。'
    };
  }
  if (st.counts.tables < 1) return { draft: '', submit: '提交审核前至少需要放置 1 张桌子。' };
  if (st.counts.chairs < 1) return { draft: '', submit: '提交审核前至少需要放置 1 把椅子。' };
  return { draft: '', submit: '' };
});

const counts = computed(() => editorState.value?.counts || { tables: 0, chairs: 0 });
const analysis = computed(() => editorState.value?.analysis || { outOfBounds: [], overlaps: [], severeOverlaps: [] });
const oob = computed(() => analysis.value.outOfBounds.length);
const severe = computed(() => analysis.value.severeOverlaps.length);
const lightCount = computed(() => analysis.value.overlaps.filter((item) => !item.severe).length);

const feedback = computed(() => {
  if (actionError.value) return actionError.value;
  if (blockers.value.draft) return blockers.value.draft;
  if (!formCheck.value.ok) return formCheck.value.error;
  return '';
});

const saveDisabled = computed(() => busy.value || Boolean(blockers.value.draft));
const submitDisabled = computed(() => busy.value || Boolean(blockers.value.submit));

async function load() {
  const seq = ++loadSeq;
  loading.value = true;
  problem.value = null;
  currentTemplate.value = null;
  currentRoom.value = null;
  editorLayout.value = null;
  editorState.value = null;
  savedSnapshot.value = '';
  actionError.value = '';
  busy.value = false;
  busyAction.value = '';

  let roomsData = [];
  let templatesData = [];
  try {
    [roomsData, templatesData] = await Promise.all([api('/api/merchant/rooms'), api('/api/merchant/templates')]);
  } catch (err) {
    if (seq !== loadSeq) return;
    loading.value = false;
    problem.value = { kind: 'error', title: '模板编辑器没有加载出来', text: err.message || '请稍后重试' };
    return;
  }
  if (seq !== loadSeq) return;

  rooms.value = roomsData;
  templates.value = templatesData;

  const paramId = Array.isArray(route.params.id) ? route.params.id[0] : route.params.id;
  const templateId = paramId ? Number(paramId) : null;
  const found = templateId ? templatesData.find((item) => item.id === templateId) : null;
  if (templateId && !found) {
    loading.value = false;
    problem.value = { kind: 'missing', title: '找不到这个模板', text: '它可能已被删除，或地址中的编号不正确。' };
    return;
  }
  if (found && !EDITABLE.includes(found.status)) {
    const locked = found.status === 'pending_review'
      ? '该模板正在等待管理员审核，暂时不能编辑。'
      : '该模板已经上架，不能直接修改；如需调整，请新建一份模板。';
    loading.value = false;
    problem.value = { kind: 'locked', title: '当前模板不可编辑', text: locked };
    return;
  }

  const active = roomsData.filter((room) => room.is_active);
  const rawWanted = Array.isArray(route.query.room) ? route.query.room[0] : route.query.room;
  const wantedRoomId = Number(rawWanted || 0);
  const room = found
    ? roomsData.find((item) => item.id === found.room_id)
    : (active.find((item) => item.id === wantedRoomId) || active[0] || null);
  if (!room) {
    loading.value = false;
    problem.value = {
      kind: 'no-room',
      title: '还没有可用的包厢',
      text: '请先在“包厢管理”中新建一个启用中的包厢，再回来设计模板。'
    };
    return;
  }

  currentTemplate.value = found || null;
  currentRoom.value = room;
  form.name = found?.name || '';
  form.capacity = String(found ? found.capacity : room.capacity);
  form.description = found?.description || '';

  const hasInitialLayout = Boolean(found && found.layout && Array.isArray(found.layout.items));
  const sourceLayout = hasInitialLayout
    ? deepClone(found.layout)
    : { width: room.width, height: room.height, items: [] };
  const initialState = buildState(sourceLayout, room.width, room.height);
  editorLayout.value = initialState.layout;
  editorState.value = initialState;
  savedSnapshot.value = JSON.stringify(initialState.layout);
  editorKey.value += 1;
  loading.value = false;
}

function onEditorChange(next) {
  editorState.value = next;
}

function onFormInput() {
  actionError.value = '';
}

function onCapacityInput(event) {
  form.capacity = event.target.value;
  actionError.value = '';
}

async function onRoomChange(event) {
  const select = event.target;
  const seq = loadSeq;
  const room = currentRoom.value;
  const nextRoom = rooms.value.find((item) => item.id === Number(select.value));
  if (!nextRoom || !room || nextRoom.id === room.id) return;
  if (editorState.value && JSON.stringify(editorState.value.layout) !== savedSnapshot.value) {
    const ok = await confirmDialog({
      title: '切换包厢并清空当前布局？',
      message: '不同包厢的画布尺寸可能不同。切换后会得到一个全新的空白布局，当前尚未保存的修改将丢失。',
      confirmLabel: '切换包厢',
      cancelLabel: '留在此包厢',
      tone: 'danger'
    });
    if (seq !== loadSeq) return;
    if (!ok) {
      select.value = String(room.id);
      return;
    }
  }
  if (seq !== loadSeq || !currentRoom.value || currentRoom.value.id !== room.id) return;
  currentRoom.value = nextRoom;
  form.capacity = String(nextRoom.capacity);
  const blank = buildState({ width: nextRoom.width, height: nextRoom.height, items: [] }, nextRoom.width, nextRoom.height);
  editorLayout.value = blank.layout;
  editorState.value = blank;
  savedSnapshot.value = JSON.stringify(blank.layout);
  editorKey.value += 1;
  actionError.value = '';
}

async function save(submit) {
  if (busy.value) return;
  const seq = loadSeq;
  const f = readForm();
  const b = blockers.value;
  const reason = submit ? b.submit : b.draft;
  if (reason) {
    actionError.value = reason;
    showToast(reason, 'error', 6000);
    return;
  }
  if (submit) {
    const ok = await confirmDialog({
      title: '提交模板给管理员审核？',
      message: '模板「' + esc(f.name) + '」保存后会进入“待审核”，审核期间不能编辑。管理员通过后，游客才能在包厢预约中选择它。',
      confirmLabel: '保存并提交审核',
      cancelLabel: '先不提交'
    });
    if (!ok || seq !== loadSeq) return;
  }
  const st = editorState.value;
  if (!st) { actionError.value = '布局尚未准备好。'; return; }
  if (st.analysis.outOfBounds.length || st.analysis.severeOverlaps.length) {
    actionError.value = '布局需要先修正边界或严重重叠问题。';
    return;
  }
  busy.value = true;
  busyAction.value = submit ? 'submit' : 'save';
  actionError.value = '';
  try {
    const editing = currentTemplate.value;
    let saved;
    if (editing) {
      saved = await api('/api/merchant/templates/' + editing.id, {
        method: 'PUT',
        body: { name: f.name, description: f.description, capacity: f.capacity, layout: st.layout }
      });
    } else {
      saved = await api('/api/merchant/templates', {
        method: 'POST',
        body: { room_id: f.roomId, name: f.name, description: f.description, capacity: f.capacity, layout: st.layout }
      });
    }
    if (seq !== loadSeq) return;
    currentTemplate.value = saved;
    if (submit) {
      await api('/api/merchant/templates/' + saved.id + '/submit', { method: 'POST' });
      if (seq !== loadSeq) return;
      showToast('模板已提交给管理员审核。', 'success');
      await router.push('/merchant/templates');
      return;
    }
    showToast('模板草稿已保存。', 'success');
    if (!editing) {
      await router.replace('/merchant/templates/' + saved.id + '/edit');
      return;
    }
    savedSnapshot.value = JSON.stringify(st.layout);
    actionError.value = '';
  } catch (err) {
    if (seq !== loadSeq) return;
    actionError.value = err.message || '保存模板时发生错误，请稍后重试。';
    showToast(actionError.value, 'error', 6000);
  } finally {
    if (seq === loadSeq) {
      busy.value = false;
      busyAction.value = '';
    }
  }
}

watch(() => route.fullPath, () => { load(); }, { immediate: true });
onBeforeUnmount(() => { loadSeq += 1; });
</script>
<template>
  <div v-if="loading" class="page">
    <LoadingBlock text="正在准备模板编辑器…" />
  </div>

  <div v-else-if="problem" class="page page--narrow">
    <EmptyState icon-name="alert" :title="problem.title" :text="problem.text">
      <template v-if="problem.kind === 'error'">
        <button type="button" class="btn btn--primary" data-retry-template-editor @click="load"><AppIcon name="refresh" :size="17" />重新加载</button>
      </template>
      <template v-else-if="problem.kind === 'no-room'">
        <RouterLink class="btn btn--primary" to="/merchant/rooms">去管理包厢</RouterLink>
        <RouterLink class="btn btn--ghost" to="/merchant/templates">返回模板管理</RouterLink>
      </template>
      <template v-else>
        <RouterLink class="btn btn--primary" to="/merchant/templates">返回模板管理</RouterLink>
      </template>
    </EmptyState>
  </div>

  <div v-else-if="currentRoom && editorState && editorLayout" class="page page--wide">
    <PageHeading
      eyebrow="ROOM TEMPLATE EDITOR"
      :title="isEdit ? '编辑包厢模板' : '新建包厢模板'"
      lead="在包厢尺寸内布置桌椅。保存为草稿后可稍后继续；提交审核后由管理员决定是否上架。审核通过前，游客看不到这份模板。"
    >
      <template #actions>
        <RouterLink class="btn btn--ghost" to="/merchant/templates"><AppIcon name="arrowLeft" :size="17" />返回模板管理</RouterLink>
      </template>
    </PageHeading>

    <NoticeBox
      v-if="currentTemplate && currentTemplate.status === 'rejected'"
      tone="danger"
      title="该模板上次被驳回"
      :text="currentTemplate.review_note || '请按照审核意见调整后重新提交。'"
    />

    <div class="booking-shell">
      <div class="booking-main">
        <section class="card card--pad">
          <div class="section-title-sm">模板信息</div>
          <div class="form-grid">
            <div v-if="isEdit" class="field">
              <span class="field__label">所属包厢</span>
              <div class="input" style="display:flex;align-items:center;gap:8px;background:var(--soft,#f7f4ec);">
                <span><AppIcon name="door" :size="16" /></span>
                <span>{{ currentRoom.name }} · {{ currentRoom.width }} × {{ currentRoom.height }}</span>
              </div>
              <p class="help-text">模板保存后不能改换包厢；如需换包厢，请新建模板。</p>
            </div>
            <label v-else class="field">
              <span class="field__label">所属包厢</span>
              <select id="tpl-room" class="input" :value="currentRoom.id" @change="onRoomChange">
                <option v-for="room in activeRooms" :key="room.id" :value="room.id">{{ room.name }} · {{ room.width }} × {{ room.height }} · 可容纳 {{ room.capacity }} 人</option>
              </select>
            </label>

            <label class="field">
              <span class="field__label">模板名称</span>
              <input id="tpl-name" v-model="form.name" class="input" type="text" maxlength="60" placeholder="例如：星轨圆桌 · 六人局" @input="onFormInput">
            </label>
            <label class="field">
              <span class="field__label">容纳人数上限</span>
              <input id="tpl-capacity" class="input" type="number" min="1" :max="currentRoom.capacity" :value="form.capacity" @input="onCapacityInput">
              <p class="help-text">不能超过包厢容量 {{ currentRoom.capacity }} 人。</p>
            </label>
            <label class="field span-all">
              <span class="field__label">模板说明</span>
              <textarea id="tpl-description" v-model="form.description" class="input" rows="3" maxlength="500" placeholder="适合什么类型的桌游、适合几人对局、有什么摆位特点…" @input="onFormInput"></textarea>
            </label>
          </div>
        </section>

        <section class="section">
          <div class="section__head">
            <div>
              <h2 class="section__title">桌椅布局</h2>
              <p class="section__lead">拖动移动、拖旋转手柄旋转，10px 网格吸附；添加桌椅后请留意边界与重叠提示。</p>
            </div>
          </div>
          <div id="tpl-editor-mount">
            <LayoutEditor
              :key="editorKey"
              :layout="editorLayout"
              :width="Number(currentRoom.width)"
              :height="Number(currentRoom.height)"
              :grid="10"
              :theme="currentRoom.theme || 'forest'"
              :preserve-base-deletes="false"
              new-origin="template"
              :max-items="120"
              @change="onEditorChange"
            />
          </div>
        </section>
      </div>

      <aside class="booking-summary">
        <div class="summary-card">
          <div class="summary-title"><AppIcon name="clipboard" :size="18" /> 模板核对</div>
          <div id="tpl-summary-body">
            <div class="summary-grid">
              <div class="summary-row"><span>所属包厢</span><strong>{{ currentRoom.name }}</strong></div>
              <div class="summary-row"><span>画布尺寸</span><strong>{{ currentRoom.width }} × {{ currentRoom.height }}</strong></div>
              <div class="summary-row"><span>桌子 / 椅子</span><strong>{{ counts.tables }} 张 / {{ counts.chairs }} 把</strong></div>
              <div class="summary-row"><span>元素总数</span><strong>{{ editorState.layout.items.length }} 个</strong></div>
            </div>
            <ul class="checklist mt-2">
              <li :class="counts.tables >= 1 ? 'is-ok' : 'is-warn'"><AppIcon :name="counts.tables >= 1 ? 'check' : 'info'" :size="15" /> 至少 1 张桌子<span class="muted">（{{ counts.tables }} 张）</span></li>
              <li :class="counts.chairs >= 1 ? 'is-ok' : 'is-warn'"><AppIcon :name="counts.chairs >= 1 ? 'check' : 'info'" :size="15" /> 至少 1 把椅子<span class="muted">（{{ counts.chairs }} 把）</span></li>
              <li :class="oob ? 'is-bad' : 'is-ok'"><AppIcon :name="oob ? 'x' : 'check'" :size="15" /> {{ oob ? '有 ' + oob + ' 个元素超出场地边界' : '所有元素都在场地边界内' }}</li>
              <li :class="severe ? 'is-bad' : 'is-ok'"><AppIcon :name="severe ? 'x' : 'check'" :size="15" /> {{ severe ? '有 ' + severe + ' 处严重重叠（会阻止保存）' : '没有严重重叠（重叠面积 ≥ 较小元素的 50%）' }}</li>
              <li v-if="lightCount" class="is-warn"><AppIcon name="alert" :size="15" /> 有 {{ lightCount }} 处轻微重叠，建议调整；提交审核可能被管理员要求修改</li>
            </ul>
            <p class="help-text">拖动元素时会自动吸附 10px 网格；可点击元素后用工具栏或键盘微调。{{ editorState.selected ? '已选中元素，可继续拖动或旋转。' : '' }}</p>
          </div>
          <div id="tpl-feedback" class="mt-2">
            <div v-if="feedback" class="form-error" role="alert"><AppIcon name="alert" :size="18" /><span>{{ feedback }}</span></div>
          </div>
          <div class="summary-actions">
            <button
              type="button"
              class="btn btn--primary btn--lg btn--block"
              id="tpl-save"
              :disabled="saveDisabled"
              :aria-busy="busyAction === 'save' ? 'true' : undefined"
              @click="save(false)"
            >
              <template v-if="busyAction === 'save'"><span class="spinner spinner--sm" aria-hidden="true"></span>处理中…</template>
              <template v-else><AppIcon name="check" :size="18" />保存草稿</template>
            </button>
            <button
              type="button"
              class="btn btn--soft btn--block"
              id="tpl-save-submit"
              :disabled="submitDisabled"
              :aria-busy="busyAction === 'submit' ? 'true' : undefined"
              @click="save(true)"
            >
              <template v-if="busyAction === 'submit'"><span class="spinner spinner--sm" aria-hidden="true"></span>处理中…</template>
              <template v-else><AppIcon name="shield" :size="17" />保存并提交审核</template>
            </button>
          </div>
          <p class="help-text">提交审核后模板进入“待审核”，审核期间不可编辑；被驳回可以修改后重新提交。</p>
        </div>
      </aside>
    </div>
  </div>
</template>
