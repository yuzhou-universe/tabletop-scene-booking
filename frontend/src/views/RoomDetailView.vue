<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../lib/api.js';
import { formatPrice, fmtDate, toInputDate, toInputTime, timeSlots, isoFromInputs, dateTimeInPast, beijingToday } from '../lib/ui.js';
import { countLayout, deepClone } from '../lib/layout.js';
import { showToast } from '../stores/toast.js';
import AppIcon from '../components/AppIcon.vue';
import LayoutPreview from '../components/LayoutPreview.vue';
import LayoutEditor from '../components/LayoutEditor.vue';
import AppModal from '../components/AppModal.vue';
import NoticeBox from '../components/NoticeBox.vue';
import EmptyState from '../components/EmptyState.vue';
import LoadingBlock from '../components/LoadingBlock.vue';

const route = useRoute();
const router = useRouter();

const loading = ref(true);
const loadError = ref('');
const room = ref(null);
const templates = ref([]);
const editReservation = ref(null);
const editWarning = ref('');
const step = ref(1);

const form = reactive({ date: '', start: '', end: '', party: 4, note: '' });
const choice = ref('custom');
const customBase = ref('blank');
const savedCustomLayout = ref(null);
const draftCustomLayout = ref(null);
const editorSeed = ref(null);
const editorRef = ref(null);
const editorState = ref(null);

const submitting = ref(false);
const busyKind = ref('');
const stepOneError = ref('');
const stepTwoError = ref('');
const previewTemplate = ref(null);
const dateMin = beijingToday();

function defaultRange(roomData) {
  const slots = timeSlots(roomData.open_time, roomData.close_time);
  if (!slots.length) return { start: '', end: '' };
  let i = slots.findIndex((t) => t >= '14:00' && t < roomData.close_time);
  if (i < 0) i = 0;
  const endIndex = Math.min(slots.length - 1, i + 4);
  return { start: slots[i], end: slots[Math.max(i + 1, endIndex)] };
}

const slots = computed(() => room.value ? timeSlots(room.value.open_time, room.value.close_time) : []);
const endSlots = computed(() => slots.value.filter((t) => t > form.start));
watch(() => form.start, () => {
  const available = slots.value.filter((t) => t > form.start);
  if (!available.includes(form.end)) form.end = available[0] || '';
});
const isTemplateChoice = computed(() => typeof choice.value === 'string' && choice.value.startsWith('template:'));
const selectedTemplate = computed(() => {
  if (!isTemplateChoice.value) return null;
  const id = Number(choice.value.split(':')[1]);
  return templates.value.find((t) => t.id === id) || null;
});
const heroLayout = computed(() => {
  if (templates.value[0]?.layout) return templates.value[0].layout;
  return { width: room.value?.width || 640, height: room.value?.height || 460, items: [] };
});
const selectedTemplateCounts = computed(() => selectedTemplate.value ? countLayout(selectedTemplate.value.layout) : { tables: 0, chairs: 0 });
const previewCounts = computed(() => previewTemplate.value ? countLayout(previewTemplate.value.layout) : { tables: 0, chairs: 0 });

const customBaseLabel = computed(() => {
  if (customBase.value === 'saved') return '上次保存的布局';
  if (customBase.value.startsWith('template:')) {
    const t = templates.value.find((x) => x.id === Number(customBase.value.split(':')[1]));
    return t ? '模板「' + t.name + '」的副本' : '模板副本';
  }
  return '空白画布';
});

const choiceSummary = computed(() => {
  if (isTemplateChoice.value) return selectedTemplate.value ? '模板 · ' + selectedTemplate.value.name : '模板';
  return '自行定制 · ' + customBaseLabel.value;
});

const check = computed(() => {
  const s = editorState.value;
  const a = s?.analysis;
  const oob = a?.outOfBounds.length || 0;
  const severe = a?.severeOverlaps.length || 0;
  const overlaps = a?.overlaps.length || 0;
  const tables = s?.counts.tables || 0;
  const chairs = s?.counts.chairs || 0;
  return {
    oob, severe, overlaps, tables, chairs,
    boundsClass: oob ? 'is-bad' : 'is-ok',
    boundsText: oob ? oob + ' 个元素超出场地边界' : '全部元素都在场地边界内',
    overlapClass: severe ? 'is-bad' : overlaps ? 'is-warn' : 'is-ok',
    overlapText: severe ? severe + ' 组严重重叠（≥50%）无法提交' : overlaps ? overlaps + ' 组轻微重叠可保留' : '没有严重重叠',
    countClass: tables + chairs === 0 ? 'is-warn' : 'is-ok',
    countText: '已放置 ' + tables + ' 张桌、' + chairs + ' 把椅' + (tables + chairs === 0 ? '（建议至少放一张桌椅）' : '')
  };
});

const submitDisabled = computed(() => step.value !== 2 || submitting.value || check.value.oob > 0 || check.value.severe > 0);
const draftDisabled = computed(() => step.value !== 2 || submitting.value || check.value.oob > 0);

function fillBlankForm() {
  const range = defaultRange(room.value);
  form.date = beijingToday(1);
  form.start = range.start;
  form.end = range.end;
  form.party = Math.min(4, room.value.capacity);
  form.note = '';
  choice.value = templates.value.length ? 'template:' + templates.value[0].id : 'custom';
  customBase.value = 'blank';
  savedCustomLayout.value = null;
  draftCustomLayout.value = null;
}

async function load() {
  loading.value = true;
  loadError.value = '';
  try {
    const roomId = Number(route.params.id);
    const [roomData, templateData] = await Promise.all([
      api('/api/rooms/' + roomId),
      api('/api/rooms/' + roomId + '/templates')
    ]);
    let edit = null;
    let warn = '';
    const editIdRaw = route.query.edit;
    const editId = editIdRaw ? Number(editIdRaw) : null;
    if (editId) {
      try {
        const er = await api('/api/reservations/' + editId);
        const editable = er.status === 'draft' || er.status === 'needs_adjust';
        if (er.area_type !== 'room' || er.room_id !== roomId || !editable) {
          warn = '这条预约当前不可修改：只有本包厢的草稿或“需调整”预约可以编辑。';
        } else {
          edit = er;
        }
      } catch (err) {
        warn = err.message || '无法读取要修改的预约。';
      }
    }
    room.value = roomData;
    templates.value = templateData;
    editReservation.value = edit;
    editWarning.value = warn;
    fillBlankForm();
    if (edit) {
      form.date = toInputDate(edit.start_time);
      form.start = toInputTime(edit.start_time);
      form.end = toInputTime(edit.end_time);
      form.party = edit.party_size;
      form.note = edit.note || '';
      const editTemplate = edit.template_id ? templateData.find((t) => t.id === edit.template_id) : null;
      if (editTemplate) {
        choice.value = 'template:' + editTemplate.id;
      } else {
        choice.value = 'custom';
        customBase.value = 'saved';
        savedCustomLayout.value = deepClone(edit.layout || edit.layout_json);
      }
    }
    step.value = 1;
    stepOneError.value = '';
    stepTwoError.value = '';
    loading.value = false;
  } catch (err) {
    loadError.value = err.message || '它可能已下架。';
    loading.value = false;
  }
}

function buildCustomLayout() {
  if (draftCustomLayout.value) return deepClone(draftCustomLayout.value);
  if (customBase.value === 'saved' && savedCustomLayout.value) return deepClone(savedCustomLayout.value);
  if (customBase.value.startsWith('template:')) {
    const source = templates.value.find((t) => t.id === Number(customBase.value.split(':')[1]));
    if (source && source.layout) {
      const copy = deepClone(source.layout);
      copy.width = room.value.width;
      copy.height = room.value.height;
      copy.items = (copy.items || []).map((item) => ({ ...item, origin: 'custom' }));
      return copy;
    }
  }
  return { width: room.value.width, height: room.value.height, items: [] };
}

function prepareEditorSeed() {
  editorState.value = null;
  editorSeed.value = buildCustomLayout();
}

function onEditorChange(state) {
  draftCustomLayout.value = deepClone(state.layout);
  editorState.value = state;
}

function onCustomBaseChange(event) {
  customBase.value = event.target.value;
  draftCustomLayout.value = null;
  editorState.value = null;
  editorSeed.value = null;
  choice.value = 'custom';
}

function goNext() {
  stepOneError.value = '';
  if (!form.date || !form.start || !form.end) { stepOneError.value = '请选择完整的预约日期与起止时间。'; return; }
  if (form.end <= form.start) { stepOneError.value = '结束时间必须晚于开始时间，请重新选择时段。'; return; }
  if (dateTimeInPast(form.date, form.start)) { stepOneError.value = '预约开始时间必须晚于当前时间，请选择更晚的时段或日期。'; return; }
  const party = Number(form.party);
  if (!Number.isInteger(party) || party < 1 || party > room.value.capacity) {
    stepOneError.value = '预约人数须为 1–' + room.value.capacity + ' 之间的整数。'; return;
  }
  form.party = party;
  if (isTemplateChoice.value && !selectedTemplate.value) {
    stepOneError.value = '所选模板已不可用，请刷新页面后重新选择。'; return;
  }
  stepTwoError.value = '';
  if (!isTemplateChoice.value) prepareEditorSeed();
  step.value = 2;
}

function backToStepOne() {
  stepTwoError.value = '';
  step.value = 1;
}

function customizeFromCard(t) {
  customBase.value = 'template:' + t.id;
  draftCustomLayout.value = null;
  editorState.value = null;
  editorSeed.value = null;
  choice.value = 'custom';
  goNext();
}

function customizeCurrent() {
  const t = selectedTemplate.value;
  if (!t) return;
  customBase.value = 'template:' + t.id;
  draftCustomLayout.value = null;
  editorState.value = null;
  choice.value = 'custom';
  stepTwoError.value = '';
  prepareEditorSeed();
}

function openPreview(t) { previewTemplate.value = t; }
function onPreviewOpen(open) { if (open === false) previewTemplate.value = null; }

function chooseFromPreview() {
  const t = previewTemplate.value;
  if (t) choice.value = 'template:' + t.id;
  previewTemplate.value = null;
}

function customizeFromPreview() {
  const t = previewTemplate.value;
  if (!t) return;
  previewTemplate.value = null;
  customizeFromCard(t);
}

async function submitReservation(saveDraft) {
  if (submitting.value) return;
  stepTwoError.value = '';
  if (!saveDraft && dateTimeInPast(form.date, form.start)) {
    stepTwoError.value = '预约开始时间已过去，请返回上一步重新选择时段。'; return;
  }
  const template = isTemplateChoice.value ? selectedTemplate.value : null;
  if (isTemplateChoice.value && !template) {
    stepTwoError.value = '所选模板已不可用，请返回上一步重新选择。'; return;
  }
  let layout;
  if (!template) {
    const current = editorRef.value?.getState() || editorState.value;
    if (!current) { stepTwoError.value = '布局编辑器还没有准备好，请返回上一步重试。'; return; }
    editorState.value = current;
    draftCustomLayout.value = deepClone(current.layout);
    if (current.analysis.outOfBounds.length) {
      stepTwoError.value = '布局有元素超出场地边界，请把它们拖回画布内再提交。'; return;
    }
    if (!saveDraft && current.analysis.severeOverlaps.length) {
      stepTwoError.value = '布局中有严重重叠（重叠面积 ≥ 50%），请移开桌椅后再提交，或先保存为草稿。'; return;
    }
    layout = current.layout;
  } else {
    layout = deepClone(template.layout);
  }
  const body = {
    start_time: isoFromInputs(form.date, form.start),
    end_time: isoFromInputs(form.date, form.end),
    party_size: Number(form.party),
    note: form.note.trim(),
    save_as_draft: Boolean(saveDraft),
    template_id: template ? template.id : null,
    layout
  };
  submitting.value = true;
  busyKind.value = saveDraft ? 'draft' : 'submit';
  try {
    let saved;
    if (editReservation.value) saved = await api('/api/reservations/' + editReservation.value.id, { method: 'PATCH', body });
    else saved = await api('/api/reservations', { method: 'POST', body: { ...body, area_type: 'room', room_id: room.value.id } });
    showToast(saveDraft ? '包厢预约草稿已保存。' : '包厢预约已提交，等待商家确认。', 'success');
    await router.push('/reservations/' + saved.id);
  } catch (err) {
    submitting.value = false;
    busyKind.value = '';
    if (err.code === 'room_time_conflict') {
      stepTwoError.value = err.message || '包厢时间冲突：所选时间段已被预约，请更换时间或选择其他包厢。';
      showToast('包厢时间冲突，请更换时段。', 'error');
    } else {
      stepTwoError.value = err.message || '提交失败，请稍后重试。';
    }
  }
}

onMounted(load);
</script>

<template>
  <div class="page">
    <LoadingBlock v-if="loading" text="正在准备包厢预约…" />

    <EmptyState v-else-if="loadError" icon-name="door" title="没有找到这间包厢" :text="loadError">
      <button type="button" class="btn btn--primary" data-retry-room @click="load">
        <AppIcon name="refresh" :size="17" /> 重新加载
      </button>
      <RouterLink to="/rooms" class="btn btn--ghost"><AppIcon name="arrowLeft" :size="17" /> 返回包厢列表</RouterLink>
    </EmptyState>

    <template v-else-if="room">
      <section class="room-hero" :class="'theme-' + room.theme">
        <div>
          <div class="eyebrow">PRIVATE ROOM · 包厢预约</div>
          <h1>{{ room.name }}</h1>
          <p>{{ room.description || '一间等待你们开局的专属包厢。' }}</p>
          <div class="room-hero__stats">
            <span class="chip"><AppIcon name="users" :size="14" />可坐 {{ room.capacity }} 人</span>
            <span class="chip"><AppIcon name="clock" :size="14" />{{ room.open_time }}–{{ room.close_time }}</span>
            <span class="chip"><AppIcon name="layout" :size="14" />{{ room.width }} × {{ room.height }}</span>
            <span class="chip"><AppIcon name="book" :size="14" />{{ formatPrice(room.price) }}</span>
          </div>
        </div>
        <div class="room-hero__art">
          <LayoutPreview :layout="heroLayout" :theme="room.theme" :show-grid="false" :label="room.name + '布置示意'" />
        </div>
      </section>

      <NoticeBox v-if="editReservation" tone="wait" :title="'正在修改预约 #' + editReservation.id" text="修改后提交会重新进入“待商家确认”。" style="margin-bottom:16px;" />
      <NoticeBox v-else-if="editWarning" tone="danger" title="未进入编辑模式" :text="editWarning" style="margin-bottom:16px;" />

      <!-- 第一步：日期、时段、人数与布局来源 -->
      <template v-if="step === 1">
        <div class="booking-shell">
          <div class="booking-main">
            <section class="card card--pad">
              <div class="section-title-sm"><AppIcon name="calendar" :size="19" /> 1 · 选择日期与时段</div>
              <div class="form-grid form-grid--3 mt-2">
                <div class="field">
                  <label for="room-date">日期</label>
                  <input type="date" class="input" id="room-date" :min="dateMin" v-model="form.date" />
                </div>
                <div class="field">
                  <label for="room-start">开场时间</label>
                  <select class="input" id="room-start" v-model="form.start">
                    <option v-for="t in slots" :key="t" :value="t">{{ t }}</option>
                  </select>
                </div>
                <div class="field">
                  <label for="room-end">结束时间</label>
                  <select class="input" id="room-end" v-model="form.end">
                    <option v-for="t in endSlots" :key="t" :value="t">{{ t }}</option>
                  </select>
                </div>
                <div class="field">
                  <label for="room-party">预计人数</label>
                  <input type="number" class="input" id="room-party" min="1" :max="room.capacity" step="1" v-model.number="form.party" />
                  <span class="help-text">本包厢最多 {{ room.capacity }} 人</span>
                </div>
              </div>
              <div id="room-step1-feedback" class="mt-2">
                <div v-if="stepOneError" class="form-error" role="alert"><AppIcon name="alert" :size="18" /> {{ stepOneError }}</div>
              </div>
            </section>

            <section class="section">
              <div class="section__head">
                <div>
                  <div class="eyebrow">LAYOUT</div>
                  <h2 class="section__title">2 · 选择模板，或自行定制</h2>
                  <p class="section__lead">已上架模板由管理员审核。选择模板后会以只读快照提交；也可以在模板副本或空白画布上自由布置。</p>
                </div>
              </div>

              <div v-if="templates.length" class="template-grid">
                <article v-for="t in templates" :key="t.id" class="card template-card" :data-template-card="t.id">
                  <div class="template-card__visual">
                    <LayoutPreview :layout="t.layout" :theme="t.room_theme || 'forest'" :show-grid="false" :label="t.name + '模板预览'" />
                  </div>
                  <div class="template-card__body">
                    <h3 class="template-card__name">{{ t.name }}</h3>
                    <p class="template-card__desc">{{ t.description || '商家已上架的包厢布局模板。' }}</p>
                    <div class="template-card__facts">
                      <span class="chip"><AppIcon name="users" :size="13" />适合 {{ t.capacity }} 人</span>
                      <span class="chip">{{ t.table_count }} 桌 · {{ t.chair_count }} 椅</span>
                    </div>
                    <div class="template-card__actions">
                      <label class="chip chip--brand" style="cursor:pointer;">
                        <input type="radio" name="room-choice" :value="'template:' + t.id" v-model="choice" /> 选择此模板
                      </label>
                      <button type="button" class="btn btn--soft btn--sm" :data-template-preview="t.id" @click="openPreview(t)">
                        <AppIcon name="eye" :size="16" /> 查看大图
                      </button>
                      <button type="button" class="btn btn--ghost btn--sm" :data-template-customize="t.id" @click="customizeFromCard(t)">
                        <AppIcon name="edit" :size="15" /> 以此为底稿定制
                      </button>
                    </div>
                  </div>
                </article>
              </div>
              <NoticeBox v-else tone="info" title="这间包厢暂时没有已上架模板" text="你仍然可以自行定制一份布局后提交预约。" />

              <div class="mt-2">
                <div class="custom-option" id="room-custom-option">
                  <span class="custom-option__icon"><AppIcon name="edit" :size="22" /></span>
                  <div style="flex:1;min-width:210px;">
                    <h3>自行定制布局</h3>
                    <p>从空白画布开始，或复制一份已上架模板作为底稿；进入编辑器后可自由增删、拖动、旋转桌椅。</p>
                    <div class="field mt-1">
                      <label for="room-custom-base">定制起点</label>
                      <select id="room-custom-base" class="input input--sm" :value="customBase" @change="onCustomBaseChange">
                        <option value="blank">空白画布</option>
                        <option v-if="savedCustomLayout" value="saved">当前预约保存的布局</option>
                        <option v-for="t in templates" :key="t.id" :value="'template:' + t.id">模板「{{ t.name }}」的副本</option>
                      </select>
                    </div>
                  </div>
                  <label class="chip chip--brand" style="cursor:pointer;">
                    <input type="radio" name="room-choice" value="custom" v-model="choice" /> 自行定制
                  </label>
                </div>
              </div>
            </section>
          </div>

          <aside class="booking-summary">
            <div class="summary-card">
              <div class="summary-title"><AppIcon name="clipboard" :size="18" /> 预约摘要</div>
              <div class="summary-grid">
                <span class="muted">包厢</span><strong>{{ room.name }}</strong>
                <span class="muted">日期</span><strong id="room-sum-date">{{ fmtDate(form.date) }}</strong>
                <span class="muted">时段</span><strong id="room-sum-time">{{ form.start }}–{{ form.end }}</strong>
                <span class="muted">人数</span><strong id="room-sum-party">{{ form.party }} 人</strong>
                <span class="muted">布置方式</span><strong id="room-sum-choice">{{ choiceSummary }}</strong>
              </div>
              <div class="summary-actions">
                <button type="button" class="btn btn--primary btn--lg btn--block" data-room-next @click="goNext">
                  {{ isTemplateChoice ? '下一步：确认模板布局' : '下一步：进入布局编辑器' }} <AppIcon name="arrowRight" :size="18" />
                </button>
                <RouterLink to="/rooms" class="btn btn--ghost btn--block"><AppIcon name="arrowLeft" :size="17" />返回包厢列表</RouterLink>
              </div>
              <p class="help-text">提交后由商家确认；如时段已被占用，后端会拒绝并说明原因。</p>
            </div>
          </aside>
        </div>
      </template>

      <!-- 第二步：模板快照，或自行定制的 SVG 编辑器 -->
      <template v-else>
        <div v-if="isTemplateChoice && selectedTemplate" class="booking-shell">
          <div class="booking-main">
            <section class="card card--pad">
              <div class="section__head">
                <div>
                  <div class="eyebrow">TEMPLATE SNAPSHOT</div>
                  <h2 class="section__title">{{ selectedTemplate.name }}</h2>
                  <p class="section__lead">{{ selectedTemplate.description || '商家提供的已上架模板。' }}</p>
                </div>
                <span class="badge badge--success">已上架模板</span>
              </div>
              <div class="template-preview-large">
                <LayoutPreview :layout="selectedTemplate.layout" :theme="room.theme" :show-grid="true" :label="selectedTemplate.name + '布局预览'" />
              </div>
              <div class="row mt-2">
                <span class="chip"><AppIcon name="users" :size="14" />模板适合 {{ selectedTemplate.capacity }} 人</span>
                <span class="chip"><AppIcon name="table" :size="14" />{{ selectedTemplateCounts.tables }} 张桌</span>
                <span class="chip"><AppIcon name="chair" :size="14" />{{ selectedTemplateCounts.chairs }} 把椅</span>
              </div>
              <NoticeBox class="mt-2" tone="info" title="使用模板的预约会保存一份布局快照" text="提交后商家看到的就是这份布局。想调整桌椅？点击“以这个模板为底稿定制”即可进入可编辑副本。" />
            </section>

            <section class="card card--pad mt-2">
              <label class="field" for="room-note"><span>给商家的备注（可选）</span></label>
              <textarea id="room-note" class="input" rows="3" maxlength="500" placeholder="例如：需要布置投影、庆祝活动等（不承诺一定满足）。" v-model="form.note" />
            </section>

            <div id="room-step2-feedback" class="mt-2">
              <div v-if="stepTwoError" class="form-error" role="alert"><AppIcon name="alert" :size="18" /> {{ stepTwoError }}</div>
            </div>
          </div>

          <aside class="booking-summary">
            <div class="summary-card">
              <div class="summary-title"><AppIcon name="clipboard" :size="18" /> 预约摘要</div>
              <div class="summary-grid">
                <span class="muted">包厢</span><strong>{{ room.name }}</strong>
                <span class="muted">日期</span><strong>{{ fmtDate(form.date) }}</strong>
                <span class="muted">时段</span><strong>{{ form.start }}–{{ form.end }}</strong>
                <span class="muted">人数</span><strong>{{ form.party }} 人</strong>
                <span class="muted">布置方式</span><strong>模板 · {{ selectedTemplate.name }}</strong>
                <span class="muted">桌椅</span><strong>{{ selectedTemplateCounts.tables }} 桌 · {{ selectedTemplateCounts.chairs }} 椅</strong>
              </div>
              <div class="summary-actions">
                <button type="button" class="btn btn--primary btn--lg btn--block" data-submit-room :disabled="submitDisabled" @click="submitReservation(false)">
                  <AppIcon name="check" :size="18" /> {{ busyKind === 'submit' ? '提交中…' : '提交包厢预约' }}
                </button>
                <button type="button" class="btn btn--soft btn--block" data-save-room-draft :disabled="draftDisabled" @click="submitReservation(true)">
                  {{ busyKind === 'draft' ? '保存中…' : '保存为草稿' }}
                </button>
                <button type="button" class="btn btn--ghost btn--block" data-customize-current @click="customizeCurrent">
                  <AppIcon name="edit" :size="16" /> 以这个模板为底稿定制
                </button>
                <button type="button" class="btn btn--ghost btn--block" data-room-back @click="backToStepOne">
                  <AppIcon name="arrowLeft" :size="17" /> 返回上一步
                </button>
              </div>
              <p class="help-text">确认前不会占用包厢。提交后状态为“待商家确认”。</p>
            </div>
          </aside>
        </div>

        <div v-else class="booking-shell">
          <div class="booking-main">
            <div class="row row--between mb-2">
              <div>
                <div class="eyebrow">CUSTOM LAYOUT</div>
                <h2 class="section__title">定制「{{ room.name }}」的布局</h2>
                <p class="section__lead">底稿：{{ customBaseLabel }}。从工具栏添加桌椅，拖动移动，拖橙色手柄旋转；重叠会高亮，严重重叠或越界不能提交。</p>
              </div>
            </div>

            <section class="editor-panel">
              <div class="editor-panel__head">
                <div>
                  <div class="section-title-sm">布局画布</div>
                  <div class="small muted">SVG 画布 · 10px 网格吸附 · 场地 {{ room.width }} × {{ room.height }}</div>
                </div>
                <div class="row">
                  <span class="chip" data-room-table-count>{{ check.tables }} 张桌</span>
                  <span class="chip" data-room-chair-count>{{ check.chairs }} 把椅</span>
                </div>
              </div>
              <div id="room-editor-mount">
                <LayoutEditor
                  v-if="editorSeed"
                  ref="editorRef"
                  :layout="editorSeed"
                  :width="room.width"
                  :height="room.height"
                  :grid="10"
                  :theme="room.theme"
                  :preserve-base-deletes="false"
                  new-origin="custom"
                  :max-items="120"
                  :aria-label="room.name + '定制布局编辑画布'"
                  @change="onEditorChange"
                />
              </div>
            </section>

            <section class="card card--pad mt-2">
              <label class="field" for="room-note"><span>给商家的备注（可选）</span></label>
              <textarea id="room-note" class="input" rows="3" maxlength="500" placeholder="例如：希望留出投影区、需要靠墙的椅子等。" v-model="form.note" />
            </section>

            <div id="room-step2-feedback" class="mt-2">
              <div v-if="stepTwoError" class="form-error" role="alert"><AppIcon name="alert" :size="18" /> {{ stepTwoError }}</div>
            </div>
          </div>

          <aside class="booking-summary">
            <div class="summary-card">
              <div class="summary-title"><AppIcon name="clipboard" :size="18" /> 预约摘要</div>
              <div class="summary-grid">
                <span class="muted">包厢</span><strong>{{ room.name }}</strong>
                <span class="muted">日期</span><strong>{{ fmtDate(form.date) }}</strong>
                <span class="muted">时段</span><strong>{{ form.start }}–{{ form.end }}</strong>
                <span class="muted">人数</span><strong>{{ form.party }} 人</strong>
                <span class="muted">布置方式</span><strong>自行定制</strong>
              </div>
              <ul class="checklist mt-2" data-room-checklist>
                <li data-room-check-bounds :class="check.boundsClass"><AppIcon :name="check.oob ? 'alert' : 'check'" :size="16" /> {{ check.boundsText }}</li>
                <li data-room-check-overlap :class="check.overlapClass"><AppIcon :name="check.severe || check.overlaps ? 'alert' : 'check'" :size="16" /> {{ check.overlapText }}</li>
                <li data-room-check-count :class="check.countClass"><AppIcon name="table" :size="16" /> {{ check.countText }}</li>
              </ul>
              <div class="summary-actions">
                <button type="button" class="btn btn--primary btn--lg btn--block" data-submit-room :disabled="submitDisabled" @click="submitReservation(false)">
                  <AppIcon name="check" :size="18" /> {{ busyKind === 'submit' ? '提交中…' : '提交包厢预约' }}
                </button>
                <button type="button" class="btn btn--soft btn--block" data-save-room-draft :disabled="draftDisabled" @click="submitReservation(true)">
                  {{ busyKind === 'draft' ? '保存中…' : '保存为草稿' }}
                </button>
                <button type="button" class="btn btn--ghost btn--block" data-room-back @click="backToStepOne">
                  <AppIcon name="arrowLeft" :size="17" /> 返回上一步
                </button>
              </div>
              <p class="help-text">提交后商家会看到这份定制布局的快照，并会检查该包厢时段是否冲突。</p>
            </div>
          </aside>
        </div>
      </template>

      <AppModal :open="!!previewTemplate" :title="previewTemplate?.name || ''" size="lg" @update:open="onPreviewOpen">
        <template v-if="previewTemplate">
          <div class="template-preview-large">
            <LayoutPreview :layout="previewTemplate.layout" :theme="room.theme" :show-grid="true" :label="previewTemplate.name + '大图预览'" />
          </div>
          <p class="muted">{{ previewTemplate.description || '商家已上架的布局模板。' }}</p>
          <div class="row mt-2">
            <span class="chip"><AppIcon name="users" :size="14" />适合 {{ previewTemplate.capacity }} 人</span>
            <span class="chip"><AppIcon name="table" :size="14" />{{ previewCounts.tables }} 张桌</span>
            <span class="chip"><AppIcon name="chair" :size="14" />{{ previewCounts.chairs }} 把椅</span>
          </div>
        </template>
        <template #footer>
          <button type="button" class="btn btn--ghost" data-preview-customize @click="customizeFromPreview">
            <AppIcon name="edit" :size="16" /> 以此为底稿定制
          </button>
          <button type="button" class="btn btn--primary" data-preview-choose @click="chooseFromPreview">
            <AppIcon name="check" :size="17" /> 使用此模板
          </button>
        </template>
      </AppModal>
    </template>
  </div>
</template>
