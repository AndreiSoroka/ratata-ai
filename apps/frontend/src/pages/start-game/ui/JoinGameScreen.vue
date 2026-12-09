<script setup lang="ts">
import type { CharacterArchetype, HeroClass } from '@my-game-ratata/contracts'

import { npcAiSettingsUrl } from '../api/startGameApi'
import type { StartGameStatus } from '../model/useStartGameReadiness'
import { useWorldAdministration } from '../model/useWorldAdministration'
import JoinGamePanel from './JoinGamePanel.vue'
import StartGameReadiness from './StartGameReadiness.vue'
import StartGameSettings from './StartGameSettings.vue'

const nickname = defineModel<string>('nickname', { required: true })
const heroClass = defineModel<HeroClass>('heroClass', { required: true })
const archetype = defineModel<CharacterArchetype>('archetype', { default: 'human' })
const props = defineProps<{
    joining: boolean
    readiness: StartGameStatus
    errorMessage: string
    debugCharacterSelection?: boolean
}>()
const emit = defineEmits<{ join: []; 'nickname-edited': []; 'regenerate-name': [] }>()
const { access, busy, error, mode, open, enterCode, openPanel, saveMode } = useWorldAdministration(
    () => props.readiness !== 'connection_error'
)
const aiSettingsUrl = npcAiSettingsUrl()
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
        <template #settings>
            <StartGameSettings
                :access="access"
                :ai-settings-url="aiSettingsUrl"
                :busy="busy"
                :error="error"
                :mode="mode"
                :open="open"
                @close="open = false"
                @code="enterCode"
                @open="openPanel"
                @save="saveMode"
            />
        </template>
        <template #readiness><StartGameReadiness :status="readiness" /></template>
    </JoinGamePanel>
</template>
