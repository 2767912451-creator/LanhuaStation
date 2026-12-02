<template>
  <div style="max-width: 760px; margin: 0 auto; padding: 24px 16px 80px" v-if="loaded">
    <h2 style="margin: 0 0 20px">设置</h2>

    <div v-if="!authState.user" class="omni-card" style="padding: 18px 20px; margin-bottom: 18px; display: flex; align-items: center; gap: 12px; flex-wrap: wrap">
      <div style="flex: 1; font-size: 13.5px; color: var(--omni-text-2)">
        当前未登录，设置仅作临时预览。登录后可保存你自己的 AI 接口与界面偏好。
      </div>
      <el-button type="primary" size="small" round @click="openAuthModal()">登录 / 注册</el-button>
    </div>

    <div v-else-if="siteAiAvailable && ai.mode !== 'api'" class="omni-card" style="padding: 14px 18px; margin-bottom: 18px; border-color: rgba(232, 162, 59, 0.45); font-size: 13px; color: var(--omni-text-2)">
      ✨ 站点管理员已开启<b>共享默认 AI</b>：你无需填写 Key 即可直接游玩；若你想使用自己的接口，切换下方到「API」并填入即可。
    </div>

    <div class="omni-card" style="padding: 20px 24px; margin-bottom: 18px">
      <h3 style="margin: 0 0 14px">AI 推演</h3>
      <div class="form-row"><label>推演模式</label>
        <div class="ctrl">
          <el-radio-group v-model="ai.mode">
            <el-radio-button value="mock">{{ siteAiAvailable ? '默认（共享AI / MOCK）' : 'MOCK（不调用 AI）' }}</el-radio-button>
            <el-radio-button value="api">API（调用你自己的 AI）</el-radio-button>
          </el-radio-group>
        </div>
      </div>
      <template v-if="ai.mode === 'api'">
        <div class="form-row"><label>接口地址 baseURL</label>
          <div class="ctrl">
            <el-input v-model="ai.baseURL" placeholder="https://generativelanguage.googleapis.com/v1beta/openai" />
            <div style="color: var(--omni-text-2); font-size: 12px; margin-top: 4px">
              Gemini 填 <code>https://generativelanguage.googleapis.com/v1beta/openai</code>；DeepSeek 填 <code>https://api.deepseek.com</code>；其他 OpenAI 兼容接口同理
            </div>
          </div>
        </div>
        <div class="form-row"><label>API Key</label><div class="ctrl"><el-input v-model="ai.apiKey" type="password" show-password placeholder="sk-… 或 AI Studio 的 key" /></div></div>
        <div class="form-row"><label>模型</label><div class="ctrl"><el-input v-model="ai.model" placeholder="gemini-2.5-flash / deepseek-chat / …" /></div></div>
        <div class="form-row"><label>温度</label><div class="ctrl"><el-slider v-model="ai.temperature" :min="0" :max="2" :step="0.1" show-input /></div></div>
        <div class="form-row"><label>最大输出 tokens</label><div class="ctrl"><el-input-number v-model="ai.maxTokens" :min="512" :max="65536" :step="1024" /> <span style="color: var(--omni-text-2); font-size: 12.5px">思考型模型的思考过程也占用此额度，建议 ≥16384</span></div></div>
        <div class="form-row"><label>流式输出</label>
          <div class="ctrl">
            <el-radio-group v-model="ai.stream">
              <el-radio-button :value="true">开启（打字机效果）</el-radio-button>
              <el-radio-button :value="false">关闭（整段返回）</el-radio-button>
            </el-radio-group>
          </div>
        </div>
        <div class="form-row"><label>携带历史回合数</label><div class="ctrl"><el-input-number v-model="ai.historyTurns" :min="0" :max="1000" :step="10" /> <span style="color: var(--omni-text-2); font-size: 12.5px">0 = 携带全部历史（推荐）</span></div></div>
        <div class="form-row"><label>实体上下文</label>
          <div class="ctrl">
            <el-radio-group v-model="ai.entityMode">
              <el-radio-button value="lite">精简（长文本截断，推荐）</el-radio-button>
              <el-radio-button value="full">全量（完整注入，适合长上下文模型）</el-radio-button>
            </el-radio-group>
          </div>
        </div>
        <div v-if="isAdmin" class="form-row"><label>共享默认 AI</label>
          <div class="ctrl">
            <el-switch v-model="ai.allowGuestUse" active-text="允许未配置 Key 的登录玩家使用本接口推演（绝不泄漏 Key）" />
          </div>
        </div>
        <div style="text-align: right; margin-top: 8px">
          <el-button :loading="testing" @click="test" :disabled="!authState.user">测试连通</el-button>
        </div>
        <div v-if="testResult" :style="{ color: testResult.ok ? '#67c23a' : 'var(--omni-danger)', fontSize: '13px', marginTop: '8px' }">
          {{ testResult.ok ? '✓ 连通成功：' + testResult.reply : '✗ ' + testResult.error }}
        </div>
      </template>
    </div>

    <div class="omni-card" style="padding: 20px 24px; margin-bottom: 18px">
      <h3 style="margin: 0 0 14px">显示</h3>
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
import { onMounted, reactive, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { api } from '../api';
import { appSettings, applyDisplayVars, applyTheme, authState, loadAppSettings, openAuthModal, refreshAuth } from '../state';

const loaded = ref(false);
const saving = ref(false);
const testing = ref(false);
const testResult = ref(null);
const siteAiAvailable = ref(false);
const isAdmin = ref(false);
const ai = reactive({ mode: 'mock', baseURL: '', apiKey: '', model: '', temperature: 0.9, maxTokens: 32768, stream: true, historyTurns: 0, entityMode: 'full', allowGuestUse: false });
const display = reactive({ theme: 'dark', fontSize: 17, fontFamily: 'system', lineHeight: 'normal', showBackground: true });

async function load() {
  await refreshAuth();
  const s = await loadAppSettings(true);
  Object.assign(ai, s.ai || {});
  Object.assign(display, s.display || {});
  siteAiAvailable.value = s.siteAiAvailable;
  isAdmin.value = s.isAdmin;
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
    const saved = await api.saveSettings({ ai: { ...ai }, display: { ...display } });
    Object.assign(appSettings.ai, saved.ai || {});
    Object.assign(appSettings.display, saved.display || {});
    appSettings.siteAiAvailable = !!saved.siteAiAvailable;
    appSettings.loaded = true;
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
