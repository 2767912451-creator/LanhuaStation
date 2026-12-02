<template>
  <div class="page-container">
    <div v-if="authState.loaded && !authState.user" class="omni-card" style="padding: 40px 24px; text-align: center">
      <h2 style="margin: 0 0 10px">创作中心</h2>
      <p style="color: var(--omni-text-2); margin: 0 0 18px">登录后可新建或导入自己的剧本（仅自己可查看详情、编辑与导出，公开后其他人可游玩）。</p>
      <el-button type="primary" round @click="openAuthModal()">立即登录 / 注册</el-button>
    </div>

    <template v-else-if="authState.user">
      <div class="studio-toolbar">
        <el-button type="primary" @click="newDialog = true">＋ 新建剧本</el-button>
        <el-upload :show-file-list="false" :before-upload="importExcel" accept=".xlsx">
          <el-button type="warning" plain>⬆ 导入 O站 Excel</el-button>
        </el-upload>
        <div class="spacer hide-mobile"></div>
        <div style="color: var(--omni-text-2); font-size: 13px">我的剧本共 {{ scripts.length }} 个（仅展示你有编辑/导出权限的剧本）</div>
      </div>

      <div v-if="scripts.length === 0" class="omni-card" style="padding: 48px 24px; text-align: center; color: var(--omni-text-2)">
        你还没有创建或导入任何剧本。点击上方「新建剧本」或「导入 O站 Excel」开始创作。
      </div>

      <div v-for="s in scripts" :key="s.id" class="omni-card studio-row">
        <img :src="s.cover" class="studio-cover" alt="" />
        <div style="flex: 1; min-width: 0">
          <div style="font-size: 16px; font-weight: 700; display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
            <span>{{ s.name }}</span>
            <span v-if="s.isPublic === false" class="private-badge">私密</span>
            <span v-else class="public-badge">公开可玩</span>
          </div>
          <div style="font-size: 12.5px; color: var(--omni-text-2); margin: 4px 0">
            {{ s.category }} · {{ s.plays || 0 }}位 旅者 · 实体 {{ s.entityCount }} · {{ new Date(s.updatedAt).toLocaleDateString('zh-CN') }}
          </div>
          <div style="font-size: 13px; color: var(--omni-text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap">{{ s.description || '（暂无简介）' }}</div>
        </div>
        <div class="studio-actions">
          <el-button size="small" @click="$router.push('/script/' + s.id)">详情/游玩</el-button>
          <el-button size="small" type="primary" plain @click="$router.push('/studio/edit/' + s.id)">编辑</el-button>
          <el-popconfirm title="确定删除这个剧本及其所有存档？" @confirm="del(s.id)">
            <template #reference><el-button size="small" type="danger" plain>删除</el-button></template>
          </el-popconfirm>
        </div>
      </div>
    </template>

    <!-- 新建剧本弹窗 -->
    <el-dialog v-model="newDialog" title="新建剧本" width="520px" class="mobile-dialog">
      <div class="form-row"><label>* 剧本名称</label><div class="ctrl"><el-input v-model="form.name" placeholder="请输入剧本名称" /></div></div>
      <div class="form-row"><label>剧本描述</label><div class="ctrl"><el-input v-model="form.description" type="textarea" :rows="3" /></div></div>
      <div class="form-row"><label>* 分类</label><div class="ctrl"><el-select v-model="form.category" style="width: 100%"><el-option v-for="c in CATEGORIES" :key="c" :label="'分类 - ' + c" :value="c" /></el-select></div></div>
      <div class="form-row"><label>标签</label><div class="ctrl"><el-input v-model="form.tags" placeholder="多个标签用空格或逗号分隔" /></div></div>
      <div class="form-row"><label>本地封面（可选）</label>
        <div class="ctrl" style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap">
          <img v-if="coverPreview" :src="coverPreview" style="width: 48px; height: 64px; object-fit: cover; border-radius: 6px; border: 1px solid var(--omni-border)" alt="" />
          <el-upload :show-file-list="false" :before-upload="pickCover" accept=".png,.jpg,.jpeg,.webp,.gif">
            <el-button size="small" plain>📷 选择图片</el-button>
          </el-upload>
          <el-button v-if="form.coverFile" size="small" link type="danger" @click="clearPickedCover">清除</el-button>
          <span style="font-size: 12px; color: var(--omni-text-2)">不选则自动生成渐变封面</span>
        </div>
      </div>
      <div class="form-row"><label>可见性</label><div class="ctrl">
        <el-switch v-model="form.isPublic" active-text="公开（他人可玩，不可看源码/导出）" inactive-text="仅自己可见" />
      </div></div>
      <div class="form-row"><label>创建内容</label><div class="ctrl">
        <el-radio-group v-model="form.mode">
          <el-radio value="basic">基础框架（推荐）</el-radio>
          <el-radio value="example">完整示例</el-radio>
        </el-radio-group>
      </div></div>
      <template #footer>
        <el-button @click="newDialog = false">取消</el-button>
        <el-button type="primary" @click="create">确认</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api, CATEGORIES } from '../api';
import { authState, openAuthModal, refreshAuth } from '../state';

const router = useRouter();
const scripts = ref([]);
const newDialog = ref(false);
const form = reactive({ name: '', description: '', category: '脑洞', tags: '', mode: 'basic', isPublic: true, coverFile: null });
const coverPreview = ref('');

function pickCover(file) {
  if (file.size > 5 * 1024 * 1024) {
    ElMessage.warning('图片大小不能超过 5MB');
    return false;
  }
  clearPickedCover();
  form.coverFile = file;
  coverPreview.value = URL.createObjectURL(file);
  return false;
}

function clearPickedCover() {
  if (coverPreview.value) URL.revokeObjectURL(coverPreview.value);
  coverPreview.value = '';
  form.coverFile = null;
}

async function refresh() {
  if (!authState.user) {
    scripts.value = [];
    return;
  }
  scripts.value = await api.listMyScripts();
}

async function create() {
  if (!form.name.trim()) return ElMessage.warning('剧本名称必填');
  const s = await api.createScript({
    name: form.name.trim(),
    description: form.description,
    category: form.category,
    tags: form.tags,
    mode: form.mode,
    isPublic: form.isPublic,
  });
  if (form.coverFile) {
    try {
      await api.uploadCover(s.id, form.coverFile);
    } catch (e) {
      ElMessage.warning('剧本已创建，但封面上传失败：' + e.message);
    }
    clearPickedCover();
  }
  newDialog.value = false;
  ElMessage.success('已创建，正在打开编辑器');
  router.push('/studio/edit/' + s.id);
}

async function importExcel(file) {
  try {
    ElMessage.info('导入中：' + file.name);
    const s = await api.importXlsx(file);
    ElMessage.success(`「${s.name}」导入成功（实体 ${s.entityCount} · 词条 ${s.lexiconCount} · 剧情点 ${s.plotPointCount}）`);
    refresh();
  } catch (e) {
    ElMessage.error(e.message);
  }
  return false;
}

async function del(id) {
  await api.deleteScript(id);
  ElMessage.success('已删除');
  refresh();
}

watch(() => authState.user, refresh);

onMounted(async () => {
  await refreshAuth();
  await refresh();
});
</script>
