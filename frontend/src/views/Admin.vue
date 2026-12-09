<template>
  <div class="page-container" v-if="loaded">
    <div class="admin-header">
      <div>
        <h1 style="margin: 0; font-size: 22px; display: flex; align-items: center; gap: 8px">
          👑 兰花小站 · 管理员后台
        </h1>
        <div style="color: var(--omni-text-2); font-size: 13px; margin-top: 4px">
          可创建多个独立共享 API，分别给不同玩家开启 1 个或多个（你在「设置」里的个人 API 仅归自己使用，不再默认分享）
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

    <!-- 🌐 共享 API 方案管理（完全独立于管理员个人设置，按玩家多选开启） -->
    <div class="omni-card" style="padding: 18px 20px; margin-bottom: 20px" v-if="overview?.sharedConfig">
      <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 14px">
        <div>
          <h2 style="margin: 0; font-size: 17px">🌐 共享 API 库（创建多个方案，给不同人分别开启）</h2>
          <div style="font-size: 12.5px; color: var(--omni-text-2); margin-top: 4px">
            你可以创建任意多个共享 API（如 DeepSeek 公益、Gemini 2.5、中转备用），然后在下表为每位玩家单独勾选开启哪 1 个或多个（玩家游玩时也可随时切换）。
          </div>
        </div>
        <div style="display: flex; gap: 8px; flex-wrap: wrap">
          <el-button size="small" :loading="refreshingBalances" @click="checkAllBalances">💰 一键刷新全部余额</el-button>
          <el-button type="primary" size="small" @click="openProfileDialog(null)">＋ 新增共享 API 方案</el-button>
        </div>
      </div>

      <div v-if="overview.sharedConfig.profiles.length === 0" style="padding: 20px; text-align: center; color: var(--omni-text-2); border: 1px dashed var(--omni-border); border-radius: 10px; font-size: 13px">
        尚未创建独立的共享 API 方案。点击右上角「＋ 新增共享 API 方案」创建一个，即可在下表按玩家指派（不会默认占用你在「设置」里自用的个人 API）。
      </div>

      <div v-else class="shared-grid">
        <div v-for="p in overview.sharedConfig.profiles" :key="p.id" class="shared-card">
          <div class="shared-card-top">
            <div>
              <div class="shared-name">🔑 {{ p.name }}</div>
              <div class="shared-badges">
                <span class="s-badge" :class="p.ready ? 'ok' : 'warn'">
                  {{ p.ready ? '✓ 已配置可用' : '⚠ 未填 Key' }}
                </span>
                <span class="s-badge">已开启 {{ p.assignedCount }} 人</span>
              </div>
            </div>
          </div>
          <div class="shared-meta">
            <div><b>模型：</b>{{ p.model || '—' }}</div>
            <div class="ellipsis" :title="p.baseURL"><b>接口：</b>{{ p.baseURL || '—' }}</div>
            <div><b>Key：</b>{{ p.keyMask || '（未填写）' }} · {{ p.stream ? '流式' : '非流式' }} · 温度 {{ p.temperature }}</div>
            <div><b>策略：</b>{{ modeLabel(p.entityMode) }} · 历史 {{ p.historyTurns }} 轮 · 上限 {{ p.maxTokens }} · {{ p.lowThinking ? '低思考' : '全思考' }} · {{ p.dailyTurnLimit > 0 ? `日限 ${p.dailyTurnLimit} 轮` : '不限轮数' }}</div>
          </div>
          <div v-if="balanceMap[p.id]" class="balance-pill" :class="{ ok: balanceMap[p.id].ok, warn: !balanceMap[p.id].ok }">
            <template v-if="balanceMap[p.id].ok">
              💰 {{ balanceMap[p.id].summary }}
              <span v-if="balanceMap[p.id].expiresAt > 0"> · 有效期至 {{ fmtExpire(balanceMap[p.id].expiresAt) }}</span>
            </template>
            <template v-else>⚠️ {{ balanceMap[p.id].error }}</template>
          </div>
          <div class="shared-actions">
            <el-button size="small" :loading="testingId === p.id" @click="testProfile(p.id)">测试</el-button>
            <el-button size="small" :loading="checkingBalanceId === p.id" :disabled="!p.ready" @click="checkProfileBalance(p.id)">💰 查余额</el-button>
            <el-button size="small" plain @click="openProfileDialog(p)">编辑</el-button>
            <el-button size="small" type="danger" plain @click="removeProfile(p)">删除</el-button>
          </div>
        </div>
      </div>

      <div v-if="overview.sharedConfig.legacySiteAssignedCount > 0" style="margin-top: 12px; padding: 10px 12px; border-radius: 8px; background: rgba(230, 162, 60, 0.12); border: 1px solid rgba(230, 162, 60, 0.45); font-size: 12.5px">
        💡 当前还有 <b>{{ overview.sharedConfig.legacySiteAssignedCount }}</b> 位玩家仍沿用旧版「(旧)站点默认 AI」（即你个人设置里的 Key）。建议新建独立共享方案后，在下表为对应玩家切换过去。
      </div>
    </div>

    <!-- 用户注册与游玩信息 -->
    <div class="omni-card" style="padding: 18px 20px; margin-bottom: 20px" v-if="overview">
      <div style="display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 14px">
        <h2 style="margin: 0; font-size: 17px">注册用户与共享 API 开启（可多选，点击左侧 ▶ 展开存档明细）</h2>
        <span style="font-size: 12.5px; color: var(--omni-text-2)">每位玩家可在下表多选开放多个不同共享 API；玩家也可以自己去「设置」配置多套个人 API</span>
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
        <el-table-column label="开启的共享 API（可多选不同模型）" min-width="250">
          <template #default="{ row }">
            <template v-if="row.role === 'admin'">
              <span class="owner-badge">自用个人库 + 全部共享池可用</span>
            </template>
            <div v-else style="display: flex; align-items: center; gap: 6px">
              <el-select
                :model-value="row.sharedProfileIds || []"
                multiple
                collapse-tags
                collapse-tags-tooltip
                clearable
                size="small"
                placeholder="未开启（玩家自填 Key）"
                style="flex: 1; min-width: 175px"
                :disabled="!!row._toggling"
                @change="(vals) => assignSharedAIs(row, vals)"
              >
                <el-option
                  v-if="(row.sharedProfileIds || []).includes('site')"
                  label="⚠ (旧)管理员设置中的默认 AI"
                  value="site"
                />
                <el-option
                  v-for="p in overview.sharedConfig?.profiles || []"
                  :key="p.id"
                  :label="`🔑 ${p.name}${p.model ? ' (' + p.model + ')' : ''}`"
                  value-type="string"
                  :value="p.id"
                />
              </el-select>
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="createdScriptCount" label="自建" width="58" />
        <el-table-column prop="playedScriptCount" label="玩过" width="58" />
        <el-table-column prop="totalTurns" label="回合" width="58" />
        <el-table-column label="今日 / 累计Token" width="138">
          <template #default="{ row }">
            <span style="font-size: 12px">{{ row.todayTurns || 0 }}轮/{{ fmtTokens(row.todayTokens) }} · 总{{ fmtTokens(row.totalTokens) }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="totalSnapshots" label="快照" width="58" />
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
        <el-form-item label="方案名称（受权玩家可在切换列表里看到此名称）">
          <el-input v-model="profileForm.name" placeholder="例如：DeepSeek 公益号 / 朋友专属 Gemini Flash" />
        </el-form-item>
        <el-form-item label="接口地址 baseURL（OpenAI 兼容协议）">
          <el-input v-model="profileForm.baseURL" placeholder="https://api.deepseek.com 或 https://generativelanguage.googleapis.com/v1beta/openai" />
        </el-form-item>
        <el-form-item :label="profileForm.id && profileForm.hasKey ? 'API Key（留空则保留原密钥）' : 'API Key'">
          <el-input v-model="profileForm.apiKey" type="password" show-password :placeholder="profileForm.id && profileForm.hasKey ? '留空表示继续使用原密钥；输入新 Key 将覆盖' : 'sk-...'" />
        </el-form-item>
        <el-form-item label="模型名">
          <el-input v-model="profileForm.model" placeholder="deepseek-chat / gemini-2.5-flash / gemini-4-hydrogen / ..." />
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
          <el-form-item label="上下文策略（此方案默认与上限）">
            <el-select v-model="profileForm.entityMode" style="width: 100%">
              <el-option label="full 全量读全（推荐，协议/实体/状态全读）" value="full" />
              <el-option label="lite 均衡精简（省实体长度）" value="lite" />
              <el-option label="eco 超省控费（仅展本幕相关实体）" value="eco" />
            </el-select>
          </el-form-item>
          <el-form-item label="携带最近历史回合上限">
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
import { onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api } from '../api';
import { authState, refreshAuth } from '../state';

const router = useRouter();
const loaded = ref(false);
const refreshing = ref(false);
const overview = ref(null);
const testingId = ref('');
const checkingBalanceId = ref('');
const refreshingBalances = ref(false);
const balanceMap = reactive({});

const profileDialog = ref(false);
const savingProfile = ref(false);
const formTesting = ref(false);
const formTestResult = ref(null);
const formCheckingBalance = ref(false);
const formBalanceResult = ref(null);
const profileForm = reactive({
  id: '',
  name: '',
  baseURL: '',
  apiKey: '',
  hasKey: false,
  model: '',
  temperature: 0.9,
  maxTokens: 16384,
  historyTurns: 3,
  entityMode: 'full',
  lowThinking: true,
  dailyTurnLimit: 0,
  stream: true,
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

function fmtTime(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('zh-CN');
}

function openProfileDialog(p) {
  formTestResult.value = null;
  formBalanceResult.value = null;
  if (p) {
    profileForm.id = p.id;
    profileForm.name = p.name;
    profileForm.baseURL = p.baseURL;
    profileForm.apiKey = '';
    profileForm.hasKey = !!p.hasKey;
    profileForm.model = p.model;
    profileForm.temperature = Number(p.temperature ?? 0.9);
    profileForm.maxTokens = Number(p.maxTokens || 16384);
    profileForm.historyTurns = Number(p.historyTurns ?? 3);
    profileForm.entityMode = p.entityMode || 'full';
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
    profileForm.maxTokens = 16384;
    profileForm.historyTurns = 3;
    profileForm.entityMode = 'full';
    profileForm.lowThinking = true;
    profileForm.dailyTurnLimit = 0;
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
    await ElMessageBox.confirm(`确认删除共享方案「${p.name}」吗？当前绑定此方案的玩家将自动取消该权限。`, '删除方案', { type: 'warning' });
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

function fmtExpire(ts) {
  const ms = Number(ts) < 1e12 ? Number(ts) * 1000 : Number(ts);
  if (!Number.isFinite(ms) || ms <= 0) return '';
  return new Date(ms).toLocaleDateString('zh-CN');
}

async function checkProfileBalance(pid, silent = false) {
  checkingBalanceId.value = pid;
  try {
    const r = await api.checkSharedBalance({ profileId: pid });
    balanceMap[pid] = r;
    if (!silent) {
      if (r.ok) ElMessage.success(r.summary);
      else ElMessage.warning(r.error || '无法获取余额');
    }
    return r;
  } catch (e) {
    const err = { ok: false, error: e.message || '查余额失败' };
    balanceMap[pid] = err;
    if (!silent) ElMessage.error(err.error);
    return err;
  } finally {
    if (checkingBalanceId.value === pid) checkingBalanceId.value = '';
  }
}

async function checkAllBalances() {
  const list = (overview.value?.sharedProfiles || []).filter((p) => p.ready);
  if (!list.length) {
    ElMessage.info('暂无已填 Key 的共享方案');
    return;
  }
  refreshingBalances.value = true;
  try {
    const results = await Promise.all(list.map((p) => checkProfileBalance(p.id, true)));
    const okCount = results.filter((r) => r && r.ok).length;
    ElMessage.success(`已刷新 ${list.length} 个方案（${okCount} 个支持站内查余额）`);
  } finally {
    refreshingBalances.value = false;
  }
}

async function checkFormBalance() {
  formCheckingBalance.value = true;
  formBalanceResult.value = null;
  try {
    const r = await api.checkSharedBalance({
      profileId: profileForm.id,
      ai: { ...profileForm },
    });
    formBalanceResult.value = r;
    if (profileForm.id) balanceMap[profileForm.id] = r;
  } catch (e) {
    formBalanceResult.value = { ok: false, error: e.message || '查余额失败' };
  } finally {
    formCheckingBalance.value = false;
  }
}

async function assignSharedAIs(row, profileIds) {
  const prev = [...(row.sharedProfileIds || [])];
  row._toggling = true;
  try {
    await api.setUserSharedAI(row.id, { profileIds });
    await load(true);
    ElMessage.success(profileIds.length ? `已为 ${row.displayName} 开放 ${profileIds.length} 个共享 API` : `已关闭 ${row.displayName} 的全部共享 API`);
  } catch (e) {
    row.sharedProfileIds = prev;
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
