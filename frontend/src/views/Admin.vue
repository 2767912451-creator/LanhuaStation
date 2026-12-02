<template>
  <div class="page-container" v-if="loaded">
    <div class="admin-header">
      <div>
        <h1 style="margin: 0; font-size: 22px; display: flex; align-items: center; gap: 8px">
          👑 兰花小站 · 管理员后台
        </h1>
        <div style="color: var(--omni-text-2); font-size: 13px; margin-top: 4px">
          仅展示用户注册信息、创作统计与游玩世界线记录（严格隔离并隐藏所有用户的个人 API 配置）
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

    <!-- 用户注册与游玩信息 -->
    <div class="omni-card" style="padding: 18px 20px; margin-bottom: 20px" v-if="overview">
      <div style="display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 14px">
        <h2 style="margin: 0; font-size: 17px">注册用户与游玩详情（点击左侧 ▶ 展开该用户的剧本与存档明细）</h2>
        <span style="font-size: 12.5px; color: var(--omni-text-2)">打开「共享AI」开关后，该用户无需自己填 Key 即可使用你的站点 AI 推演</span>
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
        <el-table-column prop="username" label="用户名" min-width="115" />
        <el-table-column prop="displayName" label="昵称" min-width="115" />
        <el-table-column label="身份" width="85">
          <template #default="{ row }">
            <span v-if="row.role === 'admin'" class="role-chip">管理员</span>
            <span v-else style="color: var(--omni-text-2)">玩家</span>
          </template>
        </el-table-column>
        <el-table-column label="共享AI权限" width="120">
          <template #default="{ row }">
            <span v-if="row.role === 'admin'" class="owner-badge">站点默认</span>
            <el-switch
              v-else
              v-model="row.allowSharedAI"
              :loading="!!row._toggling"
              size="small"
              active-text="开"
              inactive-text="关"
              @change="(val) => toggleSharedAI(row, val)"
            />
          </template>
        </el-table-column>
        <el-table-column prop="createdScriptCount" label="自建剧本" width="80" />
        <el-table-column prop="playedScriptCount" label="玩过剧本" width="80" />
        <el-table-column prop="totalTurns" label="总回合" width="75" />
        <el-table-column prop="totalSnapshots" label="快照" width="65" />
        <el-table-column label="注册时间" width="160">
          <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column label="最近活跃" width="160">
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
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api } from '../api';
import { authState, refreshAuth } from '../state';

const router = useRouter();
const loaded = ref(false);
const refreshing = ref(false);
const overview = ref(null);

function fmtTime(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('zh-CN');
}

async function toggleSharedAI(row, val) {
  row._toggling = true;
  try {
    await api.setUserSharedAI(row.id, val);
    ElMessage.success(val ? `已向 ${row.displayName} 开放共享 AI` : `已关闭 ${row.displayName} 的共享 AI`);
  } catch (e) {
    row.allowSharedAI = !val;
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
