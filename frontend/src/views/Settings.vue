<template>
  <div style="max-width: 780px; margin: 0 auto; padding: 24px 16px 80px" v-if="loaded">
    <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 18px; flex-wrap: wrap">
      <h2 style="margin: 0">设置</h2>
      <div style="flex: 1"></div>
      <el-button size="small" round @click="$router.push('/guide')">📖 查看新手教程</el-button>
    </div>

    <div v-if="!authState.user" class="omni-card" style="padding: 18px 20px; margin-bottom: 18px; display: flex; align-items: center; gap: 12px; flex-wrap: wrap">
      <div style="flex: 1; font-size: 13.5px; color: var(--omni-text-2)">
        当前未登录。请先登录/注册账号，再配置你自己的 AI 接口与显示偏好。
      </div>
      <el-button type="primary" size="small" round @click="openAuthModal()">登录 / 注册</el-button>
    </div>

    <div v-else-if="hasApiConfigured" class="omni-card" style="padding: 12px 18px; margin-bottom: 18px; border-color: rgba(103, 194, 58, 0.45); font-size: 13px; color: #67c23a">
      ✓ 已配置个人 AI 接口，可直接游玩所有公开剧本或自己创作的剧本。
    </div>

    <div v-else-if="siteAiAvailable" class="omni-card" style="padding: 14px 18px; margin-bottom: 18px; border-color: rgba(232, 162, 59, 0.45); font-size: 13px; color: var(--omni-text-2)">
      ✨ 管理员已为你分配<b>共享 AI 权限</b>（当前使用：<b>{{ sharedAiLabel || '站点默认 AI' }}</b>），无需填写 Key 即可直接游玩；如果想改用自己的模型或独立额度，请在下方填入并保存。
    </div>

    <div v-else class="omni-card" style="padding: 14px 18px; margin-bottom: 18px; border-color: rgba(232, 162, 59, 0.55); background: rgba(232, 162, 59, 0.08); font-size: 13px; color: var(--omni-text)">
      ⚠ 你还没有配置 API 接口，目前无法进行 AI 推演。请参考下方说明填入<b>接口地址、API Key 和模型名</b>后保存。
    </div>

    <div v-if="isHighCostConfig && authState.user" class="omni-card" style="padding: 14px 18px; margin-bottom: 18px; border-color: rgba(230, 162, 60, 0.7); background: rgba(230, 162, 60, 0.12); display: flex; align-items: center; gap: 12px; flex-wrap: wrap">
      <div style="flex: 1; font-size: 13px; line-height: 1.6">
        <b>💡 控费提醒：</b>当前配置了「{{ ai.historyTurns === 0 ? '无限历史(0)' : `保留${ai.historyTurns}轮历史` }} / {{ ai.entityMode === 'full' ? '全量实体' : ai.entityMode }}」，大型剧本推到 20~30 回合时单次输入可达 10~15 万 Token，费用会成倍上升。
      </div>
      <el-button size="small" type="warning" round @click="applyEcoPreset">⚡ 一键切为省流控费（压在2毛内）并保存</el-button>
    </div>

    <div class="omni-card" style="padding: 20px 24px; margin-bottom: 18px">
      <h3 style="margin: 0 0 14px">AI 接口配置（OpenAI 兼容协议）</h3>
      <div class="form-row"><label>接口地址 baseURL</label>
        <div class="ctrl">
          <el-input v-model="ai.baseURL" placeholder="https://generativelanguage.googleapis.com/v1beta/openai" />
          <div class="setting-hint">
            DeepSeek 填 <code>https://api.deepseek.com</code>；Gemini 填 <code>https://generativelanguage.googleapis.com/v1beta/openai</code>；Kimi 填 <code>https://api.moonshot.cn/v1</code>；中转站一般填到 <code>/v1</code>
          </div>
        </div>
      </div>
      <div class="form-row"><label>API Key</label>
        <div class="ctrl">
          <el-input v-model="ai.apiKey" type="password" show-password placeholder="sk-… 或平台提供的 API 密钥（仅自己可见，加密隔离存储）" />
        </div>
      </div>
      <div class="form-row"><label>模型名</label>
        <div class="ctrl">
          <el-input v-model="ai.model" placeholder="deepseek-chat / gemini-2.5-flash / …" />
          <div class="setting-hint">填写对应平台或中转站提供的准确模型 ID</div>
        </div>
      </div>
      <div class="form-row"><label>温度</label>
        <div class="ctrl">
          <el-slider v-model="ai.temperature" :min="0" :max="2" :step="0.1" show-input />
          <div class="setting-hint">默认 0.9（更有文采）；若状态 JSON 更新不稳定，可调低到 0.6~0.75</div>
        </div>
      </div>
      <div class="form-row"><label>最大输出 tokens</label>
        <div class="ctrl">
          <el-input-number v-model="ai.maxTokens" :min="512" :max="65536" :step="1024" />
          <div class="setting-hint">含模型思考过程额度；推荐设 4096~8192（过大会让思考模型单次消费暴涨）</div>
        </div>
      </div>
      <div class="form-row"><label>减少思考耗费</label>
        <div class="ctrl">
          <el-switch v-model="ai.lowThinking" active-text="低思考省费（推荐）" inactive-text="默认全思考" />
          <div class="setting-hint">开启后会向 Gemini / OpenAI 兼容接口发送 <code>reasoning_effort: low</code>，大幅减少隐形思考 Token 扣费</div>
        </div>
      </div>
      <div class="form-row"><label>流式输出</label>
        <div class="ctrl">
          <el-radio-group v-model="ai.stream">
            <el-radio-button :value="true">开启（打字机效果）</el-radio-button>
            <el-radio-button :value="false">关闭（整段返回）</el-radio-button>
          </el-radio-group>
          <div class="setting-hint">若使用的中转站经常流式中断或返回空白，请切换为「关闭」</div>
        </div>
      </div>
      <div class="form-row"><label>携带历史回合数</label>
        <div class="ctrl">
          <el-input-number v-model="ai.historyTurns" :min="0" :max="100" :step="1" />
          <div class="setting-hint">推荐设 <b>2~3</b>（只发最近 2 轮完整对话；更早剧情自动由「关键纪要 + 实体名录 + 状态账本」记忆，彻底避免烧 Token）。<b>设 0 会每回合重发全部历史导致费用翻倍！</b></div>
        </div>
      </div>
      <div class="form-row"><label>实体上下文</label>
        <div class="ctrl">
          <el-radio-group v-model="ai.entityMode">
            <el-radio-button value="eco">超省控费（推荐，省75%+）</el-radio-button>
            <el-radio-button value="lite">均衡精简（省55%）</el-radio-button>
            <el-radio-button value="full">全量注入（极费钱）</el-radio-button>
          </el-radio-group>
          <div class="setting-hint">超省控费只完整注入当前主角、已变动及本幕出场角色，未出场角色仅列索引，把单回合控制在 1~2 万 Token</div>
        </div>
      </div>
      <div v-if="isAdmin" class="form-row"><label>共享 AI 授权</label>
        <div class="ctrl" style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap">
          <span style="font-size: 13px; color: var(--omni-text-2)">可在「后台管理」中按用户单独指定是否允许使用你的站点 AI</span>
          <el-button size="small" type="primary" plain @click="$router.push('/admin')">👑 前往后台指定用户</el-button>
        </div>
      </div>
      <div style="text-align: right; margin-top: 8px">
        <el-button :loading="testing" @click="test" :disabled="!authState.user">测试连通</el-button>
      </div>
      <div v-if="testResult" :style="{ color: testResult.ok ? '#67c23a' : 'var(--omni-danger)', fontSize: '13px', marginTop: '8px' }">
        {{ testResult.ok ? '✓ 连通成功：' + testResult.reply : '✗ ' + testResult.error }}
      </div>
    </div>

    <div v-if="isHighCostConfig && authState.user" class="omni-card" style="padding: 14px 18px; margin-bottom: 18px; border-color: rgba(230, 162, 60, 0.7); background: rgba(230, 162, 60, 0.12); display: flex; align-items: center; gap: 12px; flex-wrap: wrap">
      <div style="flex: 1; font-size: 13px; line-height: 1.6">
        <b>💡 控费提醒：</b>当前配置了「{{ ai.historyTurns === 0 ? '无限历史(0)' : `保留${ai.historyTurns}轮历史` }} / {{ ai.entityMode === 'full' ? '全量实体' : ai.entityMode }}」，大型剧本推到 20~30 回合时单次输入可达 10~15 万 Token，费用会成倍上升。
      </div>
      <el-button size="small" type="warning" round @click="applyEcoPreset">⚡ 一键切为省流控费（压在2毛内）并保存</el-button>
    </div>

    <div class="omni-card" style="padding: 20px 24px; margin-bottom: 18px">
      <h3 style="margin: 0 0 14px">阅读显示</h3>
      <div class="form-row"><label>主题</label>
        <div class="ctrl"><el-radio-group v-model="display.theme"><el-radio-button value="dark">夜间</el-radio-button><el-radio-button value="light">白天</el-radio-button></el-radio-group></div>
      </div>
      <div class="form-row"><label>内容字号</label><div class="ctrl"><el-slider v-model="display.fontSize" :min="14" :max="22" show-input /></div></div>
      <div class="form-row"><label>内容字体</label><div class="ctrl"><el-radio-group v-model="display.fontFamily"><el-radio-button value="system">系统字体</el-radio-button><el-radio-button value="serif">宋体</el-radio-button></el-radio-group></div></div>
      <div class="form-row"><label>行距</label><div class="ctrl"><el-radio-group v-model="display.lineHeight"><el-radio-button value="compact">紧凑</el-radio-button><el-radio-button value="normal">标准</el-radio-button><el-radio-button value="loose">宽松</el-radio-button></el-radio-group></div></div>
      <div class="form-row"><label>游玩页背景图</label><div class="ctrl"><el-radio-group v-model="display.showBackground"><el-radio-button :value="true">有背景图就显示</el-radio-button><el-radio-button :value="false">始终不显示</el-radio-button></el-radio-group></div></div>
    </div>

    <div style="text-align: right">
      <el-button type="primary" :loading="saving" @click="save">保存设置</el-button>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { api } from '../api';
import { appSettings, applyDisplayVars, applyTheme, authState, loadAppSettings, openAuthModal, refreshAuth } from '../state';

const loaded = ref(false);
const saving = ref(false);
const testing = ref(false);
const testResult = ref(null);
const hasApiConfigured = ref(false);
const siteAiAvailable = ref(false);
const sharedAiLabel = ref('');
const isAdmin = ref(false);
const ai = reactive({ mode: 'api', baseURL: '', apiKey: '', model: '', temperature: 0.9, maxTokens: 8192, stream: true, historyTurns: 2, entityMode: 'eco', lowThinking: true, allowGuestUse: false });
const isHighCostConfig = computed(() => ai.historyTurns === 0 || ai.historyTurns > 6 || ai.entityMode === 'full' || ai.maxTokens > 12000 || ai.lowThinking === false);

async function applyEcoPreset() {
  ai.entityMode = 'eco';
  ai.historyTurns = 2;
  ai.maxTokens = 8192;
  ai.lowThinking = true;
  await save();
}
const display = reactive({ theme: 'dark', fontSize: 17, fontFamily: 'system', lineHeight: 'normal', showBackground: true });

async function load() {
  await refreshAuth();
  const s = await loadAppSettings(true);
  Object.assign(ai, s.ai || {});
  Object.assign(display, s.display || {});
  hasApiConfigured.value = !!s.hasApiConfigured;
  siteAiAvailable.value = !!s.siteAiAvailable;
  sharedAiLabel.value = s.sharedAiLabel || '';
  isAdmin.value = !!s.isAdmin;
  loaded.value = true;
}

async function test() {
  testing.value = true;
  testResult.value = null;
  try {
    testResult.value = await api.testAI({ ai: { ...ai } });
  } catch (e) {
    testResult.value = { ok: false, error: e.message };
  } finally {
    testing.value = false;
  }
}

async function save() {
  if (!authState.user) {
    applyTheme(display.theme);
    applyDisplayVars(display);
    ElMessage.info('请先登录后再持久化保存设置');
    openAuthModal();
    return;
  }
  saving.value = true;
  try {
    const saved = await api.saveSettings({ ai: { ...ai, mode: 'api' }, display: { ...display } });
    Object.assign(appSettings.ai, saved.ai || {});
    Object.assign(appSettings.display, saved.display || {});
    appSettings.hasApiConfigured = !!saved.hasApiConfigured;
    appSettings.siteAiAvailable = !!saved.siteAiAvailable;
    appSettings.sharedAiLabel = saved.sharedAiLabel || '';
    appSettings.loaded = true;
    hasApiConfigured.value = !!saved.hasApiConfigured;
    siteAiAvailable.value = !!saved.siteAiAvailable;
    sharedAiLabel.value = saved.sharedAiLabel || '';
    applyTheme(display.theme);
    applyDisplayVars(display);
    ElMessage.success('已保存');
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    saving.value = false;
  }
}

watch(() => authState.user, load);
onMounted(load);
</script>
