<template>
  <div style="max-width: 820px; margin: 0 auto; padding: 24px 16px 80px" v-if="loaded">
    <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 18px; flex-wrap: wrap">
      <h2 style="margin: 0">设置</h2>
      <div style="flex: 1"></div>
      <el-button size="small" round @click="$router.push('/guide')">📖 查看新手教程</el-button>
    </div>

    <div v-if="!authState.user" class="omni-card" style="padding: 18px 20px; margin-bottom: 18px; display: flex; align-items: center; gap: 12px; flex-wrap: wrap">
      <div style="flex: 1; font-size: 13.5px; color: var(--omni-text-2)">
        当前未登录。请先登录/注册账号，再配置你自己的多套 AI 接口与显示偏好。
      </div>
      <el-button type="primary" size="small" round @click="openAuthModal()">登录 / 注册</el-button>
    </div>

    <div v-else-if="siteAiAvailable" class="omni-card" style="padding: 14px 18px; margin-bottom: 18px; border-color: rgba(232, 162, 59, 0.45); font-size: 13px; color: var(--omni-text-2)">
      ✨ 管理员已为你开放<b>共享 API</b>（{{ sharedAiLabel }}），游玩时可直接在输入框旁切换使用；你也可以在下方配置多个自己的 API 方案随时切模型。
    </div>

    <div v-else-if="hasApiConfigured" class="omni-card" style="padding: 12px 18px; margin-bottom: 18px; border-color: rgba(103, 194, 58, 0.45); font-size: 13px; color: #67c23a">
      ✓ 已配置 {{ aiProfiles.length || 1 }} 套个人 AI 方案，游玩时可随时在输入栏切换不同模型。
    </div>

    <div v-else class="omni-card" style="padding: 14px 18px; margin-bottom: 18px; border-color: rgba(232, 162, 59, 0.55); background: rgba(232, 162, 59, 0.08); font-size: 13px; color: var(--omni-text)">
      ⚠ 你还没有配置个人 API，也暂无可用共享方案。请点击下方「＋ 新增个人 API 方案」填写接口地址、Key 与模型名。
    </div>

    <!-- 多个人 API 方案库 -->
    <div class="omni-card" style="padding: 20px 24px; margin-bottom: 18px">
      <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 12px">
        <div>
          <h3 style="margin: 0">🤖 我的 API 方案库（可配置多个，游玩时随时切换模型）</h3>
          <div style="font-size: 12.5px; color: var(--omni-text-2); margin-top: 4px">
            个人方案完全独立保存，仅自己可用、不会自动公开给他人；每个方案可单独设定模型、历史回合数与控费策略。
          </div>
        </div>
        <el-button type="primary" size="small" :disabled="!authState.user" @click="openProfileDialog(null)">＋ 新增 API 方案</el-button>
      </div>

      <div v-if="aiProfiles.length === 0" style="padding: 18px; text-align: center; color: var(--omni-text-2); border: 1px dashed var(--omni-border); border-radius: 10px; font-size: 13px">
        暂未添加个人 API 方案，点击右上角「＋ 新增 API 方案」添加你的第一个模型接口。
      </div>

      <div v-else class="profile-grid">
        <div
          v-for="p in aiProfiles"
          :key="p.id"
          class="profile-card"
          :class="{ active: activeAiKey === 'personal:' + p.id }"
        >
          <div class="p-top">
            <div class="p-name">{{ p.name || p.model || '未命名方案' }}</div>
            <span v-if="activeAiKey === 'personal:' + p.id" class="p-badge active">当前选用</span>
            <span v-else-if="p.ready" class="p-badge ready">就绪</span>
            <span v-else class="p-badge warn">待填Key</span>
          </div>
          <div class="p-meta">
            <div><b>模型：</b>{{ p.model || '—' }}</div>
            <div class="ellipsis" :title="p.baseURL"><b>接口：</b>{{ p.baseURL || '—' }}</div>
            <div><b>Key：</b>{{ p.keyMask || '未填写' }} · {{ p.stream !== false ? '流式' : '非流式' }}</div>
            <div><b>策略：</b>{{ modeName(p.entityMode) }} · 历史 {{ p.historyTurns === 0 ? '全部' : `${p.historyTurns}轮` }} · 上限 {{ p.maxTokens }}</div>
          </div>
          <div v-if="balanceMap[p.id]" class="balance-pill" :class="{ ok: balanceMap[p.id].ok, warn: !balanceMap[p.id].ok }">
            <template v-if="balanceMap[p.id].ok">
              💰 {{ balanceMap[p.id].summary }}
              <span v-if="balanceMap[p.id].expiresAt > 0"> · 有效期至 {{ fmtExpire(balanceMap[p.id].expiresAt) }}</span>
            </template>
            <template v-else>⚠️ {{ balanceMap[p.id].error }}</template>
          </div>
          <div class="p-actions">
            <el-button
              v-if="activeAiKey !== 'personal:' + p.id"
              size="small"
              type="primary"
              plain
              :disabled="!p.ready"
              @click="useProfile(p)"
            >设为当前</el-button>
            <el-button size="small" :loading="testingId === p.id" @click="testSavedProfile(p)">测试</el-button>
            <el-button size="small" :loading="checkingBalanceId === p.id" :disabled="!p.ready" @click="checkProfileBalance(p)">💰 查余额</el-button>
            <el-button size="small" plain @click="openProfileDialog(p)">编辑</el-button>
            <el-button size="small" type="danger" plain @click="removeProfile(p)">删除</el-button>
          </div>
        </div>
      </div>

      <div v-if="isAdmin" style="margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--omni-border); display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap">
        <span style="font-size: 12.5px; color: var(--omni-text-2)">👑 你是管理员：如需创建专门给其他玩家开启的不同共享 API，请前往管理员后台独立配置。</span>
        <el-button size="small" type="primary" plain @click="$router.push('/admin')">前往后台管理共享 API</el-button>
      </div>
    </div>

    <!-- 阅读显示 -->
    <div class="omni-card" style="padding: 20px 24px; margin-bottom: 18px">
      <h3 style="margin: 0 0 14px">阅读显示</h3>
      <div class="form-row"><label>主题</label>
        <div class="ctrl"><el-radio-group v-model="display.theme"><el-radio-button value="dark">夜间</el-radio-button><el-radio-button value="light">白天</el-radio-button></el-radio-group></div>
      </div>
      <div class="form-row"><label>内容字号</label><div class="ctrl"><el-slider v-model="display.fontSize" :min="14" :max="22" show-input /></div></div>
      <div class="form-row"><label>内容字体</label><div class="ctrl"><el-radio-group v-model="display.fontFamily"><el-radio-button value="system">系统字体</el-radio-button><el-radio-button value="serif">宋体</el-radio-button></el-radio-group></div></div>
      <div class="form-row"><label>行距</label><div class="ctrl"><el-radio-group v-model="display.lineHeight"><el-radio-button value="compact">紧凑</el-radio-button><el-radio-button value="normal">标准</el-radio-button><el-radio-button value="loose">宽松</el-radio-button></el-radio-group></div></div>
      <div class="form-row"><label>游玩页背景图</label><div class="ctrl"><el-radio-group v-model="display.showBackground"><el-radio-button :value="true">有背景图就显示</el-radio-button><el-radio-button :value="false">始终不显示</el-radio-button></el-radio-group></div></div>
      <div style="text-align: right; margin-top: 10px">
        <el-button type="primary" :loading="saving" @click="saveDisplay">保存显示设置</el-button>
      </div>
    </div>

    <!-- 新增 / 编辑个人 API 方案弹窗 -->
    <el-dialog v-model="profileDialog" :title="form.id ? '编辑个人 API 方案' : '新增个人 API 方案'" width="540px" class="mobile-dialog">
      <el-form label-position="top">
        <el-form-item label="方案名称（游玩时在下拉列表显示此名）">
          <el-input v-model="form.name" placeholder="例如：Gemini 4 精推 / DeepSeek 日常 / Flash 省钱" />
        </el-form-item>
        <el-form-item label="接口地址 baseURL（OpenAI 兼容协议）">
          <el-input v-model="form.baseURL" placeholder="https://api.deepseek.com 或 https://generativelanguage.googleapis.com/v1beta/openai" />
          <div class="setting-hint">DeepSeek：`https://api.deepseek.com`；Gemini：`https://generativelanguage.googleapis.com/v1beta/openai`；中转站一般到 `/v1`</div>
        </el-form-item>
        <el-form-item :label="form.id && form.hasKey ? 'API Key（留空则保留原密钥）' : 'API Key'">
          <el-input v-model="form.apiKey" type="password" show-password :placeholder="form.id && form.hasKey ? '留空表示继续使用原密钥；输入新 Key 将覆盖' : 'sk-...（仅自己可见）'" />
        </el-form-item>
        <el-form-item label="模型名">
          <el-input v-model="form.model" placeholder="deepseek-chat / gemini-2.5-flash / gemini-4-hydrogen / ..." />
        </el-form-item>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px">
          <el-form-item label="温度">
            <el-input-number v-model="form.temperature" :min="0" :max="2" :step="0.1" style="width: 100%" />
          </el-form-item>
          <el-form-item label="最大输出 tokens">
            <el-input-number v-model="form.maxTokens" :min="512" :max="65536" :step="1024" style="width: 100%" />
          </el-form-item>
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px">
          <el-form-item label="携带最近历史回合数（0=全量）">
            <el-input-number v-model="form.historyTurns" :min="0" :max="100" :step="1" style="width: 100%" />
          </el-form-item>
          <el-form-item label="实体上下文">
            <el-select v-model="form.entityMode" style="width: 100%">
              <el-option label="full 全量读全（推荐，协议/实体/状态全读）" value="full" />
              <el-option label="lite 均衡精简（长属性适当压缩）" value="lite" />
              <el-option label="eco 超省控费（仅展本幕相关实体）" value="eco" />
            </el-select>
          </el-form-item>
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px">
          <el-form-item label="流式输出">
            <el-radio-group v-model="form.stream">
              <el-radio-button :value="true">开启</el-radio-button>
              <el-radio-button :value="false">关闭</el-radio-button>
            </el-radio-group>
          </el-form-item>
          <el-form-item label="减少思考耗费（lowThinking）">
            <el-switch v-model="form.lowThinking" active-text="省费开启" inactive-text="全思考" />
          </el-form-item>
        </div>
      </el-form>
      <div v-if="formTestResult" :style="{ color: formTestResult.ok ? '#67c23a' : 'var(--omni-danger)', fontSize: '13px', marginBottom: '8px' }">
        {{ formTestResult.ok ? '✓ 连通成功：' + formTestResult.reply : '✗ ' + formTestResult.error }}
      </div>
      <div v-if="formBalanceResult" :style="{ color: formBalanceResult.ok ? '#67c23a' : '#e6a23c', fontSize: '13px', marginBottom: '8px' }">
        {{ formBalanceResult.ok ? '💰 ' + formBalanceResult.summary : '⚠️ ' + formBalanceResult.error }}
      </div>
      <template #footer>
        <el-button :loading="formTesting" @click="testFormProfile">测试连通</el-button>
        <el-button :loading="formCheckingBalance" @click="checkFormBalance">💰 查余额</el-button>
        <el-button @click="profileDialog = false">取消</el-button>
        <el-button type="primary" :loading="savingProfile" @click="saveProfile">保存方案</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { onMounted, reactive, ref, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api } from '../api';
import { appSettings, applyDisplayVars, applyTheme, authState, loadAppSettings, openAuthModal, refreshAuth } from '../state';

const loaded = ref(false);
const saving = ref(false);
const testingId = ref('');
const checkingBalanceId = ref('');
const balanceMap = reactive({});
const hasApiConfigured = ref(false);
const siteAiAvailable = ref(false);
const sharedAiLabel = ref('');
const isAdmin = ref(false);
const aiProfiles = ref([]);
const activeAiKey = ref('');
const display = reactive({ theme: 'dark', fontSize: 17, fontFamily: 'system', lineHeight: 'normal', showBackground: true });

const profileDialog = ref(false);
const savingProfile = ref(false);
const formTesting = ref(false);
const formTestResult = ref(null);
const formCheckingBalance = ref(false);
const formBalanceResult = ref(null);
const form = reactive({
  id: '',
  name: '',
  baseURL: '',
  apiKey: '',
  hasKey: false,
  model: '',
  temperature: 0.9,
  maxTokens: 8192,
  historyTurns: 2,
  entityMode: 'eco',
  lowThinking: true,
  stream: true,
});

function modeName(m) {
  return { eco: '超省eco', lite: '均衡lite', full: '全量full' }[m] || m || 'eco';
}

function applyServerSettings(s) {
  Object.assign(appSettings.ai, s.ai || {});
  Object.assign(appSettings.display, s.display || {});
  Object.assign(display, s.display || {});
  appSettings.hasApiConfigured = !!s.hasApiConfigured;
  appSettings.siteAiAvailable = !!s.siteAiAvailable;
  appSettings.sharedAiLabel = s.sharedAiLabel || '';
  appSettings.isAdmin = !!s.isAdmin;
  appSettings.activeAiKey = s.activeAiKey || '';
  appSettings.aiProfiles = Array.isArray(s.aiProfiles) ? s.aiProfiles : [];
  appSettings.availableModels = Array.isArray(s.availableModels) ? s.availableModels : [];
  appSettings.loaded = true;

  hasApiConfigured.value = !!s.hasApiConfigured;
  siteAiAvailable.value = !!s.siteAiAvailable;
  sharedAiLabel.value = s.sharedAiLabel || '';
  isAdmin.value = !!s.isAdmin;
  aiProfiles.value = appSettings.aiProfiles;
  activeAiKey.value = appSettings.activeAiKey;
}

async function load() {
  await refreshAuth();
  const s = await loadAppSettings(true);
  applyServerSettings(s);
  loaded.value = true;
}

function openProfileDialog(p) {
  formTestResult.value = null;
  formBalanceResult.value = null;
  if (p) {
    form.id = p.id;
    form.name = p.name || '';
    form.baseURL = p.baseURL || '';
    form.apiKey = '';
    form.hasKey = !!p.hasKey;
    form.model = p.model || '';
    form.temperature = Number(p.temperature ?? 0.9);
    form.maxTokens = Number(p.maxTokens || 16384);
    form.historyTurns = Number(p.historyTurns ?? 3);
    form.entityMode = p.entityMode || 'full';
    form.lowThinking = p.lowThinking !== false;
    form.stream = p.stream !== false;
  } else {
    form.id = '';
    form.name = '';
    form.baseURL = 'https://api.deepseek.com';
    form.apiKey = '';
    form.hasKey = false;
    form.model = 'deepseek-chat';
    form.temperature = 0.9;
    form.maxTokens = 16384;
    form.historyTurns = 3;
    form.entityMode = 'full';
    form.lowThinking = true;
    form.stream = true;
  }
  profileDialog.value = true;
}

async function saveProfile() {
  savingProfile.value = true;
  try {
    const saved = await api.savePersonalProfile({ ...form, setActive: !activeAiKey.value });
    applyServerSettings(saved);
    profileDialog.value = false;
    ElMessage.success('个人 API 方案已保存');
  } catch (e) {
    ElMessage.error(e.message || '保存失败');
  } finally {
    savingProfile.value = false;
  }
}

async function useProfile(p) {
  try {
    const saved = await api.selectModel('personal:' + p.id);
    applyServerSettings(saved);
    ElMessage.success(`已切换当前主力模型为：${p.name || p.model}`);
  } catch (e) {
    ElMessage.error(e.message || '切换失败');
  }
}

async function removeProfile(p) {
  try {
    await ElMessageBox.confirm(`确认删除个人 API 方案「${p.name || p.model}」吗？`, '删除方案', { type: 'warning' });
    const saved = await api.deletePersonalProfile(p.id);
    applyServerSettings(saved);
    ElMessage.success('已删除');
  } catch (e) {
    if (e !== 'cancel' && e?.message) ElMessage.error(e.message);
  }
}

async function testSavedProfile(p) {
  testingId.value = p.id;
  try {
    const r = await api.testAI({ profileId: p.id });
    if (r.ok) ElMessage.success('连通成功：' + r.reply);
    else ElMessage.error('连通失败：' + r.error);
  } catch (e) {
    ElMessage.error(e.message || '测试失败');
  } finally {
    testingId.value = '';
  }
}

async function testFormProfile() {
  formTesting.value = true;
  formTestResult.value = null;
  try {
    formTestResult.value = await api.testAI({ profileId: form.id, ai: { ...form } });
  } catch (e) {
    formTestResult.value = { ok: false, error: e.message };
  } finally {
    formTesting.value = false;
  }
}

function fmtExpire(ts) {
  const ms = Number(ts) < 1e12 ? Number(ts) * 1000 : Number(ts);
  if (!Number.isFinite(ms) || ms <= 0) return '';
  return new Date(ms).toLocaleDateString('zh-CN');
}

async function checkProfileBalance(p) {
  checkingBalanceId.value = p.id;
  try {
    const r = await api.checkPersonalBalance({ profileId: p.id });
    balanceMap[p.id] = r;
    if (r.ok) ElMessage.success(r.summary);
    else ElMessage.warning(r.error || '无法获取余额');
  } catch (e) {
    const err = { ok: false, error: e.message || '查余额失败' };
    balanceMap[p.id] = err;
    ElMessage.error(err.error);
  } finally {
    if (checkingBalanceId.value === p.id) checkingBalanceId.value = '';
  }
}

async function checkFormBalance() {
  formCheckingBalance.value = true;
  formBalanceResult.value = null;
  try {
    const r = await api.checkPersonalBalance({ profileId: form.id, ai: { ...form } });
    formBalanceResult.value = r;
    if (form.id) balanceMap[form.id] = r;
  } catch (e) {
    formBalanceResult.value = { ok: false, error: e.message || '查余额失败' };
  } finally {
    formCheckingBalance.value = false;
  }
}

async function saveDisplay() {
  if (!authState.user) {
    applyTheme(display.theme);
    applyDisplayVars(display);
    ElMessage.info('请先登录后再持久化保存设置');
    openAuthModal();
    return;
  }
  saving.value = true;
  try {
    const saved = await api.saveSettings({ display: { ...display } });
    applyServerSettings(saved);
    applyTheme(display.theme);
    applyDisplayVars(display);
    ElMessage.success('显示设置已保存');
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    saving.value = false;
  }
}

watch(() => authState.user, load);
onMounted(load);
</script>

<style scoped>
.profile-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 12px;
}
.profile-card {
  background: var(--omni-bg-2, rgba(255, 255, 255, 0.03));
  border: 1px solid var(--omni-border);
  border-radius: 12px;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.profile-card.active {
  border-color: rgba(232, 162, 59, 0.65);
  box-shadow: 0 0 0 1px rgba(232, 162, 59, 0.25);
}
.p-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.p-name {
  font-weight: 700;
  font-size: 14px;
}
.p-badge {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--omni-border);
}
.p-badge.active { background: rgba(232, 162, 59, 0.16); border-color: rgba(232, 162, 59, 0.6); color: var(--omni-accent); }
.p-badge.ready { border-color: rgba(103, 194, 58, 0.5); color: #67c23a; }
.p-badge.warn { border-color: rgba(230, 162, 60, 0.5); color: #e6a23c; }
.p-meta {
  font-size: 12.5px;
  color: var(--omni-text-2);
  line-height: 1.6;
}
.ellipsis {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.p-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: auto;
  padding-top: 4px;
}
.balance-pill {
  font-size: 12px;
  padding: 5px 9px;
  border-radius: 8px;
  border: 1px solid var(--omni-border);
  line-height: 1.45;
  word-break: break-word;
}
.balance-pill.ok {
  background: rgba(103, 194, 58, 0.1);
  border-color: rgba(103, 194, 58, 0.4);
  color: #67c23a;
}
.balance-pill.warn {
  background: rgba(230, 162, 60, 0.08);
  border-color: rgba(230, 162, 60, 0.4);
  color: #e6a23c;
}
</style>
