// 全局共享认证状态与设置状态
import { reactive } from 'vue';
import { api } from './api';

export const authState = reactive({
  loaded: false,
  user: null,
  hasUsers: true,
  dialogOpen: false,
  mode: 'login', // login | register
});

export const appSettings = reactive({
  loaded: false,
  hasApiConfigured: false,
  siteAiAvailable: false,
  sharedAiLabel: '',
  isAdmin: false,
  activeAiKey: '',
  aiProfiles: [],
  availableModels: [],
  ai: {
    mode: 'api',
    baseURL: '',
    apiKey: '',
    model: '',
    temperature: 0.9,
    maxTokens: 16384,
    stream: true,
    historyTurns: 3,
    entityMode: 'full',
    lowThinking: true,
    allowGuestUse: false,
  },
  display: {
    theme: 'dark',
    fontSize: 17,
    fontFamily: 'system',
    lineHeight: 'normal',
    showBackground: true,
  },
});

export function applyTheme(theme) {
  if (theme === 'light') document.documentElement.classList.remove('dark');
  else document.documentElement.classList.add('dark');
}

export function applyDisplayVars(display = appSettings.display) {
  document.documentElement.style.setProperty('--story-font-size', (display.fontSize || 17) + 'px');
  document.documentElement.style.setProperty(
    '--story-font-family',
    display.fontFamily === 'serif' ? "'Noto Serif SC', 'SimSun', serif" : 'inherit'
  );
  const lh = { compact: 1.6, normal: 1.85, loose: 2.2 }[display.lineHeight] || 1.85;
  document.documentElement.style.setProperty('--story-line-height', String(lh));
}

export async function refreshAuth(force = false) {
  if (authState.loaded && !force) return authState;
  const r = await api.me();
  authState.user = r.user || null;
  authState.hasUsers = r.hasUsers !== false;
  authState.loaded = true;
  return authState;
}

export function openAuthModal(mode) {
  authState.mode = mode || (authState.hasUsers ? 'login' : 'register');
  authState.dialogOpen = true;
}

export async function loadAppSettings(force = false) {
  if (appSettings.loaded && !force) return appSettings;
  const s = await api.getSettings();
  Object.assign(appSettings.ai, s.ai || {});
  Object.assign(appSettings.display, s.display || {});
  appSettings.hasApiConfigured = !!s.hasApiConfigured;
  appSettings.siteAiAvailable = !!s.siteAiAvailable;
  appSettings.sharedAiLabel = s.sharedAiLabel || '';
  appSettings.isAdmin = !!s.isAdmin;
  appSettings.activeAiKey = s.activeAiKey || '';
  appSettings.aiProfiles = Array.isArray(s.aiProfiles) ? s.aiProfiles : [];
  appSettings.availableModels = Array.isArray(s.availableModels) ? s.availableModels : [];
  appSettings.loaded = true;
  applyTheme(appSettings.display.theme);
  applyDisplayVars(appSettings.display);
  return appSettings;
}
