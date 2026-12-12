import './styles/global.css'

import { createApp } from 'vue'

import { adminI18n, initializeAdminLocale } from '@/shared/lib/i18n'

import App from './App.vue'

initializeAdminLocale()
createApp(App).use(adminI18n).mount('#app')
