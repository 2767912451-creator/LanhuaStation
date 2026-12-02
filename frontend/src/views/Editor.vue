<template>
  <div v-if="script">
    <div class="omni-topbar" style="position: static; border-top: none">
      <b style="font-size: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis">{{ script.name }} · 剧本编辑</b>
      <div class="spacer"></div>
      <el-button size="small" @click="$router.push('/studio')">返回列表</el-button>
      <el-button size="small" type="warning" plain @click="exportXlsx">导出 Excel</el-button>
      <el-button size="small" type="primary" :loading="saving" @click="save">保存全部</el-button>
    </div>

    <div class="editor-layout">
      <div class="editor-nav">
        <div v-for="s in sections" :key="s.key" class="item" :class="{ active: current === s.key }" @click="current = s.key">{{ s.label }}</div>
      </div>
      <div class="editor-main">
        <!-- 剧本自检与上下文预估条 -->
        <div class="health-bar">
          <span>上下文预估：<b>~{{ healthCheck.promptChars }}</b> 字（约 {{ healthCheck.estTokens }} tokens）</span>
          <span v-for="w in healthCheck.warnings" :key="w" class="health-warn">⚠ {{ w }}</span>
          <span v-if="healthCheck.warnings.length === 0" class="health-ok">✓ 剧本结构完整</span>
        </div>

        <!-- 版本信息 -->
        <template v-if="current === 'basic'">
          <h2>版本与公开设置</h2>
          <div class="form-row"><label>剧本封面</label>
            <div class="ctrl" style="display: flex; gap: 16px; align-items: center; flex-wrap: wrap">
              <img :src="script.cover" alt="剧本封面" style="width: 96px; height: 128px; object-fit: cover; border-radius: 10px; border: 1px solid var(--omni-border); background: var(--omni-surface)" />
              <div style="display: flex; flex-direction: column; gap: 8px; align-items: flex-start">
                <div style="display: flex; gap: 8px; flex-wrap: wrap">
                  <el-upload :show-file-list="false" :before-upload="onUploadCover" accept=".png,.jpg,.jpeg,.webp,.gif">
                    <el-button size="small" type="primary" plain :loading="uploadingCover">📷 上传本地图片</el-button>
                  </el-upload>
                  <el-button size="small" plain :disabled="uploadingCover" @click="onResetCover">恢复默认封面</el-button>
                </div>
                <div style="font-size: 12px; color: var(--omni-text-2)">支持 PNG / JPG / WebP / GIF，最大 5MB（上传后立即生效）</div>
              </div>
            </div>
          </div>
          <div class="form-row"><label>剧本名称</label><div class="ctrl"><el-input v-model="script.name" @input="dirty = true" /></div></div>
          <div class="form-row"><label>作者</label><div class="ctrl"><el-input v-model="script.author" @input="dirty = true" /></div></div>
          <div class="form-row"><label>公开游玩</label><div class="ctrl">
            <el-switch v-model="script.isPublic" @change="dirty = true" active-text="公开（他人可玩，不可看详情/导出）" inactive-text="仅自己可见" />
          </div></div>
          <div class="form-row"><label>分类</label><div class="ctrl">
            <el-select v-model="script.category" @change="dirty = true"><el-option v-for="c in CATEGORIES" :key="c" :label="'分类 - ' + c" :value="c" /></el-select>
          </div></div>
          <div class="form-row"><label>标签</label><div class="ctrl"><el-input v-model="tagsText" placeholder="多个标签用空格或逗号分隔" /></div></div>
          <div class="form-row"><label>版本名称</label><div class="ctrl"><el-input v-model="script.version.name" @input="dirty = true" /></div></div>
          <div class="form-row"><label>版本描述</label><div class="ctrl"><el-input v-model="script.version.description" type="textarea" :rows="3" @input="dirty = true" /></div></div>
          <div class="form-row"><label>剧本简介（支持 Markdown）</label><div class="ctrl"><el-input v-model="script.description" type="textarea" :rows="5" @input="dirty = true" /></div></div>
        </template>

        <!-- 世界设定 -->
        <template v-else-if="current === 'world'">
          <h2>世界设定</h2>
          <div class="form-row"><label>开局时间</label><div class="ctrl"><el-input v-model="script.version.startTime" placeholder="如 2010-07-28 11:43:00" @input="dirty = true" /></div></div>
          <div class="form-row">
            <label>世界背景</label>
            <div class="ctrl">
              <el-input v-model="script.version.worldBackground" type="textarea" :rows="24" placeholder="整个世界的设定、规则、禁则、输出格式要求……（即驱动 AI 的核心长文本）" @input="dirty = true" />
              <div style="color: var(--omni-text-2); font-size: 12px; margin-top: 6px">{{ (script.version.worldBackground || '').length }} 字</div>
            </div>
          </div>
        </template>

        <!-- 规则配置 -->
        <template v-else-if="current === 'rules'">
          <h2>规则配置</h2>
          <div class="form-row"><label>骰子检定</label><div class="ctrl"><el-switch v-model="script.version.diceDefault" @change="dirty = true" /> <span style="color: var(--omni-text-2); font-size: 13px; margin-left: 10px">默认开启时，每回合系统预掷骰并注入推演</span></div></div>
          <div class="form-row"><label>玩家自主开关骰子</label><div class="ctrl"><el-switch v-model="script.version.dicePlayerToggle" @change="dirty = true" /></div></div>
          <div class="form-row"><label>固定开局</label><div class="ctrl"><el-switch v-model="script.version.fixedOpenDefault" @change="dirty = true" /> <span style="color: var(--omni-text-2); font-size: 13px; margin-left: 10px">开启时第一回合使用下方"固定开局内容"</span></div></div>
          <div class="form-row"><label>玩家自主开关固定开局</label><div class="ctrl"><el-switch v-model="script.version.fixedOpenPlayerToggle" @change="dirty = true" /></div></div>
        </template>

        <!-- 固定开局内容 -->
        <template v-else-if="current === 'opening'">
          <h2>固定开局内容</h2>
          <div class="form-row"><label>固定开局描述</label><div class="ctrl"><el-input v-model="script.fixedOpenings.description" type="textarea" :rows="10" @input="dirty = true" /></div></div>
          <div class="form-row" style="flex-direction: column">
            <label style="width: auto; margin-bottom: 10px">开局选项（选项 → 后果说明）</label>
            <div class="ctrl" style="width: 100%">
              <EditTable
                :columns="[
                  { key: 'option', label: '选项', type: 'textarea', minWidth: 260 },
                  { key: 'consequence', label: '后果（仅作者与AI可见）', type: 'textarea', minWidth: 300 },
                ]"
                :rows="script.fixedOpenings.options"
                :new-row="() => ({ option: '', consequence: '' })"
                @changed="dirty = true"
              />
            </div>
          </div>
        </template>

        <!-- 随机机制 -->
        <template v-else-if="current === 'random'">
          <h2>随机机制</h2>
          <div class="form-row" style="flex-direction: column">
            <label style="width: auto; margin-bottom: 10px">机制</label>
            <div class="ctrl" style="width: 100%">
              <EditTable
                :columns="[
                  { key: 'name', label: '名称', minWidth: 140 },
                  { key: 'note', label: '补充说明', type: 'textarea', minWidth: 220 },
                  { key: 'timing', label: '生效时机', type: 'textarea', minWidth: 160 },
                  { key: 'diceCount', label: '骰子数量', type: 'number', width: 100 },
                  { key: 'diceFaces', label: '骰子面数', type: 'number', width: 100 },
                  { key: 'modifier', label: '修正值', type: 'number', width: 90 },
                ]"
                :rows="script.randomMechanics"
                :new-row="() => ({ name: '新检定', note: '', timing: '', diceCount: 1, diceFaces: 20, modifier: 0 })"
                @changed="dirty = true"
              />
            </div>
          </div>
          <div class="form-row" style="flex-direction: column">
            <label style="width: auto; margin-bottom: 10px">结果区间（命中说明）</label>
            <div class="ctrl" style="width: 100%">
              <EditTable
                :columns="[
                  { key: 'mechName', label: '随机项名称', minWidth: 150 },
                  { key: 'min', label: '最小值（含）', type: 'number', width: 110 },
                  { key: 'max', label: '最大值（含）', type: 'number', width: 110 },
                  { key: 'hit', label: '命中说明', type: 'textarea', minWidth: 300 },
                ]"
                :rows="script.randomRanges"
                :new-row="() => ({ mechName: '', min: 1, max: 20, hit: '' })"
                @changed="dirty = true"
              />
            </div>
          </div>
        </template>

        <!-- 实体名录 -->
        <template v-else-if="current === 'entities'">
          <h2>实体名录</h2>
          <EditTable
            filter-key="group"
            filter-label="实体组"
            :page-size="50"
            :columns="[
              { key: 'group', label: '实体组', width: 100 },
              { key: 'name', label: '实体名称', minWidth: 130 },
              { key: 'isPlayer', label: '玩家', type: 'bool', width: 70 },
              { key: 'hidden', label: '隐藏', type: 'bool', width: 70 },
              { key: 'attrGroup', label: '属性组', width: 110 },
              { key: 'attrName', label: '属性名称', width: 110 },
              { key: 'value', label: '属性初始值', type: 'textarea', minWidth: 260 },
              { key: 'rule', label: '属性规则（仅AI/作者可见）', type: 'textarea', minWidth: 160 },
            ]"
            :rows="script.entities"
            :new-row="() => ({ group: '人物', name: '', isPlayer: false, hidden: false, attrGroup: '基本信息', attrName: '', value: '', rule: '' })"
            @changed="dirty = true"
          />
        </template>

        <!-- 持续状态 -->
        <template v-else-if="current === 'states'">
          <h2>持续状态（账本）</h2>
          <EditTable
            :columns="[
              { key: 'title', label: '标题', minWidth: 130 },
              { key: 'desc', label: 'AI职责/协议说明', type: 'textarea', minWidth: 380 },
              { key: 'expire', label: '过期时间', width: 130 },
              { key: 'hidden', label: '隐藏', type: 'bool', width: 70 },
            ]"
            :rows="script.states"
            :new-row="() => ({ title: '', desc: '', expire: '', hidden: false })"
            @changed="dirty = true"
          />
        </template>

        <!-- 循环事件 -->
        <template v-else-if="current === 'loop'">
          <h2>循环事件</h2>
          <EditTable
            :columns="[
              { key: 'title', label: '标题', minWidth: 140 },
              { key: 'desc', label: '描述', type: 'textarea', minWidth: 360 },
              { key: 'freqUnit', label: '频率单位', width: 100 },
              { key: 'freqValue', label: '频率值', type: 'number', width: 90 },
              { key: 'nextTrigger', label: '下次触发', width: 150 },
              { key: 'expire', label: '过期时间', width: 130 },
            ]"
            :rows="script.loopEvents"
            :new-row="() => ({ title: '', desc: '', freqUnit: '天', freqValue: 1, nextTrigger: '', expire: '' })"
            @changed="dirty = true"
          />
        </template>

        <!-- 剧情点 -->
        <template v-else-if="current === 'plots'">
          <h2>一次性剧情点</h2>
          <EditTable
            :columns="[
              { key: 'title', label: '标题', minWidth: 160 },
              { key: 'desc', label: '描述', type: 'textarea', minWidth: 400 },
              { key: 'triggerTime', label: '触发时间', width: 160 },
            ]"
            :rows="script.plotPoints"
            :new-row="() => ({ title: '', desc: '', triggerTime: '', status: '未触发' })"
            @changed="dirty = true"
          />
        </template>

        <!-- 词条库 -->
        <template v-else-if="current === 'lexicon'">
          <h2>词条库（图鉴）</h2>
          <EditTable
            :columns="[
              { key: 'title', label: '词条标题', minWidth: 150 },
              { key: 'desc', label: '描述', type: 'textarea', minWidth: 420 },
              { key: 'visible', label: '初始可见', type: 'bool', width: 90 },
              { key: 'order', label: '顺序', type: 'number', width: 80 },
              { key: 'image', label: '图片标识', width: 140 },
            ]"
            :rows="script.lexicon"
            :new-row="() => ({ title: '', desc: '', visible: false, order: script.lexicon.length + 1, image: '' })"
            @changed="dirty = true"
          />
        </template>

        <!-- 预设行动 -->
        <template v-else-if="current === 'actions'">
          <h2>预设行动</h2>
          <EditTable
            :columns="[
              { key: 'name', label: '名称', minWidth: 140 },
              { key: 'content', label: '内容', type: 'textarea', minWidth: 380 },
              { key: 'note', label: '说明', type: 'textarea', minWidth: 160 },
              { key: 'type', label: '类型', width: 110 },
            ]"
            :rows="script.presetActions"
            :new-row="() => ({ name: '', content: '', note: '', type: '' })"
            @changed="dirty = true"
          />
        </template>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { onBeforeRouteLeave, useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api, CATEGORIES } from '../api';
import EditTable from '../components/EditTable.vue';

const props = defineProps({ id: String });
const router = useRouter();
const script = ref(null);
const saving = ref(false);
const uploadingCover = ref(false);
const dirty = ref(false);
const current = ref('basic');
const sections = [
  { key: 'basic', label: '版本信息' },
  { key: 'world', label: '世界设定' },
  { key: 'rules', label: '规则配置' },
  { key: 'opening', label: '固定开局内容' },
  { key: 'random', label: '随机机制' },
  { key: 'entities', label: '实体名录' },
  { key: 'states', label: '持续状态' },
  { key: 'loop', label: '循环事件' },
  { key: 'plots', label: '剧情点' },
  { key: 'lexicon', label: '词条库' },
  { key: 'actions', label: '预设行动' },
];

const healthCheck = computed(() => {
  const s = script.value;
  if (!s) return { promptChars: 0, estTokens: 0, warnings: [] };
  const warnings = [];
  if (!String(s.version?.worldBackground || '').trim()) warnings.push('世界背景为空');
  const hasPlayer = (s.entities || []).some((e) => e.isPlayer || e.group === '玩家' || e.group === '玩家主控面板');
  if (!hasPlayer) warnings.push('未标记玩家主控实体');
  if (s.version?.fixedOpenDefault !== false && !String(s.fixedOpenings?.description || '').trim()) {
    warnings.push('开启了固定开局但未填写开局描述');
  }
  const rangeMechs = new Set((s.randomRanges || []).map((r) => r.mechName));
  for (const m of s.randomMechanics || []) {
    if (!rangeMechs.has(m.name)) {
      warnings.push(`随机机制「${m.name}」缺少命中区间`);
      break;
    }
  }
  let chars = (s.version?.worldBackground || '').length;
  for (const e of s.entities || []) {
    if (!e.hidden) chars += (e.name || '').length + (e.attrName || '').length + (e.value || '').length + (e.rule || '').length + 8;
  }
  for (const st of s.states || []) chars += (st.title || '').length + (st.desc || '').length + 12;
  for (const p of s.plotPoints || []) chars += (p.title || '').length + (p.desc || '').length + 12;
  chars += 900; // 协议与输出格式文本
  return { promptChars: chars, estTokens: Math.round(chars * 1.15), warnings };
});

const tagsText = computed({
  get: () => (script.value ? script.value.tags.join('，') : ''),
  set: (v) => {
    script.value.tags = String(v).split(/[\s,，]+/).filter(Boolean);
    dirty.value = true;
  },
});

function exportXlsx() {
  window.open(api.exportXlsx(props.id), '_blank');
}

async function onUploadCover(file) {
  if (file.size > 5 * 1024 * 1024) {
    ElMessage.warning('图片大小不能超过 5MB');
    return false;
  }
  uploadingCover.value = true;
  try {
    const r = await api.uploadCover(props.id, file);
    script.value.cover = r.cover;
    ElMessage.success('封面已更新');
  } catch (e) {
    ElMessage.error(e.message || '上传失败');
  } finally {
    uploadingCover.value = false;
  }
  return false;
}

async function onResetCover() {
  uploadingCover.value = true;
  try {
    const r = await api.resetCover(props.id);
    script.value.cover = r.cover;
    ElMessage.success('已恢复默认渐变封面');
  } catch (e) {
    ElMessage.error(e.message || '操作失败');
  } finally {
    uploadingCover.value = false;
  }
}

async function save() {
  saving.value = true;
  try {
    await api.updateScript(props.id, script.value);
    dirty.value = false;
    ElMessage.success('已保存');
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    saving.value = false;
  }
}

onMounted(async () => {
  try {
    script.value = await api.getScriptForEdit(props.id);
    if (script.value.isPublic === undefined) script.value.isPublic = true;
    if (!script.value.fixedOpenings) script.value.fixedOpenings = { description: '', options: [] };
    for (const k of ['randomMechanics', 'randomRanges', 'entities', 'states', 'loopEvents', 'plotPoints', 'lexicon', 'presetActions']) {
      if (!Array.isArray(script.value[k])) script.value[k] = [];
    }
    if (!script.value.version) script.value.version = {};
  } catch (e) {
    ElMessage.error(e.message || '无权编辑此剧本');
    router.replace('/script/' + props.id);
  }
});

onBeforeRouteLeave(async () => {
  if (!dirty.value) return true;
  try {
    await ElMessageBox.confirm('当前有未保存的修改，确定离开吗？', '提示', {
      confirmButtonText: '离开',
      cancelButtonText: '留下',
      type: 'warning',
    });
    return true;
  } catch (e) {
    return false;
  }
});
</script>
