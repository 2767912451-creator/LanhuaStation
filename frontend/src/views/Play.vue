<template>
  <div v-if="script && save">
    <div class="play-layout">
      <div class="play-bg" v-if="display.showBackground" :style="{ backgroundImage: `url(${script.cover})` }"></div>
      <div v-if="mobileLeftOpen || mobileRightOpen" class="drawer-mask" @click="closeDrawers"></div>

      <!-- 左侧剧本信息（桌面侧栏 / 手机抽屉） -->
      <div class="play-left" :class="{ 'mobile-open': mobileLeftOpen }">
        <div class="drawer-head show-mobile">
          <b>剧本信息</b>
          <el-button size="small" circle @click="mobileLeftOpen = false">✕</el-button>
        </div>
        <img :src="script.cover" style="width: 100%; border-radius: 12px; border: 1px solid var(--omni-border)" alt="剧本封面" />
        <div>
          <div style="font-size: 17px; font-weight: 700">{{ script.name }}</div>
          <div style="font-size: 12.5px; color: var(--omni-text-2); margin-top: 3px">作者：{{ script.author }}</div>
        </div>
        <div style="font-size: 13px; color: var(--omni-text-2); line-height: 1.6; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden">
          {{ script.description }}
        </div>
        <div>
          <span v-for="t in script.tags.slice(0, 4)" :key="t" class="omni-tag">{{ t }}</span>
        </div>
        <div style="font-size: 12.5px; color: var(--omni-text-2)">版本：{{ script.version?.name }}</div>
        <div style="display: flex; flex-direction: column; gap: 8px; margin-top: 4px">
          <button class="omni-btn-accent" @click="mobileLeftOpen = false; worldlineDialog = true">⊕ 新的世界线</button>
          <button class="omni-btn-accent" @click="gotoDetail">▷ 返回剧本详情</button>
          <button class="omni-btn-plain" @click="mobileLeftOpen = false; doSaveWorldline()">▣ 保存世界线</button>
          <button class="omni-btn-plain" @click="mobileLeftOpen = false; openSaves()">▤ 读取世界线</button>
          <button v-if="script.isOwner" class="omni-btn-plain" @click="$router.push('/studio/edit/' + script.id)">✎ 编辑剧本设定</button>
          <button class="omni-btn-plain" @click="mobileLeftOpen = false; gameSettingsDialog = true">⚙ 显示设置</button>
        </div>
      </div>

      <!-- 中间剧情区 -->
      <div class="play-center">
        <!-- 顶部世界状态速览条 + 手机抽屉开关 -->
        <div class="play-hud">
          <el-button class="show-mobile" size="small" round @click="mobileLeftOpen = true">☰ 剧本</el-button>
          <div class="hud-chips">
            <span class="hud-chip">🌐 {{ save.state.worldline.name || save.worldlineId }}<template v-if="save.state.worldline.divergence"> · {{ save.state.worldline.divergence }}</template></span>
            <span class="hud-chip">⏳ 第 {{ playedTurnCount }} 回合</span>
            <span v-for="h in hudHighlights" :key="h.label" class="hud-chip hud-highlight" :title="h.value">
              {{ h.icon }} {{ h.label }}：{{ h.short }}
            </span>
          </div>
          <el-button class="show-mobile hud-right-btn" size="small" round type="primary" plain @click="mobileRightOpen = true">
            📊 状态
            <span v-if="changeSummary.length" class="hud-badge">{{ changeSummary.length }}</span>
          </el-button>
        </div>

        <div class="story-panel" ref="storyPanel">
          <div v-if="!streaming && currentPage?.userAction" class="player-action-quote">
            <span class="tag">你的行动</span>
            <span>{{ currentPage.userAction }}</span>
          </div>
          <div class="story-text md-body" v-html="storyHtml"></div>
          <div v-if="streaming" class="stream-status">
            <span class="cursor">▍</span>
            <span v-if="streamStatusText" class="syncing-pill">🔍 {{ streamStatusText }}</span>
            <span v-else-if="syncingState" class="syncing-pill">正在同步世界状态与账本……</span>
          </div>

          <div v-if="!streaming && diceOfPage.length" style="margin-top: 16px">
            <span class="dice-chip" v-for="(d, i) in diceOfPage" :key="i">
              🎲 <b>{{ d.name }}</b> {{ d.detail }} = {{ d.total }} · {{ d.hit }}
            </span>
          </div>
          <div v-else-if="streaming && streamingDice.length" style="margin-top: 16px">
            <span class="dice-chip" v-for="(d, i) in streamingDice" :key="i">
              🎲 <b>{{ d.name }}</b> {{ d.detail }} = {{ d.total }} · {{ d.hit }}
            </span>
          </div>

          <div v-if="pageOptions.length && !streaming && isLatest" style="margin-top: 18px; display: flex; flex-direction: column; gap: 8px">
            <button v-for="(o, i) in pageOptions" :key="i" class="choice-btn" @click="submitAction(o)">
              <span class="num">{{ i + 1 }}</span>
              <span>{{ o }}</span>
            </button>
          </div>

          <div class="story-pager">
            <span style="opacity: 0.75">{{ !streaming && pageSource === 'preset' ? '预设开局' : 'AI生成' }}</span>
            <el-button size="small" round :disabled="streaming || pageIndex <= 0" @click="pageIndex--">&lt; 上一页</el-button>
            <span>第 <b style="color: var(--omni-accent)">{{ displayTurnNum }}</b> / {{ displayTotalTurns }} 回合</span>
            <el-button size="small" round :disabled="streaming || pageIndex >= totalPages - 1" @click="pageIndex++">&gt; 下一页</el-button>
            <div style="flex: 1"></div>
            <span v-if="!streaming && lastUsage && isLatest" style="font-size: 12px; opacity: 0.7">
              本回合 {{ lastUsage.estimated ? '约 ' : '' }}{{ (lastUsage.totalTokens / 1000).toFixed(1) }}K tokens
            </span>
            <span v-if="streaming" style="color: var(--omni-accent)">推演中……</span>
          </div>
        </div>

        <!-- 输入区 -->
        <div class="input-bar" v-if="isLatest && !streaming">
          <textarea
            v-model="action"
            :placeholder="actionPlaceholder"
            @keydown.ctrl.enter.prevent="submitAction(action)"
          ></textarea>
          <div class="input-actions">
            <el-dropdown v-if="script.presetActions.length" @command="onPreset">
              <el-button size="small" round>预设行动 ▾</el-button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item v-for="p in script.presetActions" :key="p.name" :command="p.content">{{ p.name }}</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
            <el-button size="small" round :disabled="!canUndo" @click="undo">↩ 回退</el-button>
            <el-button size="small" round :disabled="!canRegenerate" @click="regenerate">⟳ 重推</el-button>
            <el-select
              v-if="availableModels.length > 0"
              v-model="selectedAiKey"
              size="small"
              style="width: 195px"
              placeholder="选择推演模型"
              @change="onModelChange"
            >
              <el-option
                v-for="m in availableModels"
                :key="m.key"
                :label="`🤖 ${m.label}`"
                :value="m.key"
              >
                <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px">
                  <span>{{ m.label }}</span>
                  <span style="font-size: 11.5px; opacity: 0.7">{{ m.model }}</span>
                </div>
              </el-option>
            </el-select>
            <el-button v-else size="small" type="warning" plain round @click="$router.push('/settings')">⚙ 去配 API</el-button>
            <div style="flex: 1"></div>
            <span class="hide-mobile" style="font-size: 12px; color: #77777e">Ctrl+Enter发送</span>
            <el-button type="primary" round :disabled="!action.trim()" @click="submitAction(action)">提交</el-button>
          </div>
        </div>
        <div class="input-bar" v-else style="text-align: center; color: var(--omni-text-2); font-size: 13px">
          <template v-if="streaming">
            <span>AI 正在推演，请稍候……</span>
            <el-button size="small" type="danger" plain round style="margin-left: 10px" @click="stopStreaming">⏹ 停止并退回输入</el-button>
          </template>
          <template v-else>
            <span>已回到历史回合（查看模式）。</span>
            <el-button size="small" round style="margin-left: 10px" @click="pageIndex = Math.max(0, totalPages - 1)">回到最新回合</el-button>
          </template>
        </div>
      </div>

      <!-- 右侧状态面板（桌面侧栏 / 手机抽屉） -->
      <div class="play-right" :class="{ 'mobile-open': mobileRightOpen }">
        <div class="drawer-head show-mobile">
          <b>世界状态面板</b>
          <el-button size="small" circle @click="mobileRightOpen = false">✕</el-button>
        </div>
        <div class="right-tabs">
          <div v-for="t in rightTabs" :key="t.key" class="right-tab" :class="{ active: rightTab === t.key }" @click="rightTab = t.key">
            {{ t.label }}<span v-if="changeTabs.has(t.key)" class="dot"></span>
          </div>
        </div>
        <div v-if="changeSummary.length" class="change-bar">
          本回合更新 <b>{{ changeSummary.length }}</b> 处：{{ changeSummary.slice(0, 5).map(c => c.label).join('、') }}<span v-if="changeSummary.length > 5"> 等{{ changeSummary.length }} 处</span>
        </div>
        <div class="state-list">
          <template v-if="rightTab === 'player'">
            <div class="state-item" :class="flashCls('worldline', 'main')">
              <div class="k">世界线 <span style="color: var(--omni-accent)">「{{ save.worldlineId }}」</span></div>
              <div class="v">已推演 {{ playedTurnCount }} 回合<span v-if="save.state.worldline.name"> · {{ save.state.worldline.name }}（{{ save.state.worldline.divergence }}）</span></div>
            </div>
            <div v-for="sec in playerSections" :key="sec.group" class="attr-section">
              <div class="attr-section-head" @click="toggleSection('player/' + sec.group)">
                {{ sec.group }} <span>{{ sectionOpen('player/' + sec.group) ? '▾' : '▸' }}</span>
              </div>
              <div v-if="sectionOpen('player/' + sec.group)">
                <div v-for="a in sec.attrs" :key="a.key" class="attr-card" :class="flashCls('entity', a.key)">
                  <div class="n">
                    {{ a.attrName }}
                    <el-tooltip v-if="a.rule" :content="a.rule" placement="top" :hide-after="0">
                      <span class="i">ⓘ</span>
                    </el-tooltip>
                  </div>
                  <div class="val md-body md-body-sm" v-html="renderMdCached(a.value || '—')"></div>
                </div>
              </div>
            </div>
          </template>

          <template v-else-if="isGroupTab(rightTab)">
            <div v-if="allGroupEntitiesCount > 3" class="entity-filter-row">
              <el-input v-model="entitySearch" size="small" clearable placeholder="搜索人物/地点/属性..." />
            </div>
            <div class="entity-tabs" v-if="currentGroupEntities.length">
              <div
                v-for="ent in currentGroupEntities"
                :key="ent.name"
                class="entity-tab"
                :class="{ active: currentEntity?.name === ent.name }"
                @click="selectedEntity[rightTab] = ent.name"
              >
                {{ ent.name }}
                <span v-if="changedEntityNames.has(rightTab + '|' + ent.name)" class="dot-sm"></span>
              </div>
            </div>
            <div v-if="currentEntity">
              <div v-for="sec in currentEntitySections" :key="sec.group" class="attr-section">
                <div class="attr-section-head" @click="toggleSection(rightTab + '/' + sec.group)">
                  {{ sec.group }} <span>{{ sectionOpen(rightTab + '/' + sec.group) ? '▾' : '▸' }}</span>
                </div>
                <div v-if="sectionOpen(rightTab + '/' + sec.group)">
                  <div v-for="a in sec.attrs" :key="a.key" class="attr-card" :class="flashCls('entity', a.key)">
                    <div class="n">
                      {{ a.attrName }}
                      <el-tooltip v-if="a.rule" :content="a.rule" placement="top" :hide-after="0">
                        <span class="i">ⓘ</span>
                      </el-tooltip>
                    </div>
                    <div class="val md-body md-body-sm" v-html="renderMdCached(a.value || '—')"></div>
                  </div>
                </div>
              </div>
            </div>
            <div v-else style="color: var(--omni-text-2); text-align: center; padding: 24px">（无匹配实体）</div>
          </template>

          <template v-else-if="rightTab === 'state'">
            <div v-for="s in script.states" :key="s.title" class="state-item" :class="flashCls('ledger', s.title)">
              <div class="k">{{ s.title }} <span style="color: var(--omni-accent)">实时账本</span></div>
              <div class="v md-body md-body-sm" v-html="renderMdCached(save.state.ledgers[s.title] || '（暂无记录，推演后自动维护）')"></div>
            </div>
            <div v-if="!script.states.length" style="color: var(--omni-text-2); text-align: center; padding: 24px">（无状态账本）</div>
          </template>

          <template v-else-if="rightTab === 'loop'">
            <template v-if="script.isOwner">
              <div v-for="e in script.loopEvents" :key="e.title" class="state-item">
                <div class="k">{{ e.title }} <span style="font-weight: 400; font-size: 12px">每 {{ e.freqValue }} {{ e.freqUnit }}</span></div>
                <div class="v md-body md-body-sm" v-html="renderMdCached(e.desc)"></div>
              </div>
              <div v-if="!script.loopEvents.length" style="color: var(--omni-text-2); text-align: center; padding: 24px">（无循环事件）</div>
            </template>
            <div v-else style="color: var(--omni-text-2); text-align: center; padding: 24px">
              {{ script.hiddenLoopCount ? `🔒 本剧本包含 ${script.hiddenLoopCount} 项周期事件，将在合适时机自然发生` : '（无循环事件）' }}
            </div>
          </template>

          <template v-else-if="rightTab === 'plot'">
            <div v-for="p in visiblePlotPoints" :key="p.title" class="state-item" :class="flashCls('plot', p.title)">
              <div class="k">{{ p.title }} <span style="color: var(--omni-accent); font-size: 12px">{{ save.state.plotStatus[p.title] || '未触发' }}</span></div>
              <div class="v md-body md-body-sm" v-html="renderMdCached(p.desc)"></div>
            </div>
            <div v-if="!script.isOwner && script.lockedPlotCount > 0" class="state-item" style="text-align: center; color: var(--omni-text-2)">
              🔒 还有 {{ script.lockedPlotCount }} 个未触发的隐藏剧情节点
            </div>
            <div v-if="!visiblePlotPoints.length && !(script.lockedPlotCount > 0)" style="color: var(--omni-text-2); text-align: center; padding: 24px">（暂无特别事件）</div>
          </template>

          <template v-else-if="rightTab === 'lexicon'">
            <div class="lexicon-progress">
              <span>已解锁 <b>{{ unlockedCount }}</b> / {{ script.lexicon.length }}</span>
              <div class="bar"><div class="fill" :style="{ width: (script.lexicon.length ? (unlockedCount / script.lexicon.length) * 100 : 0) + '%' }"></div></div>
            </div>
            <div v-for="(l, idx) in script.lexicon" :key="l.title || ('locked-' + idx)" class="state-item" :class="l.title ? flashCls('lexicon', l.title) : {}">
              <div class="k">
                {{ unlocked(l) ? l.title : '？？？' }}
                <span style="font-size: 12px" :style="unlocked(l) ? 'color: var(--omni-accent)' : 'color: #666'">{{ unlocked(l) ? '已解锁' : '未解锁' }}</span>
              </div>
              <div class="v md-body md-body-sm" v-html="renderMdCached(unlocked(l) ? l.desc : '继续推演以解锁该词条。')"></div>
            </div>
          </template>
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

    <!-- 游玩设置 -->
    <el-dialog v-model="gameSettingsDialog" title="显示设置" width="440px" class="mobile-dialog">
      <div class="form-row"><label>主题</label><div class="ctrl"><el-radio-group v-model="display.theme"><el-radio-button value="dark">夜间</el-radio-button><el-radio-button value="light">白天</el-radio-button></el-radio-group></div></div>
      <div class="form-row"><label>字号</label><div class="ctrl"><el-slider v-model="display.fontSize" :min="14" :max="22" show-input style="padding-right: 8px" /></div></div>
      <div class="form-row"><label>字体</label><div class="ctrl"><el-radio-group v-model="display.fontFamily"><el-radio-button value="system">系统字体</el-radio-button><el-radio-button value="serif">宋体</el-radio-button></el-radio-group></div></div>
      <div class="form-row"><label>行距</label><div class="ctrl"><el-radio-group v-model="display.lineHeight"><el-radio-button value="compact">紧凑</el-radio-button><el-radio-button value="normal">标准</el-radio-button><el-radio-button value="loose">宽松</el-radio-button></el-radio-group></div></div>
      <div class="form-row"><label>游玩页背景图</label><div class="ctrl"><el-radio-group v-model="display.showBackground"><el-radio-button :value="true">有背景图就显示</el-radio-button><el-radio-button :value="false">始终不显示</el-radio-button></el-radio-group></div></div>
      <template #footer>
        <el-button @click="gameSettingsDialog = false">关闭</el-button>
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
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api, streamTurn } from '../api';
import { appSettings, applyDisplayVars, applyTheme, authState, loadAppSettings, openAuthModal, refreshAuth } from '../state';
import { renderMarkdown, splitStreamingNarrative } from '../utils/markdown';

const route = useRoute();
const router = useRouter();
const scriptId = route.params.id;

const script = ref(null);
const save = ref(null);
const pageIndex = ref(0);
const action = ref('');
const streaming = ref(false);
const streamingText = ref('');
const streamingHtml = ref('');
const syncingState = ref(false);
const streamStatusText = ref('');
const streamingDice = ref([]);
const lastUsage = ref(null);
const selectedAiKey = ref('');
const availableModels = computed(() => appSettings.availableModels || []);
const worldlineDialog = ref(false);
const gameSettingsDialog = ref(false);
const savesDialog = ref(false);
const saves = ref([]);
const newWl = ref({ diceEnabled: true, firstTurnSource: 'preset' });
const display = reactive({ theme: 'dark', fontSize: 17, fontFamily: 'system', lineHeight: 'normal', showBackground: true });
let displayReady = false;
let saveDisplayTimer = null;

// 手机端侧栏抽屉开关
const mobileLeftOpen = ref(false);
const mobileRightOpen = ref(false);
function closeDrawers() {
  mobileLeftOpen.value = false;
  mobileRightOpen.value = false;
}

const rightTab = ref('player');
const entitySearch = ref('');
const fixedKeys = new Set(['player', 'state', 'loop', 'plot', 'lexicon']);
function isGroupTab(key) {
  return !fixedKeys.has(key);
}
const storyPanel = ref(null);

function renderMdCached(text) {
  return renderMarkdown(text);
}

// 把每条 assistant 回复和其前置的玩家行动配对，方便翻页回顾
const pagedTurns = computed(() => {
  if (!save.value?.turns) return [];
  const out = [];
  const turns = save.value.turns;
  for (let i = 0; i < turns.length; i++) {
    const t = turns[i];
    if (t.role !== 'assistant') continue;
    let userAction = '';
    if (i > 0 && turns[i - 1].role === 'user') {
      const prev = turns[i - 1];
      if (!prev.isSystem && !String(prev.content || '').startsWith('（系统指令）')) {
        userAction = prev.content;
      }
    }
    out.push({ ...t, userAction });
  }
  return out;
});

const totalPages = computed(() => pagedTurns.value.length);
const isLatest = computed(() => (totalPages.value === 0 ? !streaming.value : pageIndex.value === totalPages.value - 1 && !streaming.value));
const currentPage = computed(() => pagedTurns.value[pageIndex.value] || null);
const pageSource = computed(() => currentPage.value?.source || 'ai');
const diceOfPage = computed(() => currentPage.value?.dice || []);
const pageOptions = computed(() => (streaming.value ? [] : currentPage.value?.options || []));

const displayTotalTurns = computed(() => (streaming.value ? totalPages.value + 1 : totalPages.value));
const displayTurnNum = computed(() => (streaming.value ? totalPages.value + 1 : totalPages.value ? pageIndex.value + 1 : 0));

const renderedPageHtml = computed(() => renderMarkdown(currentPage.value ? currentPage.value.content : ''));
const storyHtml = computed(() => (streaming.value ? streamingHtml.value : renderedPageHtml.value));

const playedTurnCount = computed(() => {
  if (!save.value?.turns) return 0;
  return save.value.turns.filter((t) => t.role === 'user' && !t.isSystem && !String(t.content || '').startsWith('（系统指令）')).length;
});
const canUndo = computed(() => playedTurnCount.value >= 1);
const canRegenerate = computed(() => {
  const turns = save.value?.turns;
  return Boolean(turns && turns.length >= 2 && turns[turns.length - 1].role === 'assistant');
});
const actionPlaceholder = ref('在这里自定义你的行动...');

// 合并剧本基础实体与当前世界线 AI 动态新建实体
const allScriptEntities = computed(() => {
  const base = script.value?.entities || [];
  const dyn = save.value?.state?.dynamicEntities || [];
  return dyn.length ? base.concat(dyn) : base;
});

// 右侧标签动态生成：只要组内存在非玩家主控的可见实体，就必须显示该实体组标签（修复同组混有玩家与NPC时整组被隐藏的 bug）
const rightTabs = computed(() => {
  const tabs = [{ key: 'player', label: '玩家' }];
  const seen = new Set();
  for (const e of allScriptEntities.value) {
    if (e.hidden) continue;
    if (e.group === '玩家' || e.group === '玩家主控面板' || e.isPlayer) continue;
    if (seen.has(e.group)) continue;
    seen.add(e.group);
    tabs.push({ key: e.group, label: e.group });
  }
  tabs.push({ key: 'state', label: '状态' });
  if (script.value?.isOwner || (script.value?.hiddenLoopCount || 0) > 0 || (script.value?.loopEvents?.length || 0) > 0) {
    tabs.push({ key: 'loop', label: '周期事件' });
  }
  tabs.push({ key: 'plot', label: '特别事件日志' }, { key: 'lexicon', label: '图鉴' });
  return tabs;
});

function groupedAttrs(attrs) {
  const sections = [];
  const secMap = new Map();
  for (const a of attrs) {
    let sec = secMap.get(a.attrGroup);
    if (!sec) {
      sec = { group: a.attrGroup, attrs: [] };
      secMap.set(a.attrGroup, sec);
      sections.push(sec);
    }
    sec.attrs.push(a);
  }
  return sections;
}

const entitiesByGroup = computed(() => {
  const groups = new Map();
  if (!save.value) return groups;
  const entityValues = save.value.state.entityValues || {};
  for (const e of allScriptEntities.value) {
    if (e.hidden) continue;
    if (e.group === '玩家' || e.group === '玩家主控面板' || e.isPlayer) continue;
    let entMap = groups.get(e.group);
    if (!entMap) {
      entMap = new Map();
      groups.set(e.group, entMap);
    }
    let ent = entMap.get(e.name);
    if (!ent) {
      ent = { name: e.name, attrs: [] };
      entMap.set(e.name, ent);
    }
    const key = `${e.group}|${e.name}|${e.attrGroup}|${e.attrName}`;
    const val = entityValues[key] !== undefined ? entityValues[key] : e.value;
    ent.attrs.push({ attrGroup: e.attrGroup || '其他', attrName: e.attrName, value: val, rule: e.rule, key });
  }
  const out = new Map();
  for (const [g, entMap] of groups.entries()) {
    out.set(g, [...entMap.values()]);
  }
  return out;
});

const selectedEntity = reactive({});
const allGroupEntitiesCount = computed(() => (entitiesByGroup.value.get(rightTab.value) || []).length);
const currentGroupEntities = computed(() => {
  const list = entitiesByGroup.value.get(rightTab.value) || [];
  const q = entitySearch.value.trim().toLowerCase();
  if (!q) return list;
  return list.filter(
    (ent) =>
      ent.name.toLowerCase().includes(q) ||
      ent.attrs.some((a) => a.attrName.toLowerCase().includes(q) || String(a.value || '').toLowerCase().includes(q))
  );
});
const currentEntity = computed(() => {
  const list = currentGroupEntities.value;
  if (!list.length) return null;
  const pick = selectedEntity[rightTab.value];
  return list.find((e) => e.name === pick) || list[0];
});
const currentEntitySections = computed(() => (currentEntity.value ? groupedAttrs(currentEntity.value.attrs) : []));

watch(rightTab, () => {
  entitySearch.value = '';
});

// 玩家主控面板
const playerSections = computed(() => {
  if (!save.value) return [];
  const entityValues = save.value.state.entityValues || {};
  const map = new Map();
  for (const e of allScriptEntities.value) {
    if (!e.isPlayer && e.group !== '玩家主控面板' && e.group !== '玩家') continue;
    let ent = map.get(e.name);
    if (!ent) {
      ent = { name: e.name, attrs: [] };
      map.set(e.name, ent);
    }
    const key = `${e.group}|${e.name}|${e.attrGroup}|${e.attrName}`;
    const val = entityValues[key] !== undefined ? entityValues[key] : e.value;
    ent.attrs.push({ attrGroup: e.attrGroup || '主控信息', attrName: e.attrName, value: val, rule: e.rule, key });
  }
  const sections = [];
  for (const ent of map.values()) {
    for (const sec of groupedAttrs(ent.attrs)) sections.push(sec);
  }
  return sections;
});

// 顶部 HUD 速览标签（自动提取玩家核心时间/位置/状态属性）
const hudHighlights = computed(() => {
  const picks = [];
  const patterns = [
    { re: /时间|日期|时刻/, icon: '🕒' },
    { re: /位置|地点|所在|场景/, icon: '📍' },
    { re: /状态|健康|生命|体力|理智/, icon: '💫' },
  ];
  const used = new Set();
  for (const sec of playerSections.value) {
    for (const a of sec.attrs) {
      if (!a.value) continue;
      for (const p of patterns) {
        if (!used.has(p.icon) && p.re.test(a.attrName)) {
          used.add(p.icon);
          const clean = String(a.value).replace(/\s+/g, ' ').trim();
          picks.push({
            icon: p.icon,
            label: a.attrName,
            value: clean,
            short: clean.length > 16 ? clean.slice(0, 16) + '…' : clean,
          });
        }
      }
    }
  }
  return picks;
});

const playerAttrKeys = computed(() => {
  const set = new Set();
  for (const s of playerSections.value) {
    for (const a of s.attrs) set.add(a.key);
  }
  return set;
});

const visiblePlotPoints = computed(() => {
  if (!script.value || !save.value) return [];
  if (script.value.isOwner) return script.value.plotPoints || [];
  return (script.value.plotPoints || []).filter((p) => {
    const st = save.value.state.plotStatus[p.title];
    return st && st !== '未触发';
  });
});

const unlockedSet = computed(() => new Set(save.value?.state?.lexiconUnlocked || []));
function unlocked(l) {
  if (l.locked) return false;
  return unlockedSet.value.has(l.title) || l.visible;
}
const unlockedCount = computed(() => (script.value?.lexicon || []).filter((l) => unlocked(l)).length);

// 分节折叠状态（默认全部展开）
const openSections = reactive({});
function sectionOpen(key) {
  return openSections[key] !== false;
}
function toggleSection(key) {
  openSections[key] = !sectionOpen(key);
}

// ---------- 本回合变更高亮 ----------
const changeMap = reactive({});
const changeSummary = ref([]);
const FLASH_MS = 8000;
let flashTimer = null;

function applyChangeHighlights(changes) {
  for (const k of Object.keys(changeMap)) delete changeMap[k];
  const now = Date.now();
  const summary = [];
  for (const c of changes || []) {
    const mapKey = `${c.kind}:${c.key}`;
    changeMap[mapKey] = { del: !!c.del, ts: now };
    let tab = '', label = c.label || c.key;
    if (c.kind === 'entity') {
      tab = playerAttrKeys.value.has(c.key) ? 'player' : c.group;
      label = `${c.name} · ${c.attrName}`;
    } else if (c.kind === 'ledger') tab = 'state';
    else if (c.kind === 'plot') tab = 'plot';
    else if (c.kind === 'lexicon') tab = 'lexicon';
    else if (c.kind === 'worldline') tab = 'player';
    summary.push({ label, tab, del: c.del, group: c.group, name: c.name, kind: c.kind });
  }
  changeSummary.value = summary;
  if (flashTimer) clearTimeout(flashTimer);
  flashTimer = setTimeout(() => {
    for (const k of Object.keys(changeMap)) {
      if (Date.now() - changeMap[k].ts >= FLASH_MS) delete changeMap[k];
    }
  }, FLASH_MS + 200);
}

const changeTabs = computed(() => new Set(changeSummary.value.map((c) => c.tab).filter(Boolean)));
const changedEntityNames = computed(() => {
  const set = new Set();
  for (const c of changeSummary.value) {
    if (c.kind === 'entity' && c.group && c.name) set.add(`${c.group}|${c.name}`);
  }
  return set;
});

function flashCls(kind, key) {
  const c = changeMap[`${kind}:${key}`];
  if (!c) return {};
  return c.del ? { 'flash-del': true } : { 'flash-add': true };
}

// 游玩页内显示设置即时生效并节流持久化
watch(
  display,
  () => {
    if (!displayReady) return;
    applyTheme(display.theme);
    applyDisplayVars(display);
    Object.assign(appSettings.display, display);
    clearTimeout(saveDisplayTimer);
    saveDisplayTimer = setTimeout(() => {
      api.saveSettings({ display: { ...display } }).catch(() => {});
    }, 250);
  },
  { deep: true }
);

// 流式 Markdown 渲染节流
let streamRenderTimer = null;
let scrollRaf = null;
function flushStreamRender() {
  streamRenderTimer = null;
  const { text, syncingState: syncing } = splitStreamingNarrative(streamingText.value);
  syncingState.value = syncing;
  streamingHtml.value = renderMarkdown(text);
  scrollBottom();
}
function scheduleStreamRender() {
  if (!streamRenderTimer) {
    streamRenderTimer = setTimeout(flushStreamRender, 45);
  }
}
function resetStreamState() {
  clearTimeout(streamRenderTimer);
  streamRenderTimer = null;
  streamingText.value = '';
  streamingHtml.value = '';
  syncingState.value = false;
  streamStatusText.value = '';
  streamingDice.value = [];
}

function scrollBottom() {
  if (scrollRaf) return;
  scrollRaf = requestAnimationFrame(() => {
    scrollRaf = null;
    if (storyPanel.value) storyPanel.value.scrollTop = storyPanel.value.scrollHeight;
  });
}

function mergeRevealed(revealed) {
  if (!revealed || !script.value) return;
  if (Array.isArray(revealed.lexicon)) script.value.lexicon = revealed.lexicon;
  if (Array.isArray(revealed.plotPoints)) script.value.plotPoints = revealed.plotPoints;
  if (typeof revealed.lockedPlotCount === 'number') script.value.lockedPlotCount = revealed.lockedPlotCount;
}

async function loadAll() {
  await refreshAuth();
  if (!authState.user) {
    ElMessage.info('请先登录后开始游玩');
    openAuthModal();
    router.replace('/script/' + scriptId);
    return;
  }
  const [sData, activeData, settingsData] = await Promise.all([
    api.getScript(scriptId),
    api.getActive(scriptId),
    loadAppSettings(true),
  ]);
  script.value = sData;
  save.value = activeData;
  if (!save.value) {
    ElMessage.warning('当前没有进行中的世界线');
    router.replace('/script/' + scriptId);
    return;
  }
  newWl.value.diceEnabled = save.value.options?.diceEnabled ?? true;
  pageIndex.value = Math.max(0, totalPages.value - 1);
  // 恢复未提交的本地草稿（防止误关页面或上次推演失败丢失输入）
  const draftKey = `wlh_draft_${scriptId}_${save.value.worldlineId || 'default'}`;
  const savedDraft = localStorage.getItem(draftKey);
  if (savedDraft && !action.value.trim()) {
    action.value = savedDraft;
  }
  displayReady = false;
  selectedAiKey.value = settingsData.activeAiKey || (settingsData.availableModels?.[0]?.key || '');
  Object.assign(display, settingsData.display || {});
  applyTheme(display.theme);
  applyDisplayVars(display);
  displayReady = true;
}

function saveDraft(val) {
  if (!save.value) return;
  const draftKey = `wlh_draft_${scriptId}_${save.value.worldlineId || 'default'}`;
  if (String(val || '').trim()) localStorage.setItem(draftKey, val);
  else localStorage.removeItem(draftKey);
}
watch(action, saveDraft);

async function startNew() {
  const r = await api.newWorldline(scriptId, newWl.value);
  worldlineDialog.value = false;
  action.value = '';
  save.value = r.save;
  pageIndex.value = 0;
  changeSummary.value = [];
  if (r.needGenerate) {
    await generateFirstTurn();
  }
}

let ctrl = null;
let pendingAttempt = null;

function restoreFailedAction(attempt) {
  if (!attempt || attempt.isSystem) return;
  if (attempt.text && !action.value.trim()) {
    action.value = attempt.text;
  }
}

function stopStreaming() {
  if (!streaming.value) return;
  ctrl?.abort?.();
  ctrl = null;
  streaming.value = false;
  resetStreamState();
  const attempt = pendingAttempt;
  pendingAttempt = null;
  restoreFailedAction(attempt);
  ElMessage.info(attempt && !attempt.isSystem ? '已取消推演，您的输入已保留在输入框中。' : '已取消推演');
}

function runTurnStream(turnAction, { isSystem = false, regenerate = false } = {}) {
  streaming.value = true;
  pendingAttempt = { text: isSystem ? '' : turnAction, isSystem, regenerate };
  resetStreamState();
  ctrl = streamTurn(scriptId, turnAction, {
    isSystem,
    regenerate,
    aiProfileKey: selectedAiKey.value || '',
    onDice: (d) => {
      streamingDice.value = d || [];
    },
    onStatus: (text) => {
      streamStatusText.value = text || '';
    },
    onReset: () => {
      streamingText.value = '';
      streamingHtml.value = '';
    },
    onDelta: (piece) => {
      if (piece) streamStatusText.value = '';
      streamingText.value += piece;
      scheduleStreamRender();
    },
    onDone: (s, stats, parsed, changes, revealed, usage) => {
      clearTimeout(streamRenderTimer);
      streamRenderTimer = null;
      pendingAttempt = null;
      lastUsage.value = usage || null;
      save.value = s;
      mergeRevealed(revealed);
      streaming.value = false;
      resetStreamState();
      if (!isSystem) saveDraft('');
      pageIndex.value = Math.max(0, totalPages.value - 1);
      applyChangeHighlights(changes);
      scrollBottom();
      warnIfUnparsed(parsed);
    },
    onError: async (m, code) => {
      streaming.value = false;
      resetStreamState();
      const attempt = pendingAttempt;
      pendingAttempt = null;
      restoreFailedAction(attempt);
      if (code === 'NO_API_CONFIG' || String(m).includes('尚未配置 AI')) {
        try {
          await ElMessageBox.confirm(m, '需要先配置 AI 接口', {
            confirmButtonText: '去设置配置 API',
            cancelButtonText: '查看新手教程',
            distinguishCancelAndClose: true,
            type: 'warning',
          });
          router.push('/settings');
        } catch (act) {
          if (act === 'cancel') router.push('/guide');
        }
      } else {
        const suffix = attempt && !attempt.isSystem && attempt.text ? '（已将您的输入放回输入框）' : '';
        ElMessage.error(m + suffix);
      }
    },
  });
}

async function generateFirstTurn() {
  pageIndex.value = 0;
  runTurnStream('（系统指令）请按照剧本设定生成本剧本的第一回合开场内容。', { isSystem: true });
}

function warnIfUnparsed(parsed) {
  if (!parsed) {
    ElMessage.warning('本回合 AI 未返回状态更新 JSON 块，右侧面板未同步（可在设置里调整模型或重推一次）');
  }
}

function submitAction(text) {
  const t = String(text || '').trim();
  if (!t || streaming.value) return;
  action.value = '';
  runTurnStream(t);
}

async function undo() {
  try {
    const r = await api.undo(scriptId);
    save.value = r.save;
    mergeRevealed(r.revealed);
    pageIndex.value = Math.max(0, totalPages.value - 1);
    changeSummary.value = [];
    ElMessage.success('已回退一回合');
  } catch (e) {
    ElMessage.error(e.message);
  }
}

async function regenerate() {
  if (streaming.value) return;
  const turns = save.value?.turns;
  if (!turns || turns.length < 2 || turns[turns.length - 1].role !== 'assistant' || turns[turns.length - 2].role !== 'user') {
    ElMessage.warning('没有可重新推演的回合');
    return;
  }
  const lastUserTurn = turns[turns.length - 2];
  const lastText = String(lastUserTurn.content || '').trim();
  const isSys = Boolean(lastUserTurn.isSystem || lastText.startsWith('（系统指令）'));
  // 不提前破坏现有存档：由后端携带 regenerate:true 推演成功后才替换最后一回合
  runTurnStream(lastText, { isSystem: isSys, regenerate: true });
}

async function doSaveWorldline() {
  try {
    const { value } = await ElMessageBox.prompt('给这条世界线起个名字', '保存世界线', {
      inputValue: '世界线 ' + new Date().toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
    });
    await api.saveWorldline(scriptId, value);
    ElMessage.success('世界线已保存');
  } catch (e) {
    if (e !== 'cancel' && e?.message) ElMessage.error(e.message);
  }
}

async function openSaves() {
  saves.value = await api.listSaves(scriptId);
  savesDialog.value = true;
}

async function loadSave(file) {
  await api.loadWorldline(scriptId, file);
  savesDialog.value = false;
  ElMessage.success('已读取世界线');
  await loadAll();
}

async function removeSave(file) {
  await api.deleteSave(scriptId, file);
  saves.value = await api.listSaves(scriptId);
}

function gotoDetail() {
  router.push('/script/' + scriptId);
}

function onPreset(content) {
  submitAction(content);
}

async function onModelChange(key) {
  try {
    const saved = await api.selectModel(key);
    appSettings.activeAiKey = saved.activeAiKey || key;
    const hit = availableModels.value.find((m) => m.key === key);
    ElMessage.success(`已切换推演模型为：${hit ? hit.label : key}`);
  } catch (e) {
    ElMessage.error(e.message || '切换模型失败');
  }
}

onMounted(async () => {
  await loadAll();
  if (save.value && route.query.generateFirst === '1') {
    router.replace('/play/' + scriptId);
    if (save.value.turns.length === 0) await generateFirstTurn();
  }
});

onBeforeUnmount(() => {
  ctrl?.abort?.();
  clearTimeout(streamRenderTimer);
  clearTimeout(saveDisplayTimer);
  clearTimeout(flashTimer);
  if (scrollRaf) cancelAnimationFrame(scrollRaf);
});
</script>

<style scoped>
.stream-status { display: flex; align-items: center; gap: 10px; margin-top: 8px; }
.cursor { animation: blink 1s infinite; color: var(--omni-accent); }
@keyframes blink { 50% { opacity: 0; } }
.syncing-pill {
  font-size: 12px;
  color: var(--omni-accent);
  background: rgba(232, 162, 59, 0.12);
  border: 1px solid rgba(232, 162, 59, 0.35);
  padding: 2px 10px;
  border-radius: 20px;
}
</style>
