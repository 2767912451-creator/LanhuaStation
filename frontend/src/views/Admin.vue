<template>
  <div class="page-container" v-if="loaded">
    <div class="admin-header">
      <div>
        <h1 style="margin: 0; font-size: 22px; display: flex; align-items: center; gap: 8px">
          👑 兰花小站 · 管理员后台
        </h1>
        <div style="color: var(--omni-text-2); font-size: 13px; margin-top: 4px">
          可统一管理站点共享 API 方案并按玩家分别指派；严格隐藏所有用户的个人 API 配置
        </div>
      </div>
      <el-button type="primary" plain :loading="refreshing" @click="load(true)">⟳ 刷新数据</el-button>
    </div>

    <!-- 总览卡片 -->
    <div class="admin-stats-grid" v-if="overview">
      <div class="omni-card admin-stat-card">
        <div class="lbl">注册用户数</div>
        <div class="num">{{ overview.summary.userCount }}</div>
      </div>
      <div class="omni-card admin-stat-card">
        <div class="lbl">剧本总数</div>
        <div class="num">{{ overview.summary.scriptCount }}</div>
        <div class="sub">公开 {{ overview.summary.publicScriptCount }} · 私密 {{ overview.summary.privateScriptCount }}</div>
      </div>
      <div class="omni-card admin-stat-card">
        <div class="lbl">进行中世界线</div>
        <div class="num">{{ overview.summary.totalActiveWorldlines }}</div>
        <div class="sub">已保存快照 {{ overview.summary.totalSnapshots }} 份</div>
      </div>
      <div class="omni-card admin-stat-card">
        <div class="lbl">全站累计推演</div>
        <div class="num">{{ overview.summary.totalPlayedTurns }}</div>
        <div class="sub">回合</div>
      </div>
    </div>

    <!-- 🌐 共享 API 方案管理（支持多方案独立配置，按用户指派不同 API） -->
    <div class="omni-card" style="padding: 18px 20px; margin-bottom: 20px" v-if="overview?.sharedConfig">
      <div
        v-if="siteDefaultHighCost"
        style="margin-bottom: 14px; padding: 12px 14px; border-radius: 10px; border: 1px solid rgba(230, 162, 60, 0.7); background: rgba(230, 162, 60, 0.12); display: flex; align-items: center; gap: 12px; flex-wrap: wrap"
      >
        <div style="flex: 1; font-size: 13px; line-height: 1.6">
          <b>⚠ 检测到站点默认 AI 仍为高耗配置</b>（{{ overview.sharedConfig.siteDefault.entityMode }} 模式 / 历史保留 {{ overview.sharedConfig.siteDefault.historyTurns || '不限(0)' }} 轮 / 输出上限 {{ overview.sharedConfig.siteDefault.maxTokens }}），大型剧本推到 30 回合单次可达 10 万+ Token。
        </div>
        <el-button size="small" type="warning" round :loading="applyingEco" @click="applySiteEco">⚡ 一键切为省流控费（≤2毛/回合）</el-button>
      </div>

      <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 14px">
        <div>
          <h2 style="margin: 0; font-size: 17px">🌐 共享 API 方案库（每个玩家可单独分配不同 API）</h2>
          <div style="font-size: 12.5px; color: var(--omni-text-2); margin-top: 4px">
            你可以配置多个不同的模型 / API Key 方案（例如自用主力 Key、公益共享 Key、不同中转站），再在下方用户表中为每人独立指定使用哪一个。
          </div>
        </div>
        <el-button type="primary" size="small" @click="openProfileDialog(null)">＋ 新增共享 API 方案</el-button>
      </div>

      <div class="shared-grid">
        <!-- 站点默认 AI（跟随管理员设置） -->
        <div class="shared-card is-default">
          <div class="shared-card-top">
            <div>
              <div class="shared-name">⭐ {{ overview.sharedConfig.siteDefault.name }}</div>
              <div class="shared-badges">
                <span class="s-badge" :class="overview.sharedConfig.siteDefault.ready ? 'ok' : 'warn'">
                  {{ overview.sharedConfig.siteDefault.ready ? '✓ 已配置可用' : '⚠ 未填 Key' }}
                </span>
                <span class="s-badge">已分配 {{ overview.sharedConfig.siteDefault.assignedCount }} 人</span>
              </div>
            </div>
          </div>
          <div class="shared-meta">
            <div><b>模型：</b>{{ overview.sharedConfig.siteDefault.model || '—' }}</div>
            <div class="ellipsis" :title="overview.sharedConfig.siteDefault.baseURL"><b>接口：</b>{{ overview.sharedConfig.siteDefault.baseURL || '—' }}</div>
            <div><b>Key：</b>{{ overview.sharedConfig.siteDefault.keyMask || '（未填写）' }} · {{ overview.sharedConfig.siteDefault.stream ? '流式' : '非流式' }}</div>
            <div><b>控费：</b>{{ modeLabel(overview.sharedConfig.siteDefault.entityMode) }} · 历史 {{ overview.sharedConfig.siteDefault.historyTurns || '不限' }} 轮 · 上限 {{ overview.sharedConfig.siteDefault.maxTokens }} · {{ overview.sharedConfig.siteDefault.lowThinking ? '低思考' : '全思考' }}</div>
          </div>
          <div class="shared-actions">
            <el-button size="small" :loading="testingId === 'site'" @click="testProfile('site')">测试连通</el-button>
            <el-button size="small" plain @click="$router.push('/settings')">去「设置」修改</el-button>
          </div>
        </div>

        <!-- 管理员自定义的独立共享 API 方案 -->
        <div v-for="p in overview.sharedConfig.profiles" :key="p.id" class="shared-card">
          <div class="shared-card-top">
            <div>
              <div class="shared-name">🔑 {{ p.name }}</div>
              <div class="shared-badges">
                <span class="s-badge" :class="p.ready ? 'ok' : 'warn'">
                  {{ p.ready ? '✓ 已配置可用' : '⚠ 未填 Key' }}
                </span>
                <span class="s-badge">已分配 {{ p.assignedCount }} 人</span>
              </div>
            </div>
          </div>
          <div class="shared-meta">
            <div><b>模型：</b>{{ p.model || '—' }}</div>
            <div class="ellipsis" :title="p.baseURL"><b>接口：</b>{{ p.baseURL || '—' }}</div>
            <div><b>Key：</b>{{ p.keyMask || '（未填写）' }} · {{ p.stream ? '流式' : '非流式' }} · 温度 {{ p.temperature }}</div>
            <div><b>控费：</b>{{ modeLabel(p.entityMode) }} · 历史 {{ p.historyTurns }} 轮 · 上限 {{ p.maxTokens }} · {{ p.lowThinking ? '低思考' : '全思考' }} · {{ p.dailyTurnLimit > 0 ? `日限 ${p.dailyTurnLimit} 轮` : '不限日轮' }}</div>
          </div>
          <div class="shared-actions">
            <el-button size="small" :loading="testingId === p.id" @click="testProfile(p.id)">测试</el-button>
            <el-button size="small" plain @click="openProfileDialog(p)">编辑</el-button>
            <el-button size="small" type="danger" plain @click="removeProfile(p)">删除</el-button>
          </div>
        </div>
      </div>
    </div>

    <!-- 用户注册与游玩信息 -->
    <div class="omni-card" style="padding: 18px 20px; margin-bottom: 20px" v-if="overview">
      <div style="display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 14px">
        <h2 style="margin: 0; font-size: 17px">注册用户与共享 API 指派（点击左侧 ▶ 展开该用户的剧本与存档明细）</h2>
        <span style="font-size: 12.5px; color: var(--omni-text-2)">每位玩家可在下表「共享 API 分配」下拉框单独指定方案（若玩家自己填了个人 Key，优先用他自己的）</span>
      </div>
      <el-table :data="overview.users" size="small" border style="width: 100%">
        <el-table-column type="expand">
          <template #default="{ row }">
            <div class="admin-expand-box">
              <div style="margin-bottom: 10px">
                <b>游玩记录（{{ row.playedScripts.length }} 个剧本）</b>
                <div v-if="row.playedScripts.length === 0" style="color: var(--omni-text-2); margin-top: 4px">暂无游玩记录</div>
                <el-table v-else :data="row.playedScripts" size="small" border style="margin-top: 6px">
                  <el-table-column prop="scriptName" label="剧本名称" min-width="150" />
                  <el-table-column label="当前世界线" min-width="140">
                    <template #default="{ row: p }">
                      {{ p.worldlineName || p.worldlineId || '—' }}
                    </template>
                  </el-table-column>
                  <el-table-column prop="turnCount" label="推演回合" width="90" />
                  <el-table-column prop="snapshotCount" label="存档快照" width="90" />
                  <el-table-column label="骰子" width="70">
                    <template #default="{ row: p }">{{ p.diceEnabled ? '开启' : '关闭' }}</template>
                  </el-table-column>
                  <el-table-column label="最近游玩" width="165">
                    <template #default="{ row: p }">{{ fmtTime(p.updatedAt) }}</template>
                  </el-table-column>
                </el-table>
              </div>
              <div>
                <b>自建/上传剧本（{{ row.createdScripts.length }} 个）</b>
                <div v-if="row.createdScripts.length === 0" style="color: var(--omni-text-2); margin-top: 4px">暂未上传剧本</div>
                <div v-else style="display: flex; flex-wrap: wrap; gap: 8px; margin-top: 6px">
                  <span v-for="cs in row.createdScripts" :key="cs.id" class="omni-tag">
                    {{ cs.name }}（{{ cs.isPublic === false ? '私密' : '公开' }} · {{ cs.plays }} 次游玩）
                  </span>
                </div>
              </div>
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="username" label="用户名" min-width="105" />
        <el-table-column prop="displayName" label="昵称" min-width="105" />
        <el-table-column label="身份" width="78">
          <template #default="{ row }">
            <span v-if="row.role === 'admin'" class="role-chip">管理员</span>
            <span v-else style="color: var(--omni-text-2)">玩家</span>
          </template>
        </el-table-column>
        <el-table-column label="共享 API 分配" min-width="230">
          <template #default="{ row }">
            <template v-if="row.role === 'admin'">
              <span class="owner-badge">站点默认 AI（{{ overview.sharedConfig?.siteDefault?.model || '设置页配置' }}）</span>
            </template>
            <div v-else style="display: flex; align-items: center; gap: 6px">
              <el-select
                :model-value="row.sharedAIProfileId || 'none'"
                size="small"
                style="flex: 1; min-width: 155px"
                :disabled="!!row._toggling"
                @change="(val) => assignSharedAI(row, val)"
              >
                <el-option label="⛔ 关闭共享（需自填Key）" value="none" />
                <el-option
                  :label="`⭐ 站点默认 AI (${overview.sharedConfig?.siteDefault?.model || '未配'})`"
                  value="site"
                />
                <el-option
                  v-for="p in overview.sharedConfig?.profiles || []"
                  :key="p.id"
                  :label="`🔑 ${p.name}${p.model ? ' (' + p.model + ')' : ''}`"
                  :value="p.id"
                />
              </el-select>
              <span
                v-if="(row.sharedAIProfileId || 'none') !== 'none'"
                :title="row.sharedAIReady ? '当前分配的 API 已就绪' : '该方案尚未配置有效 Key 或 baseURL'"
                :style="{ fontSize: '12px', color: row.sharedAIReady ? '#67c23a' : '#e6a23c', fontWeight: 700 }"
              >{{ row.sharedAIReady ? '✓' : '⚠' }}</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="createdScriptCount" label="自建" width="60" />
        <el-table-column prop="playedScriptCount" label="玩过" width="60" />
        <el-table-column prop="totalTurns" label="回合" width="60" />
        <el-table-column label="今日 / 累计Token" width="138">
          <template #default="{ row }">
            <span style="font-size: 12px">{{ row.todayTurns || 0 }}轮/{{ fmtTokens(row.todayTokens) }} · 总{{ fmtTokens(row.totalTokens) }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="totalSnapshots" label="快照" width="60" />
        <el-table-column label="注册时间" width="152">
          <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column label="最近活跃" width="152">
          <template #default="{ row }">{{ fmtTime(row.lastActiveAt) }}</template>
        </el-table-column>
      </el-table>
    </div>

    <!-- 全站剧本统计 -->
    <div class="omni-card" style="padding: 18px 20px" v-if="overview">
      <h2 style="margin: 0 0 14px; font-size: 17px">全站剧本统计（{{ overview.scripts.length }} 个）</h2>
      <el-table :data="overview.scripts" size="small" border style="width: 100%" :default-sort="{ prop: 'plays', order: 'descending' }">
        <el-table-column prop="name" label="剧本名称" min-width="160" />
        <el-table-column prop="author" label="作者" width="120" />
        <el-table-column prop="category" label="分类" width="80" />
        <el-table-column label="可见性" width="80">
          <template #default="{ row }">
            <span :class="row.isPublic ? 'public-badge' : 'private-badge'">{{ row.isPublic ? '公开' : '私密' }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="plays" label="游玩人次" width="95" sortable />
        <el-table-column prop="entityCount" label="实体" width="75" />
        <el-table-column prop="lexiconCount" label="词条" width="75" />
        <el-table-column prop="plotPointCount" label="剧情点" width="80" />
        <el-table-column label="更新时间" width="165">
          <template #default="{ row }">{{ fmtTime(row.updatedAt) }}</template>
        </el-table-column>
      </el-table>
    </div>

    <!-- 新增 / 编辑共享 API 方案弹窗 -->
    <el-dialog v-model="profileDialog" :title="profileForm.id ? '编辑共享 API 方案' : '新增共享 API 方案'" width="520px" class="mobile-dialog">
      <el-form label-position="top">
        <el-form-item label="方案名称（仅管理员后台与受权玩家可见方案名）">
          <el-input v-model="profileForm.name" placeholder="例如：DeepSeek 公益号 / 朋友专属 Gemini" />
        </el-form-item>
        <el-form-item label="接口地址 baseURL（OpenAI 兼容协议）">
          <el-input v-model="profileForm.baseURL" placeholder="https://api.deepseek.com 或 https://generativelanguage.googleapis.com/v1beta/openai" />
        </el-form-item>
        <el-form-item :label="profileForm.id && profileForm.hasKey ? 'API Key（留空则保留原密钥）' : 'API Key'">
          <el-input v-model="profileForm.apiKey" type="password" show-password :placeholder="profileForm.id && profileForm.hasKey ? '留空表示继续使用原密钥；输入新 Key 将覆盖' : 'sk-...'" />
        </el-form-item>
        <el-form-item label="模型名">
          <el-input v-model="profileForm.model" placeholder="deepseek-chat / gemini-2.5-flash / ..." />
        </el-form-item>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px">
          <el-form-item label="温度">
            <el-input-number v-model="profileForm.temperature" :min="0" :max="2" :step="0.1" style="width: 100%" />
          </el-form-item>
          <el-form-item label="最大输出 tokens">
            <el-input-number v-model="profileForm.maxTokens" :min="512" :max="65536" :step="1024" style="width: 100%" />
          </el-form-item>
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px">
          <el-form-item label="上下文控费档位（硬上限）">
            <el-select v-model="profileForm.entityMode" style="width: 100%">
              <el-option label="eco 超省控费（推荐，≤2毛/回合）" value="eco" />
              <el-option label="lite 均衡精简（省55%）" value="lite" />
              <el-option label="full 全量注入（极费钱）" value="full" />
            </el-select>
          </el-form-item>
          <el-form-item label="携带最近历史回合数上限">
            <el-input-number v-model="profileForm.historyTurns" :min="1" :max="30" :step="1" style="width: 100%" />
          </el-form-item>
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px">
          <el-form-item label="每日每人共享回合上限（0=不限）">
            <el-input-number v-model="profileForm.dailyTurnLimit" :min="0" :max="500" :step="10" style="width: 100%" />
          </el-form-item>
          <el-form-item label="减少思考耗费（lowThinking）">
            <el-switch v-model="profileForm.lowThinking" active-text="省费开启" inactive-text="全思考" />
          </el-form-item>
        </div>
        <el-form-item label="流式输出">
          <el-radio-group v-model="profileForm.stream">
            <el-radio-button :value="true">开启</el-radio-button>
            <el-radio-button :value="false">关闭</el-radio-button>
          </el-radio-group>
        </el-form-item>
      </el-form>
      <div v-if="formTestResult" :style="{ color: formTestResult.ok ? '#67c23a' : 'var(--omni-danger)', fontSize: '13px', marginBottom: '8px' }">
        {{ formTestResult.ok ? '✓ 连通成功：' + formTestResult.reply : '✗ ' + formTestResult.error }}
      </div>
      <template #footer>
        <el-button :loading="formTesting" @click="testFormProfile">测试连通</el-button>
        <el-button @click="profileDialog = false">取消</el-button>
        <el-button type="primary" :loading="savingProfile" @click="saveProfile">保存方案</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api } from '../api';
import { authState, refreshAuth } from '../state';

const router = useRouter();
const loaded = ref(false);
const refreshing = ref(false);
const applyingEco = ref(false);
const overview = ref(null);
const testingId = ref('');

const profileDialog = ref(false);
const savingProfile = ref(false);
const formTesting = ref(false);
const formTestResult = ref(null);
const profileForm = reactive({
  id: '',
  name: '',
  baseURL: '',
  apiKey: '',
  hasKey: false,
  model: '',
  temperature: 0.9,
  maxTokens: 8192,
  historyTurns: 6,
  entityMode: 'eco',
  lowThinking: true,
  dailyTurnLimit: 60,
  stream: true,
});

const siteDefaultHighCost = computed(() => {
  const s = overview.value?.sharedConfig?.siteDefault;
  if (!s) return false;
  return s.historyTurns === 0 || s.historyTurns > 10 || s.entityMode === 'full' || s.maxTokens > 12000 || s.lowThinking === false;
});

function modeLabel(m) {
  return { eco: 'eco 超省', lite: 'lite 均衡', full: 'full 全量' }[m] || m || 'eco';
}

function fmtTokens(n) {
  const v = Number(n || 0);
  if (v >= 1000000) return (v / 1000000).toFixed(2) + 'M';
  if (v >= 1000) return (v / 1000).toFixed(1) + 'K';
  return String(v);
}

async function applySiteEco() {
  applyingEco.value = true;
  try {
    await api.saveSettings({ ai: { entityMode: 'eco', historyTurns: 6, maxTokens: 8192, lowThinking: true } });
    await load(true);
    ElMessage.success('已将站点默认 AI 切换为「超省控费」模式（history=6, eco, maxTokens=8192, 低思考）');
  } catch (e) {
    ElMessage.error(e.message || '切换失败');
  } finally {
    applyingEco.value = false;
  }
}

function fmtTime(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('zh-CN');
}

function openProfileDialog(p) {
  formTestResult.value = null;
  if (p) {
    profileForm.id = p.id;
    profileForm.name = p.name;
    profileForm.baseURL = p.baseURL;
    profileForm.apiKey = '';
    profileForm.hasKey = !!p.hasKey;
    profileForm.model = p.model;
    profileForm.temperature = Number(p.temperature ?? 0.9);
    profileForm.maxTokens = Number(p.maxTokens || 8192);
    profileForm.historyTurns = Number(p.historyTurns ?? 6);
    profileForm.entityMode = p.entityMode || 'eco';
    profileForm.lowThinking = p.lowThinking !== false;
    profileForm.dailyTurnLimit = Number(p.dailyTurnLimit || 0);
    profileForm.stream = p.stream !== false;
  } else {
    profileForm.id = '';
    profileForm.name = '';
    profileForm.baseURL = 'https://api.deepseek.com';
    profileForm.apiKey = '';
    profileForm.hasKey = false;
    profileForm.model = 'deepseek-chat';
    profileForm.temperature = 0.9;
    profileForm.maxTokens = 8192;
    profileForm.historyTurns = 6;
    profileForm.entityMode = 'eco';
    profileForm.lowThinking = true;
    profileForm.dailyTurnLimit = 60;
    profileForm.stream = true;
  }
  profileDialog.value = true;
}

async function saveProfile() {
  savingProfile.value = true;
  try {
    const r = await api.saveSharedAIProfile({ ...profileForm });
    if (overview.value) overview.value.sharedConfig = r.sharedConfig;
    await load(true);
    profileDialog.value = false;
    ElMessage.success('共享 API 方案已保存');
  } catch (e) {
    ElMessage.error(e.message || '保存失败');
  } finally {
    savingProfile.value = false;
  }
}

async function removeProfile(p) {
  try {
    await ElMessageBox.confirm(`确认删除共享方案「${p.name}」吗？当前绑定此方案的玩家将自动关闭共享权限。`, '删除方案', { type: 'warning' });
    const r = await api.deleteSharedAIProfile(p.id);
    if (r.overview) overview.value = r.overview;
    ElMessage.success('已删除方案');
  } catch (e) {
    if (e !== 'cancel' && e?.message) ElMessage.error(e.message);
  }
}

async function testProfile(pid) {
  testingId.value = pid;
  try {
    const r = await api.testSharedAI({ profileId: pid });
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
    formTestResult.value = await api.testSharedAI({
      profileId: profileForm.id,
      ai: { ...profileForm },
    });
  } catch (e) {
    formTestResult.value = { ok: false, error: e.message };
  } finally {
    formTesting.value = false;
  }
}

async function assignSharedAI(row, profileId) {
  const prev = row.sharedAIProfileId;
  row._toggling = true;
  try {
    await api.setUserSharedAI(row.id, { profileId });
    await load(true);
    if (profileId === 'none') ElMessage.success(`已关闭 ${row.displayName} 的共享 AI`);
    else if (profileId === 'site') ElMessage.success(`已为 ${row.displayName} 分配：站点默认 AI`);
    else {
      const sp = overview.value?.sharedConfig?.profiles?.find((x) => x.id === profileId);
      ElMessage.success(`已为 ${row.displayName} 分配：${sp ? sp.name : '自定义方案'}`);
    }
  } catch (e) {
    row.sharedAIProfileId = prev;
    ElMessage.error(e.message || '操作失败');
  } finally {
    row._toggling = false;
  }
}

async function load(isRefresh = false) {
  if (isRefresh) refreshing.value = true;
  try {
    await refreshAuth();
    if (!authState.user || authState.user.role !== 'admin') {
      ElMessage.error('仅管理员可访问后台管理');
      router.replace('/');
      return;
    }
    overview.value = await api.getAdminOverview();
    loaded.value = true;
  } catch (e) {
    ElMessage.error(e.message || '加载失败');
    router.replace('/');
  } finally {
    refreshing.value = false;
  }
}

onMounted(() => load(false));
</script>

<style scoped>
.shared-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 12px;
}
.shared-card {
  background: var(--omni-bg-2, rgba(255, 255, 255, 0.03));
  border: 1px solid var(--omni-border);
  border-radius: 12px;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.shared-card.is-default {
  border-color: rgba(232, 162, 59, 0.45);
}
.shared-name {
  font-weight: 700;
  font-size: 14px;
  margin-bottom: 6px;
}
.shared-badges {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.s-badge {
  font-size: 11.5px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--omni-border);
  color: var(--omni-text-2);
}
.s-badge.ok {
  border-color: rgba(103, 194, 58, 0.45);
  color: #67c23a;
}
.s-badge.warn {
  border-color: rgba(230, 162, 60, 0.5);
  color: #e6a23c;
}
.shared-meta {
  font-size: 12.5px;
  color: var(--omni-text-2);
  line-height: 1.6;
}
.ellipsis {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.shared-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: auto;
  padding-top: 4px;
}
</style>
