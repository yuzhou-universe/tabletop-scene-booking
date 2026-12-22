<script setup>
import { computed, nextTick, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../lib/api.js';
import {
  beijingToday, fmtTimeRange, timeSlots, optionList, minutesFromTime,
  isoFromInputs, dateTimeInPast, statusMeta
} from '../lib/ui.js';
import { analyzeLayout, countLayout, deepClone } from '../lib/layout.js';
import { showToast } from '../stores/toast.js';
import LayoutEditor from '../components/LayoutEditor.vue';
import AppIcon from '../components/AppIcon.vue';
import PageHeading from '../components/PageHeading.vue';
import NoticeBox from '../components/NoticeBox.vue';
import EmptyState from '../components/EmptyState.vue';
import LoadingBlock from '../components/LoadingBlock.vue';

const route = useRoute();
const router = useRouter();
const today = beijingToday();

function defaultRange(open, close) {
  const slots = timeSlots(open, close);
  let index = slots.findIndex((t) => minutesFromTime(t) >= 18 * 60);
  if (index < 0 || index >= slots.length - 1) index = Math.max(0, slots.findIndex((t) => minutesFromTime(t) >= 14 * 60));
  if (index < 0 || index >= slots.length - 1) return { start: slots[0] || '', end: slots[slots.length - 1] || '' };
  return { start: slots[index], end: slots[Math.min(slots.length - 1, index + 4)] };
}

function makeWorkingLayout(base, saved) {
  const clean = deepClone(base || { width: 960, height: 620, items: [] });
  clean.items = Array.isArray(clean.items) ? clean.items : [];
  const baseItems = clean.items.map((item) => ({ ...item, origin: 'base' }));
  if (!saved || !Array.isArray(saved.items) || Number(saved.width) !== Number(clean.width) || Number(saved.height) !== Number(clean.height)) {
    return { width: Number(clean.width), height: Number(clean.height), items: baseItems };
  }
  const baseById = new Map(baseItems.map((item) => [item.id, item]));
  const seen = new Set();
  const items = [];
  for (const item of saved.items) {
    if (!item || seen.has(item.id)) continue;
    const baseline = baseById.get(item.id);
    if (baseline) {
      if (item.type !== baseline.type) continue;
      seen.add(item.id);
      items.push({ ...item, width: baseline.width, height: baseline.height, origin: 'base' });
    } else {
      seen.add(item.id);
      items.push({ ...item, origin: 'added' });
    }
  }
  for (const item of baseItems) if (!seen.has(item.id)) items.push(item);
  return { width: Number(clean.width), height: Number(clean.height), items };
}

const hall = ref(null);
const loading = ref(true);
const loadError = ref(null);
const notEditable = ref(null);
const editing = ref(null);
const step = ref(1);
const form = reactive({ date: beijingToday(1), start: '', end: '', party: 4, note: '' });
const workingLayout = ref(null);
const editorRef = ref(null);
const editorData = shallowRef({ counts: { tables: 0, chairs: 0 }, analysis: { outOfBounds: [], overlaps: [], severeOverlaps: [] } });
const stepOneError = ref('');
const submitError = ref('');
const busyAction = ref('');

const slots = computed(() => timeSlots(hall.value?.open_time || '10:00', hall.value?.close_time || '22:00'));
const startOptions = computed(() => slots.value.slice(0, -1));
const endOptions = computed(() => slots.value.filter((t) => minutesFromTime(t) > minutesFromTime(form.start)));
watch(() => form.start, () => {
  if (form.end && endOptions.value.includes(form.end)) return;
  form.end = endOptions.value[0] || '';
});

const hasTime = computed(() => Boolean(form.date && form.start && form.end && minutesFromTime(form.end) > minutesFromTime(form.start) && !dateTimeInPast(form.date, form.start)));
const timeDisplay = computed(() => hasTime.value ? fmtTimeRange(form.date + 'T' + form.start + ':00', form.date + 'T' + form.end + ':00') : '待选择');
const flags = computed(() => {
  const h = hall.value;
  const counts = editorData.value.counts || { tables: 0, chairs: 0 };
  const analysis = editorData.value.analysis || { outOfBounds: [], overlaps: [], severeOverlaps: [] };
  const overTables = Boolean(h) && counts.tables > h.hall_table_stock;
  const overChairs = Boolean(h) && counts.chairs > h.hall_chair_stock;
  const hasOut = (analysis.outOfBounds || []).length > 0;
  const severe = (analysis.severeOverlaps || []).length;
  const overlaps = (analysis.overlaps || []).length;
  return { counts, analysis, overTables, overChairs, hasOut, severe, overlaps, blocking: hasOut || severe > 0 || overTables || overChairs };
});
const tablePct = computed(() => hall.value && hall.value.hall_table_stock > 0 ? Math.min(100, Math.round(flags.value.counts.tables / hall.value.hall_table_stock * 100)) : 100);
const chairPct = computed(() => hall.value && hall.value.hall_chair_stock > 0 ? Math.min(100, Math.round(flags.value.counts.chairs / hall.value.hall_chair_stock * 100)) : 100);
const submitDisabled = computed(() => flags.value.blocking || !hasTime.value || step.value !== 2 || !!busyAction.value);
const draftDisabled = computed(() => flags.value.hasOut || !form.date || step.value !== 2 || !!busyAction.value);
const editingNotice = computed(() => {
  const e = editing.value;
  if (!e) return '';
  return e.status === 'needs_adjust' ? '商家反馈：' + (e.merchant_note || '请调整时间或摆放后重新提交。') : '这是你保存的草稿。确认好时间和摆放后，可以重新提交给商家。';
});

function timeError() {
  if (!form.date) return '请先选择游玩日期。';
  if (!form.start || !form.end) return '请选择开始和结束时间。';
  if (minutesFromTime(form.end) <= minutesFromTime(form.start)) return '结束时间必须晚于开始时间。';
  if (dateTimeInPast(form.date, form.start)) return '开始时间已经过去了，请选择一个未来的时段。';
  const party = Number(form.party);
  if (!Number.isInteger(party) || party < 1 || party > 50) return '预计人数需为 1–50 之间的整数。';
  return '';
}

function onEditorChange(next) {
  editorData.value = next;
  submitError.value = '';
}

async function load() {
  loading.value = true;
  loadError.value = null;
  notEditable.value = null;
  editing.value = null;
  hall.value = null;
  workingLayout.value = null;
  step.value = 1;
  stepOneError.value = '';
  submitError.value = '';
  busyAction.value = '';
  let h;
  try {
    h = await api('/api/hall/layout');
  } catch (error) {
    if (error.status === 401) return;
    loadError.value = { title: '暂时无法打开大厅布局', text: error.message || '请稍后再试。', editFailed: false };
    loading.value = false;
    return;
  }
  hall.value = h;
  const range = defaultRange(h.open_time, h.close_time);
  let init = { date: beijingToday(1), start: range.start, end: range.end, party: 4, note: '' };
  let startStep = 1;
  let savedLayout = null;
  let editId = Number(route.query.edit || 0);
  if (Number.isInteger(editId) && editId > 0) {
    let e;
    try {
      e = await api('/api/reservations/' + editId);
    } catch (error) {
      if (error.status === 401) return;
      loadError.value = { title: '无法打开这份预约', text: error.message || '请从“我的预约”重新进入。', editFailed: true };
      loading.value = false;
      return;
    }
    if (e.area_type !== 'hall' || !['draft', 'needs_adjust'].includes(e.status)) {
      notEditable.value = { id: e.id, status: e.status };
      loading.value = false;
      return;
    }
    editing.value = e;
    savedLayout = e.layout || e.layout_json;
    init = {
      date: String(e.start_time || '').slice(0, 10),
      start: String(e.start_time || '').slice(11, 16),
      end: String(e.end_time || '').slice(11, 16),
      party: e.party_size || 4,
      note: e.note || ''
    };
    startStep = 2;
  }
  Object.assign(form, init);
  step.value = startStep;
  const working = makeWorkingLayout(h.base_layout || h.layout, savedLayout);
  workingLayout.value = working;
  editorData.value = { counts: countLayout(working), analysis: analyzeLayout(working, working.width, working.height) };
  loading.value = false;
}

async function goNext() {
  const problem = timeError();
  if (problem) {
    stepOneError.value = problem;
    showToast(problem, 'error');
    return;
  }
  stepOneError.value = '';
  step.value = 2;
  await nextTick();
  document.querySelector('#hall-step-two')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

function backToTime() {
  step.value = 1;
  submitError.value = '';
  nextTick(() => document.querySelector('#hall-step-one')?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
}

async function submitBooking(draft) {
  if (busyAction.value) return;
  if (step.value !== 2 || !editorRef.value) return;
  const s = flags.value;
  if (draft && s.hasOut) { showToast('还有元素超出场地边界，请拖回场内后再保存草稿。', 'warning'); return; }
  const timeProblem = timeError();
  if (timeProblem) { submitError.value = timeProblem; showToast(timeProblem, 'error'); return; }
  if (!draft && s.blocking) {
    const problem = s.severe > 0 ? '还存在严重重叠，请把元素移开后再提交。' : (s.overTables || s.overChairs ? '桌椅数量超过大厅库存，请删除一些自行添加的元素。' : '还有元素超出场地边界。');
    submitError.value = problem;
    showToast(problem, 'error');
    return;
  }
  submitError.value = '';
  busyAction.value = draft ? 'draft' : 'submit';
  const payload = {
    start_time: isoFromInputs(form.date, form.start),
    end_time: isoFromInputs(form.date, form.end),
    party_size: Number(form.party),
    layout: deepClone(editorRef.value.getState().layout),
    note: form.note || '',
    save_as_draft: Boolean(draft)
  };
  try {
    const saved = editing.value
      ? await api('/api/reservations/' + editing.value.id, { method: 'PATCH', body: payload })
      : await api('/api/reservations', { method: 'POST', body: { area_type: 'hall', ...payload } });
    showToast(draft ? '大厅预约草稿已保存，可以稍后继续编辑。' : (editing.value ? '已重新提交给商家，请留意“需调整”反馈。' : '摆放偏好已提交，等待商家确认。'), 'success');
    busyAction.value = '';
    await router.push('/reservations/' + saved.id);
  } catch (error) {
    submitError.value = error.message || '提交失败，请稍后再试。';
    showToast(error.message || '提交失败，请稍后再试。', 'error');
  } finally {
    busyAction.value = '';
  }
}

onMounted(load);
</script>
<template>
  <div class="page page--wide">
    <LoadingBlock v-if="loading" text="正在准备大厅基准布局…" />

    <template v-else-if="loadError">
      <PageHeading eyebrow="大厅预约" :title="loadError.title" />
      <div class="card card--pad">
        <EmptyState icon-name="alert" title="没能加载所需的信息" :text="loadError.text">
          <div class="btn-row" style="justify-content:center;">
            <button type="button" class="btn btn--primary" data-retry-hall @click="load"><AppIcon name="refresh" :size="17" />重新加载</button>
            <RouterLink v-if="loadError.editFailed" class="btn btn--ghost" to="/reservations"><AppIcon name="list" :size="17" />返回我的预约</RouterLink>
          </div>
        </EmptyState>
      </div>
    </template>

    <template v-else-if="notEditable">
      <PageHeading eyebrow="大厅预约" title="这份预约当前不可修改" />
      <div class="card card--pad">
        <EmptyState icon-name="lock" title="只有草稿或“需调整”的大厅预约可以重新编辑" :text="'这份预约当前状态为“' + (statusMeta('reservation', notEditable.status)?.label || notEditable.status || '未知') + '”。你可以查看详情，或重新发起一份大厅预约。'">
          <div class="btn-row" style="justify-content:center;">
            <RouterLink class="btn btn--primary" :to="'/reservations/' + notEditable.id">查看预约详情</RouterLink>
            <RouterLink class="btn btn--ghost" to="/hall">新建大厅预约</RouterLink>
          </div>
        </EmptyState>
      </div>
    </template>

    <template v-else-if="hall">
      <PageHeading eyebrow="大厅预约 · HALL BOOKING" title="把今晚的桌面，摆成你们的主场" lead="先在商家的基准布局上选个好时段，再像拼积木一样拖动桌椅。你提交的是“心仪摆放偏好”，商家确认后会变成可执行的工作人员摆放单。">
        <template #actions><RouterLink class="btn btn--ghost" to="/reservations"><AppIcon name="list" :size="17" />我的预约</RouterLink></template>
      </PageHeading>
      <NoticeBox v-if="editing" tone="info" :title="'正在修改预约 #' + editing.id" :text="editingNotice" />

      <div class="booking-shell">
        <div class="booking-main">
          <section id="hall-step-one" class="card card--pad" v-show="step === 1">
            <div class="eyebrow">STEP 01 · 选择时段</div>
            <h2 class="section-title-sm" style="margin-top:4px;">先定下时间，再慢慢布置</h2>
            <p class="help-text">日期与时段确认后，就可以进入大厅的 SVG 布局编辑器。若时间不方便，之后也可以返回重选。</p>
            <form id="hall-time-form" class="mt-2" novalidate @submit.prevent="goNext">
              <div class="form-grid">
                <label class="field"><span>游玩日期</span><input id="hall-date" v-model="form.date" class="input" type="date" required :min="today"></label>
                <label class="field"><span>开始时间</span><select id="hall-start" v-model="form.start" class="input"><option v-for="t in startOptions" :key="t" :value="t">{{ t }}</option></select></label>
                <label class="field"><span>结束时间</span><select id="hall-end" v-model="form.end" class="input"><option v-for="t in endOptions" :key="t" :value="t">{{ t }}</option></select></label>
                <label class="field"><span>预计人数</span><input id="hall-party" v-model="form.party" class="input" type="number" inputmode="numeric" min="1" max="50" step="1"></label>
              </div>
              <p class="help-text">营业时间 {{ hall.open_time }}–{{ hall.close_time }}。提交后由商家确认，确认后会生成工作人员摆放单；轻量重叠只提醒，严重重叠（重叠面积 ≥ 50%）不能提交。</p>
              <div id="hall-step1-error" aria-live="polite"><div v-if="stepOneError" class="form-error" role="alert"><AppIcon name="alert" :size="18" /><span>{{ stepOneError }}</span></div></div>
              <div class="btn-row mt-2"><button type="submit" id="hall-next" class="btn btn--primary btn--lg"><AppIcon name="layout" :size="18" />下一步：进入布局编辑器<AppIcon name="arrowRight" :size="18" /></button></div>
            </form>
          </section>

          <section id="hall-step-two" class="card card--pad" v-show="step === 2">
            <div class="row" style="justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">
              <div><div class="eyebrow">STEP 02 · 布置大厅</div><h2 class="section-title-sm" style="margin-top:4px;">在基准布局上布置你的主场</h2></div>
              <button type="button" class="btn btn--ghost btn--sm" id="hall-back-time" @click="backToTime"><AppIcon name="calendar" :size="16" />重新选时间</button>
            </div>
            <p class="help-text">基准桌椅会保留（只能移动或旋转）；你可以从工具栏添加新的桌子或椅子，移动自己添加的元素、旋转或删除它。拖动会吸附到 10px 网格，越界和严重重叠都会被阻止提交。</p>
            <div id="hall-editor-mount" class="mt-2">
              <LayoutEditor v-if="workingLayout" ref="editorRef" :layout="workingLayout" :width="workingLayout.width" :height="workingLayout.height" theme="hall" :preserve-base-deletes="true" new-origin="added" aria-label="大厅布局编辑器：拖动、旋转、添加桌椅" @change="onEditorChange" />
            </div>
            <label class="field mt-2" for="hall-note"><span>给商家的备注 <span class="muted">（选填，最多 500 字）</span></span><textarea id="hall-note" v-model="form.note" class="input" rows="2" maxlength="500" placeholder="例如：想留出一块讲规则的空地，或给寿星留个靠中间的位置。"></textarea></label>
            <p class="help-text">提交时将校验此时段的大厅总库存，并可能被同时间段其他预约占用。若库存紧张，后端会告诉你还差多少。</p>
          </section>
        </div>

        <aside class="booking-summary" aria-label="摆放偏好摘要">
          <div id="hall-summary" class="summary-card" aria-live="polite">
            <div class="eyebrow">LIVE · 摆放偏好单</div>
            <h2 class="summary-title">{{ editing ? '修改中的大厅预约' : '我的大厅摆放偏好' }}</h2>
            <div class="summary-grid">
              <div class="summary-row"><span>日期</span><strong>{{ form.date || '待选择' }}</strong></div>
              <div class="summary-row"><span>时段</span><strong>{{ timeDisplay }}</strong></div>
              <div class="summary-row"><span>人数</span><strong>{{ form.party || '待填写' }} 人</strong></div>
            </div>
            <div class="divider" style="margin:12px 0;"></div>
            <div class="stock-boxes">
              <div class="stock-box" :class="{ 'is-over': flags.overTables }">
                <div class="stock-box__label"><AppIcon name="table" :size="13" /> 桌子 · {{ flags.overTables ? '超出 ' + (flags.counts.tables - hall.hall_table_stock) : '可用 ' + Math.max(0, hall.hall_table_stock - flags.counts.tables) }}</div>
                <div class="stock-box__value">{{ flags.counts.tables }}<small> / {{ hall.hall_table_stock }} 张</small></div>
                <div class="meter"><div class="meter__fill" :class="{ 'is-over': flags.overTables, 'is-warn': !flags.overTables && tablePct >= 90 }" :style="{ width: tablePct + '%' }"></div></div>
              </div>
              <div class="stock-box" :class="{ 'is-over': flags.overChairs }">
                <div class="stock-box__label"><AppIcon name="chair" :size="13" /> 椅子 · {{ flags.overChairs ? '超出 ' + (flags.counts.chairs - hall.hall_chair_stock) : '可用 ' + Math.max(0, hall.hall_chair_stock - flags.counts.chairs) }}</div>
                <div class="stock-box__value">{{ flags.counts.chairs }}<small> / {{ hall.hall_chair_stock }} 把</small></div>
                <div class="meter"><div class="meter__fill" :class="{ 'is-over': flags.overChairs, 'is-warn': !flags.overChairs && chairPct >= 90 }" :style="{ width: chairPct + '%' }"></div></div>
              </div>
            </div>
            <div class="summary-row" style="margin-top:9px;"><span>当前使用 / 库存</span><strong>{{ flags.counts.tables }}/{{ hall.hall_table_stock }} 桌 · {{ flags.counts.chairs }}/{{ hall.hall_chair_stock }} 椅</strong></div>
            <ul class="checklist">
              <li :class="flags.hasOut ? 'is-bad' : 'is-ok'"><AppIcon :name="flags.hasOut ? 'x' : 'check'" :size="14" /><span v-if="flags.hasOut">{{ flags.analysis.outOfBounds.length }} 个元素超出场地边界，请拖回场内</span><span v-else>所有元素都在场地边界内</span></li>
              <li v-if="flags.severe > 0" class="is-bad"><AppIcon name="x" :size="14" /><span>{{ flags.severe }} 组严重重叠（重叠面积 ≥ 50%），请把元素移开</span></li>
              <li v-else-if="flags.overlaps > 0" class="is-warn"><AppIcon name="info" :size="14" /><span>有 {{ flags.overlaps }} 组轻微重叠，可提交但建议调整</span></li>
              <li v-else class="is-ok"><AppIcon name="check" :size="14" /><span>没有检测到桌椅重叠</span></li>
              <template v-if="flags.overTables || flags.overChairs">
                <li v-if="flags.overTables" class="is-bad"><AppIcon name="x" :size="14" /><span>桌子超过库存 {{ flags.counts.tables - hall.hall_table_stock }} 张</span></li>
                <li v-if="flags.overChairs" class="is-bad"><AppIcon name="x" :size="14" /><span>椅子超过库存 {{ flags.counts.chairs - hall.hall_chair_stock }} 把</span></li>
              </template>
              <li v-else class="is-ok"><AppIcon name="check" :size="14" /><span>桌椅数量未超过大厅库存</span></li>
            </ul>
            <div id="hall-submit-feedback" class="mt-1" aria-live="polite"><div v-if="submitError" class="form-error" role="alert"><AppIcon name="alert" :size="18" /><span>{{ submitError }}</span></div></div>
            <div class="summary-actions">
              <button type="button" class="btn btn--primary btn--lg" data-submit-hall :disabled="submitDisabled" @click="submitBooking(false)"><span v-if="busyAction === 'submit'" class="spinner spinner--sm"></span><AppIcon v-else name="check" :size="18" />{{ busyAction === 'submit' ? '正在提交…' : (editing ? '重新提交给商家' : '提交摆放偏好') }}</button>
              <button type="button" class="btn btn--ghost btn--sm" data-save-draft :disabled="draftDisabled" @click="submitBooking(true)"><AppIcon name="book" :size="16" />{{ busyAction === 'draft' ? '正在保存…' : '保存为草稿' }}</button>
            </div>
            <p class="help-text" style="margin-top:8px;">{{ step === 1 ? '填好时间并进入编辑器后即可提交。' : (submitDisabled ? '还有未通过的检查项，处理后才能提交。' : '检查通过。提交后状态变为“待商家确认”。') }}</p>
          </div>
          <div class="card card--flat" style="padding:14px 16px;"><div class="eyebrow">小提示</div><div class="help-text" style="margin-top:5px;">拖动桌椅摆放 · 拖橙色手柄旋转 · 方向键微调 · R 键旋转 · Delete 删除你添加的元素。基础元素不能删除。</div></div>
        </aside>
      </div>
    </template>
  </div>
</template>
