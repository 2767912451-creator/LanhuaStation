<template>
  <div>
    <header class="omni-topbar">
      <div class="omni-logo" @click="$router.push('/')">
        <div class="omni-logo-mark"></div>
        <div class="omni-logo-text">兰花<b>小站</b></div>
      </div>
      <div class="omni-nav-item" :class="{ active: $route.path === '/' }" @click="$router.push('/')">剧本大全</div>
      <div class="omni-nav-item" :class="{ active: $route.path.startsWith('/studio') }" @click="$router.push('/studio')">创作剧本</div>
      <div class="omni-nav-item" :class="{ active: $route.path === '/settings' }" @click="$router.push('/settings')">设置</div>
      <div class="omni-nav-item" :class="{ active: $route.path === '/guide' }" @click="$router.push('/guide')">新手教程</div>
      <div
        v-if="authState.user?.role === 'admin'"
        class="omni-nav-item admin-nav"
        :class="{ active: $route.path === '/admin' }"
        @click="$router.push('/admin')"
      >👑 后台管理</div>
      <div class="spacer"></div>
      <div
        class="omni-mode-badge hide-mobile"
        :class="{ warn: aiBadgeWarn }"
        style="cursor: pointer"
        title="点击前往设置 AI 接口"
        @click="$router.push('/settings')"
      ><b>{{ aiModeLabel }}</b></div>
      <template v-if="authState.user">
        <el-dropdown @command="onUserCmd">
          <span class="user-pill">
            👤 {{ authState.user.displayName }}
            <span v-if="authState.user.role === 'admin'" class="role-chip">管理员</span>
            ▾
          </span>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item v-if="authState.user.role === 'admin'" command="admin">👑 管理员后台</el-dropdown-item>
              <el-dropdown-item command="studio">我的剧本</el-dropdown-item>
              <el-dropdown-item command="settings">AI 与显示设置</el-dropdown-item>
              <el-dropdown-item command="guide">新手教程</el-dropdown-item>
              <el-dropdown-item divided command="logout">退出登录</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </template>
      <el-button v-else size="small" type="primary" round @click="openAuthModal()">登录 / 注册</el-button>
    </header>

    <router-view :key="$route.fullPath" />

    <!-- 全局登录 / 注册弹窗 -->
    <el-dialog v-model="authState.dialogOpen" :title="authState.mode === 'register' ? '注册账号' : '登录 兰花小站'" width="420px" class="mobile-dialog">
      <el-tabs v-model="authState.mode">
        <el-tab-pane label="登录" name="login" />
        <el-tab-pane label="注册" name="register" />
      </el-tabs>

      <div v-if="!authState.hasUsers && authState.mode === 'register'" class="auth-tip">
        首次注册的账号将自动成为<b>站点管理员</b>，可查看后台统计并管理本地已导入剧本。
      </div>
      <div v-else-if="authState.mode === 'register'" class="auth-tip">
        💡 注册后请在右上角「设置」填入你自己的 AI 接口（API Key / 模型），即可开始推演所有剧本（查看「新手教程」有详细指引）。
      </div>

      <el-form @submit.prevent="submitAuth" label-position="top">
        <el-form-item label="用户名">
          <el-input v-model="form.username" placeholder="2~32位中英文、数字或下划线" autocomplete="username" />
        </el-form-item>
        <el-form-item v-if="authState.mode === 'register'" label="昵称（可选，显示为作者名）">
          <el-input v-model="form.displayName" placeholder="不填则同用户名" />
        </el-form-item>
        <el-form-item label="密码">
          <el-input v-model="form.password" type="password" show-password placeholder="至少4位" autocomplete="current-password" />
        </el-form-item>
      </el-form>

      <template #footer>
        <el-button @click="authState.dialogOpen = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="submitAuth">
          {{ authState.mode === 'register' ? '注册并登录' : '登录' }}
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api } from './api';
import { appSettings, authState, loadAppSettings, openAuthModal, refreshAuth } from './state';

const router = useRouter();
const submitting = ref(false);
const form = reactive({ username: '', displayName: '', password: '' });

const aiBadgeWarn = computed(() => !appSettings.hasApiConfigured && !appSettings.siteAiAvailable);
const aiModeLabel = computed(() => {
  if (appSettings.hasApiConfigured) return 'AI 已配置';
  if (appSettings.siteAiAvailable) return '共享默认 AI';
  return '⚠ 未配置 API';
});

async function submitAuth() {
  if (!form.username.trim() || !form.password) {
    return ElMessage.warning('请填写用户名和密码');
  }
  const isReg = authState.mode === 'register';
  submitting.value = true;
  try {
    const res = isReg
      ? await api.register({ username: form.username.trim(), displayName: form.displayName.trim(), password: form.password })
      : await api.login({ username: form.username.trim(), password: form.password });
    authState.user = res.user;
    authState.hasUsers = true;
    authState.dialogOpen = false;
    form.password = '';
    await loadAppSettings(true);
    ElMessage.success(`欢迎，${res.user.displayName}`);

    if (isReg && !appSettings.hasApiConfigured && !appSettings.siteAiAvailable) {
      try {
        await ElMessageBox.confirm(
          '注册成功！开始游玩前需要填写你自己的 AI 接口（接口地址 baseURL、API Key 和模型名）。是否现在去配置？',
          '新手引导：配置你的 AI',
          {
            confirmButtonText: '立即去配置 API',
            cancelButtonText: '先看新手教程',
            distinguishCancelAndClose: true,
            type: 'info',
          }
        );
        router.push('/settings');
      } catch (action) {
        if (action === 'cancel') router.push('/guide');
        else router.go(0);
      }
    } else {
      router.go(0);
    }
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    submitting.value = false;
  }
}

async function onUserCmd(cmd) {
  if (cmd === 'admin') router.push('/admin');
  else if (cmd === 'studio') router.push('/studio');
  else if (cmd === 'settings') router.push('/settings');
  else if (cmd === 'guide') router.push('/guide');
  else if (cmd === 'logout') {
    await api.logout();
    authState.user = null;
    await loadAppSettings(true);
    ElMessage.success('已退出登录');
    router.push('/');
    router.go(0);
  }
}

onMounted(async () => {
  try {
    await Promise.all([refreshAuth(), loadAppSettings()]);
  } catch (e) {}
});
</script>
