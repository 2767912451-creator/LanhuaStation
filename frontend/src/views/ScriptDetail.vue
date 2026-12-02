<template>
  <div class="detail-container" v-if="script">
    <div class="detail-layout">
      <div class="detail-sidebar">
        <img :src="script.cover" alt="剧本封面" class="detail-cover" />
        <div class="omni-card" style="padding: 16px; margin-top: 14px; display: flex; flex-direction: column; gap: 10px">
          <div style="font-size: 13px; color: var(--omni-text-2)">世界线控制（版本 {{ script.version?.name || 'v1.0' }}）</div>
          <button class="omni-btn-accent" @click="onNewWorldlineClick">⊕ 新的世界线</button>
          <button class="omni-btn-accent" :disabled="!active" @click="$router.push('/play/' + script.id)">▷ 继续最后的世界线</button>
          <button class="omni-btn-plain" @click="onOpenSavesClick">▣ 读取世界线</button>
          <button v-if="script.isOwner" class="omni-btn-plain" @click="$router.push('/studio/edit/' + script.id)">✎ 编辑剧本设定</button>
          <div v-else class="privacy-note">
            🔒 他人剧本仅支持游玩，设定与源码已隐藏且不可导出
          </div>
          <div style="font-size: 12.5px; color: var(--omni-text-2)" v-if="active">
            进行中：{{ active.worldlineId }} · 已推演 {{ playedTurns }} 回合
          </div>
          <div v-else-if="!authState.user" style="font-size: 12.5px; color: var(--omni-text-2)">
            登录后即可保存专属世界线进度
          </div>
        </div>
      </div>

      <div class="detail-main">
        <h1 style="margin: 0 0 6px; display: flex; align-items: center; gap: 10px; flex-wrap: wrap">
          <span>{{ script.name }}</span>
          <span v-if="script.isOwner" class="owner-badge">我的剧本</span>
          <span v-if="script.isPublic === false" class="private-badge">私密</span>
        </h1>
        <div style="color: var(--omni-text-2); font-size: 14px; margin-bottom: 12px">
          作者：{{ script.author || '佚名' }} · {{ script.category }} · {{ script.plays || 0 }}位 旅者
        </div>
        <div style="margin-bottom: 12px">
          <span v-for="t in script.tags" :key="t" class="omni-tag">{{ t }}</span>
        </div>
        <div class="omni-card md-body" style="padding: 18px 20px; line-height: 1.8; font-size: 14.5px; max-height: 420px; overflow-y: auto" v-html="descriptionHtml"></div>
        <div class="omni-card" style="padding: 14px 20px; margin-top: 14px; font-size: 13.5px; color: var(--omni-text-2)">
          当前版本 {{ script.version?.name || 'v1.0' }} · 开局时间：{{ script.version?.startTime || '—' }} ·
          骰子检定{{ script.version?.diceDefault === false ? '关闭' : '默认开启' }} ·
          实体 {{ script.entityCount ?? script.entities?.length ?? 0 }} ·
          词条 {{ script.lexiconCount ?? script.lexicon?.length ?? 0 }} ·
          剧情点 {{ script.plotPointCount ?? script.plotPoints?.length ?? 0 }}
        </div>
      </div>
    </div>

    <!-- 新世界线规则设定 -->
    <el-dialog v-model="worldlineDialog" title="世界线规则设定" width="460px" class="mobile-dialog">
      <div style="margin-bottom: 16px">
        <div style="margin-bottom: 8px; font-weight: 600">骰子检定</div>
        <el-radio-group v-model="newWl.diceEnabled">
          <el-radio-button :value="true">开启（默认）</el-radio-button>
          <el-radio-button :value="false">关闭</el-radio-button>
        </el-radio-group>
        <div style="font-size: 12px; color: var(--omni-text-2); margin-top: 6px">开启后每回合由系统预掷骰并注入推演。</div>
      </div>
      <div style="margin-bottom: 16px">
        <div style="margin-bottom: 8px; font-weight: 600">第一回合</div>
        <el-radio-group v-model="newWl.firstTurnSource">
          <el-radio-button value="preset">从作者预设的第一回合开始（默认）</el-radio-button>
          <el-radio-button value="ai">让AI来生成第一回合</el-radio-button>
        </el-radio-group>
      </div>
      <template #footer>
        <el-button @click="worldlineDialog = false">取消</el-button>
        <el-button type="primary" @click="startNew">确认并开始</el-button>
      </template>
    </el-dialog>

    <!-- 读取世界线 -->
    <el-dialog v-model="savesDialog" title="读取世界线" width="560px" class="mobile-dialog">
      <div v-if="saves.length === 0" style="color: var(--omni-text-2); padding: 20px; text-align: center">还没有保存过世界线</div>
      <div v-for="s in saves" :key="s.id" class="state-item" style="display: flex; align-items: center; gap: 10px">
        <div style="flex: 1">
          <div class="k">{{ s.name }}</div>
          <div class="v" style="max-height: none">{{ s.worldlineId }} · {{ s.turnCount }} 条消息 · {{ new Date(s.updatedAt).toLocaleString('zh-CN') }}</div>
        </div>
        <el-button size="small" type="primary" @click="loadSave(s.file)">读取</el-button>
        <el-button size="small" type="danger" plain @click="removeSave(s.file)">删除</el-button>
      </div>
    </el-dialog>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api } from '../api';
import { authState, openAuthModal, refreshAuth } from '../state';
import { renderMarkdown } from '../utils/markdown';

const props = defineProps({ id: String });
const router = useRouter();
const script = ref(null);
const active = ref(null);
const saves = ref([]);
const worldlineDialog = ref(false);
const savesDialog = ref(false);
const newWl = ref({ diceEnabled: true, firstTurnSource: 'preset' });

const descriptionHtml = computed(() => renderMarkdown(script.value?.description || '（暂无简介）'));
const playedTurns = computed(() => {
  if (!active.value?.turns) return 0;
  return active.value.turns.filter((t) => t.role === 'user' && !t.isSystem && !String(t.content || '').startsWith('（系统指令）')).length;
});

function requireLogin() {
  if (authState.user) return true;
  ElMessage.info('请先登录后再开启或读取专属世界线');
  openAuthModal();
  return false;
}

function onNewWorldlineClick() {
  if (!requireLogin()) return;
  worldlineDialog.value = true;
}

async function onOpenSavesClick() {
  if (!requireLogin()) return;
  await openSaves();
}

async function refresh() {
  await refreshAuth();
  try {
    script.value = await api.getScript(props.id);
    active.value = authState.user ? await api.getActive(props.id) : null;
    newWl.value.diceEnabled = script.value.version?.diceDefault !== false;
  } catch (e) {
    ElMessage.error(e.message || '加载失败');
    router.replace('/');
  }
}

async function startNew() {
  const r = await api.newWorldline(props.id, newWl.value);
  worldlineDialog.value = false;
  if (r.needGenerate) {
    router.push({ path: '/play/' + props.id, query: { generateFirst: '1' } });
  } else {
    router.push('/play/' + props.id);
  }
}

async function openSaves() {
  saves.value = await api.listSaves(props.id);
  savesDialog.value = true;
}

async function loadSave(file) {
  await api.loadWorldline(props.id, file);
  savesDialog.value = false;
  ElMessage.success('已读取世界线');
  router.push('/play/' + props.id);
}

async function removeSave(file) {
  await api.deleteSave(props.id, file);
  saves.value = await api.listSaves(props.id);
}

onMounted(refresh);
</script>
