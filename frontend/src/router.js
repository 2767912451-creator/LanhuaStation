import { createRouter, createWebHistory } from 'vue-router';

export default createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: () => import('./views/Home.vue') },
    { path: '/script/:id', component: () => import('./views/ScriptDetail.vue'), props: true },
    { path: '/play/:id', component: () => import('./views/Play.vue'), props: true },
    { path: '/studio', component: () => import('./views/Studio.vue') },
    { path: '/studio/edit/:id', component: () => import('./views/Editor.vue'), props: true },
    { path: '/settings', component: () => import('./views/Settings.vue') },
    { path: '/guide', component: () => import('./views/Guide.vue') },
    { path: '/admin', component: () => import('./views/Admin.vue') },
  ],
});
