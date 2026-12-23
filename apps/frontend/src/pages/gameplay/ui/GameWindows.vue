<script setup lang="ts">
import type { CharacterSnapshot, ClientMessage, WorldSnapshot } from '@my-game-ratata/contracts'
import { computed, nextTick, ref, useId, watch } from 'vue'

import type { CharacterTab } from '@/entities/character-window'
import { focusWorldInput } from '@/game/ui/keyboardOwnership'
import { markerPlot, withDoorReceipt } from '@/game/ui/plotActions'
import { characterName, tGame } from '@/shared/lib/i18n'
import { darkPanelButtonColors, UiButton } from '@/shared/ui/common'

import CharacterWindow from './CharacterWindow.vue'
import ConstructionOverlay from './ConstructionOverlay.vue'
import DeathOverlay from './DeathOverlay.vue'
import GameMenu from './GameMenu.vue'
import SocialPanels from './SocialPanels.vue'
import SocialWindow from './SocialWindow.vue'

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
    mapPending?: boolean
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
const transferDescription = useId()
const transfer = ref<Extract<ClientMessage, { type: 'party_transfer_leadership' }>>()
const transferTarget = computed(() => {
    const request = transfer.value
    const party = props.snapshot?.party
    if (
        !request ||
        !props.connected ||
        !props.player?.alive ||
        party?.partyId !== request.partyId ||
        party.leaderId !== props.player.id ||
        social.value?.hasOpenWindow
    )
        return undefined
    return party.members.find(
        (member) => member.id === request.targetId && member.alive && member.online
    )
})
function requestTransfer(targetId: string): void {
    const partyId = props.snapshot?.party?.partyId
    if (!partyId || props.blocked || targetId === props.player?.id) return
    transfer.value = { type: 'party_transfer_leadership', partyId, targetId }
    if (!transferTarget.value) transfer.value = undefined
}
function closeTransfer(): void {
    transfer.value = undefined
    void nextTick(() => focusWorldInput())
}
function confirmTransfer(): void {
    if (transfer.value && transferTarget.value) emit('command', transfer.value)
    closeTransfer()
}
watch(transferTarget, (target) => {
    if (!target && transfer.value) closeTransfer()
})
defineExpose({
    requestTransfer,
    hasOpenWindow: computed(() =>
        Boolean(social.value?.hasOpenWindow || plots.value?.active || transferTarget.value)
    ),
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
        <SocialWindow
            v-if="transferTarget"
            :title="tGame('game.world.transferLeadership')"
            :described-by="transferDescription"
            modal
            @close="closeTransfer"
        >
            <p :id="transferDescription">
                {{
                    tGame('game.world.confirmLeadership', {
                        name: characterName(transferTarget.id, transferTarget.nickname),
                    })
                }}
            </p>
            <div class="transfer-actions">
                <UiButton :colors="darkPanelButtonColors" @click="closeTransfer">
                    {{ tGame('game.trade.cancel') }}
                </UiButton>
                <UiButton variant="success" @click="confirmTransfer">
                    {{ tGame('game.trade.confirm') }}
                </UiButton>
            </div>
        </SocialWindow>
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
            v-if="defeated || (!mapPending && player && !player.alive)"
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

<style scoped>
.transfer-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    flex-wrap: wrap;
}
</style>
