import { fileURLToPath } from 'node:url'

import {
    configureVueProject,
    defineConfigWithVueTs,
    vueTsConfigs,
} from '@vue/eslint-config-typescript'
import { globalIgnores } from 'eslint/config'
import skipFormatting from 'eslint-config-prettier/flat'
import simpleImportSort from 'eslint-plugin-simple-import-sort'
import pluginVue from 'eslint-plugin-vue'

const rootDir = fileURLToPath(new URL('.', import.meta.url))
configureVueProject({ rootDir })
export default defineConfigWithVueTs(
    globalIgnores(['dist/**', 'coverage/**', 'node_modules/**']),
    ...pluginVue.configs['flat/essential'],
    vueTsConfigs.recommended,
    {
        files: ['**/*.{ts,vue}'],
        languageOptions: { parserOptions: { tsconfigRootDir: rootDir } },
        plugins: { 'simple-import-sort': simpleImportSort },
        rules: {
            'simple-import-sort/imports': 'error',
            'simple-import-sort/exports': 'error',
            'vue/no-v-html': 'error',
            'no-eval': 'error',
            'no-implied-eval': 'error',
            'no-new-func': 'error',
        },
    },
    skipFormatting
)
