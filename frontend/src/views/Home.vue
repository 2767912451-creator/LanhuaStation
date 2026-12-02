<template>
  <div class="page-container">
    <div class="hall-toolbar">
      <el-input v-model="keyword" placeholder="搜索剧本名称或简介" class="hall-search" clearable :prefix-icon="Search" />
      <el-select v-model="category" style="width: 120px" clearable placeholder="全部分类">
        <el-option v-for="c in CATEGORIES" :key="c" :label="c" :value="c" />
      </el-select>
      <div class="spacer hide-mobile"></div>
      <div class="hall-sort-group">
        <el-button round size="small" @click="sort = '推荐'" :type="sort === '推荐' ? 'primary' : ''">推荐</el-button>
        <el-button round size="small" @click="sort = '热门'" :type="sort === '热门' ? 'primary' : ''">热门</el-button>
        <el-button round size="small" @click="sort = '新作'" :type="sort === '新作' ? 'primary' : ''">新作</el-button>
        <el-button round size="small" type="warning" plain @click="randomPortal">随机传送门 ⚡</el-button>
      </div>
    </div>

    <div v-if="loading" style="padding: 80px; text-align: center; color: var(--omni-text-2)">加载中……</div>
    <div v-else-if="filtered.length === 0" style="padding: 80px; text-align: center; color: var(--omni-text-2)">
      没有找到剧本。去「创作剧本」新建，或导入 O站导出的 Excel。
    </div>
    <div v-else class="script-grid">
      <div v-for="s in filtered" :key="s.id" class="script-card" @click="$router.push('/script/' + s.id)">
        <img class="cover" :src="s.cover" alt="剧本封面" loading="lazy" />
        <div class="body">
          <div style="display: flex; align-items: center; gap: 6px">
            <h3 style="flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">{{ s.name }}</h3>
            <span v-if="s.isOwner" class="owner-badge">我的</span>
            <span v-if="s.isPublic === false" class="private-badge">私密</span>
          </div>
          <div class="meta">{{ s.plays || 0 }}位 旅者 · 作者：{{ s.author || '佚名' }} · {{ s.category }}</div>
          <div class="desc">{{ s.description || '（暂无简介）' }}</div>
          <div style="margin-top: auto; padding-top: 6px">
            <span v-for="t in (s.tags || []).slice(0, 5)" :key="t" class="omni-tag">{{ t }}</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { Search } from '@element-plus/icons-vue';
import { api, CATEGORIES } from '../api';

const router = useRouter();
const scripts = ref([]);
const keyword = ref('');
const category = ref('');
const sort = ref('推荐');
const loading = ref(true);

const filtered = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  let list = scripts.value.filter((s) => {
    if (category.value && s.category !== category.value) return false;
    if (kw && !(s.name + ' ' + (s.description || '') + ' ' + (s.author || '')).toLowerCase().includes(kw)) return false;
    return true;
  });
  if (sort.value === '热门') list = [...list].sort((a, b) => (b.plays || 0) - (a.plays || 0));
  else if (sort.value === '新作') list = [...list].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return list;
});

function randomPortal() {
  if (!scripts.value.length) return;
  const s = scripts.value[Math.floor(Math.random() * scripts.value.length)];
  router.push('/script/' + s.id);
}

onMounted(async () => {
  try {
    scripts.value = await api.listScripts();
  } finally {
    loading.value = false;
  }
});
</script>
