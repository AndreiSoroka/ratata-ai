<script setup lang="ts">
import type { CharacterSnapshot, ClientMessage, WorldSnapshot } from '@my-game-ratata/contracts'
import { computed, ref } from 'vue'

import type { CharacterTab } from '@/entities/character-window'
import { markerPlot, withDoorReceipt } from '@/game/ui/plotActions'

import CharacterWindow from './CharacterWindow.vue'
import ConstructionOverlay from './ConstructionOverlay.vue'
import DeathOverlay from './DeathOverlay.vue'
import GameMenu from './GameMenu.vue'
import SocialPanels from './SocialPanels.vue'

const props = defineProps<{
    game?: InstanceType<typeof ConstructionOverlay>['$props']['game']
    blocked?: boolean
    menuOpen: boolean
    characterOpen: boolean
    characterTab: CharacterTab
    player: CharacterSnapshot | undefined
    characters: CharacterSnapshot[]
    snapshot: WorldSnapshot | undefined
    connected: boolean
    defeated: boolean
    abandoning: boolean
}>()
const emit = defineEmits<{
    command: [message: ClientMessage]
    open: []
    abandonLife: []
    newLife: []
    openMenu: []
    resume: []
    leave: []
    openCharacter: []
    closeCharacter: []
    changeCharacterTab: [tab: CharacterTab]
    openInventory: []
    openAutomation: [view: 'markers' | 'scenarios']
}>()
const plots = ref<InstanceType<typeof ConstructionOverlay>>()
const social = ref<InstanceType<typeof SocialPanels>>()
defineExpose({
    hasOpenWindow: computed(() => Boolean(social.value?.hasOpenWindow || plots.value?.active)),
    command: (message: ClientMessage) => {
        const plot = props.snapshot && markerPlot(props.snapshot, message)
        if (plot) return plots.value?.useMarker(plot)
        social.value?.command(withDoorReceipt(message))
    },
})
</script>

<template>
    <ConstructionOverlay
        v-if="snapshot?.construction && player?.alive && game && connected"
        ref="plots"
        :game="game"
        :snapshot="snapshot"
        :player="player"
        :characters="characters"
        :blocked="blocked"
        @open="emit('open')"
        @command="emit('command', $event)"
    />
    <div :inert="menuOpen || characterOpen || undefined" style="display: contents">
        <SocialPanels
            v-if="snapshot && player"
            ref="social"
            :snapshot="snapshot"
            :player="player"
            :characters="characters"
            :connected="connected"
            @open="emit('open')"
            @command="emit('command', $event)"
        />
        <DeathOverlay
            v-if="defeated || (player && !player.alive)"
            :character="player"
            :defeated="defeated"
            :pending="abandoning"
            :connected="connected"
            @abandon-life="emit('abandonLife')"
            @new-life="emit('newLife')"
            @open-menu="emit('openMenu')"
        />
    </div>
    <CharacterWindow
        v-if="characterOpen && player"
        :tab="characterTab"
        @update:tab="emit('changeCharacterTab', $event)"
        :player="player"
        :snapshot="snapshot"
        :characters="characters"
        @blueprints="plots?.open($event)"
        @close="emit('closeCharacter')"
        @command="emit('command', $event)"
    />
    <GameMenu
        v-if="menuOpen"
        :automation-available="Boolean(player)"
        :inventory-available="Boolean(player?.alive) && !defeated"
        @resume="emit('resume')"
        @leave="emit('leave')"
        @character="emit('openCharacter')"
        @inventory="emit('openInventory')"
        @markers="emit('openAutomation', 'markers')"
        @scenarios="emit('openAutomation', 'scenarios')"
    />
</template>
