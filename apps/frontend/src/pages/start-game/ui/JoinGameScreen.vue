<script setup lang="ts">
import type { CharacterArchetype, HeroClass } from '@my-game-ratata/contracts'

import { advancedSettingsUrl } from '../api/startGameApi'
import type { StartGameStatus } from '../model/useStartGameReadiness'
import JoinGamePanel from './JoinGamePanel.vue'
import StartGameReadiness from './StartGameReadiness.vue'
import StartGameSettings from './StartGameSettings.vue'

const nickname = defineModel<string>('nickname', { required: true })
const heroClass = defineModel<HeroClass>('heroClass', { required: true })
const archetype = defineModel<CharacterArchetype>('archetype', { default: 'human' })
defineProps<{
    joining: boolean
    readiness: StartGameStatus
    errorMessage: string
    debugCharacterSelection?: boolean
}>()
const emit = defineEmits<{ join: []; 'nickname-edited': []; 'regenerate-name': [] }>()
const settingsUrl = advancedSettingsUrl()
</script>

<template>
    <JoinGamePanel
        v-model:nickname="nickname"
        v-model:hero-class="heroClass"
        v-model:archetype="archetype"
        :debug-character-selection="debugCharacterSelection"
        :can-join="readiness === 'ready' && !joining"
        :error-message="errorMessage"
        @join="emit('join')"
        @nickname-edited="emit('nickname-edited')"
        @regenerate-name="emit('regenerate-name')"
    >
        <template v-if="settingsUrl" #settings>
            <StartGameSettings :href="settingsUrl" class="advanced-settings-link" />
        </template>
        <template #readiness><StartGameReadiness :status="readiness" /></template>
    </JoinGamePanel>
</template>

<style scoped>
.advanced-settings-link {
    display: block;
    width: fit-content;
    margin-block-start: 20px;
}
@media (max-width: 820px) {
    .advanced-settings-link {
        margin-inline: auto;
    }
}
</style>
