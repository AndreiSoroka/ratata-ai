<script setup lang="ts">
import './rpgControls.css'

import type { CharacterSnapshot, ClientMessage, WorldSnapshot } from '@my-game-ratata/contracts'
import { computed, onBeforeUnmount, onMounted, useTemplateRef } from 'vue'

import { type CharacterTab, CharacterWindowView } from '@/entities/character-window'
import { isTextEntry } from '@/game/ui/keyboardOwnership'
import { tGame } from '@/shared/lib/i18n'
import { reservedShortcut } from '@/shared/lib/input'
import { UiFrame, UiKeyHint } from '@/shared/ui/common'

import { useEscapeOwner } from '../model/uiEscapeOwners'
import { activateFocusedButton, navigatePanelFocus } from '../model/uiKeyboard'
import CharacterCartography from './CharacterCartography.vue'
import CharacterCrafting from './CharacterCrafting.vue'
import CharacterDevelopment from './CharacterDevelopment.vue'
import CharacterQuests from './CharacterQuests.vue'
import CharacterStats from './CharacterStats.vue'
import ConstructionEntry from './ConstructionEntry.vue'

defineProps<{
    player: CharacterSnapshot
    characters: CharacterSnapshot[]
    snapshot?: WorldSnapshot
}>()
const tab = defineModel<CharacterTab>('tab', { default: 'stats' })
const emit = defineEmits<{
    blueprints: [plotId?: string]
    close: []
    command: [message: ClientMessage]
}>()
const view = useTemplateRef<InstanceType<typeof CharacterWindowView>>('view')
const panel = computed(() => view.value?.panel)
useEscapeOwner({ active: () => true, escape: () => emit('close'), element: panel, priority: 120 })
function toggleKey(event: KeyboardEvent): void {
    if (
        !['KeyP', 'KeyM'].includes(event.code) ||
        reservedShortcut(event) ||
        isTextEntry(event.target)
    )
        return
    const target = event.target
    if (
        target instanceof Element &&
        target.closest('[role="dialog"]') &&
        !panel.value?.contains(target)
    )
        return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (event.repeat) return
    if (event.code === 'KeyM' && tab.value !== 'map') {
        tab.value = 'map'
        void view.value?.focusSelectedTab()
    } else emit('close')
}
function panelKey(event: KeyboardEvent): void {
    if (!activateFocusedButton(event, panel.value)) navigatePanelFocus(event, panel.value)
}
onMounted(() => window.addEventListener('keydown', toggleKey, true))
onBeforeUnmount(() => window.removeEventListener('keydown', toggleKey, true))
</script>

<template>
    <CharacterWindowView
        ref="view"
        v-model:tab="tab"
        class="rpg-panel game-frame-host"
        :nickname="player.nickname"
        @close="emit('close')"
        @keydown.stop="panelKey"
        @keyup.stop
    >
        <template #frame>
            <UiFrame variant="window" />
        </template>
        <template #default="{ tab: activeTab }">
            <CharacterStats v-if="activeTab === 'stats'" :player="player" />
            <CharacterDevelopment
                v-else-if="activeTab === 'development'"
                :player="player"
                :characters="characters"
                @command="emit('command', $event)"
            />
            <CharacterQuests
                v-else-if="activeTab === 'quests'"
                :snapshot="snapshot"
                :player="player"
                :characters="characters"
                @command="emit('command', $event)"
            />
            <CharacterCartography
                v-else-if="activeTab === 'map'"
                :snapshot="snapshot"
                @command="emit('command', $event)"
            />
            <template v-else-if="snapshot?.adventure">
                <ConstructionEntry
                    :snapshot="snapshot"
                    :player="player"
                    @open="emit('blueprints', $event)"
                />
                <CharacterCrafting
                    :adventure="snapshot.adventure"
                    :alive="player.alive"
                    :inventory="player.inventory"
                    @command="emit('command', $event)"
                />
            </template>
            <p v-else>{{ tGame('game.character.craftingDataIsUnavailable') }}</p>
        </template>
        <template #footer>
            <UiKeyHint :text="tGame('game.character.wasdNavigate')" :keys="['WASD']" />
            <UiKeyHint :text="tGame('game.character.pOrEscReturn')" :keys="['P', 'Esc']" />
        </template>
    </CharacterWindowView>
</template>
