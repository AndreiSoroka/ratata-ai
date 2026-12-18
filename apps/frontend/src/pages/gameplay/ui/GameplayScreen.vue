<script setup lang="ts">
import type { CharacterArchetype, ClientMessage, HeroClass } from '@my-game-ratata/contracts'
import { provide, ref } from 'vue'

import { provideItemFreshnessClock } from '@/entities/items'
import { PartyPanel } from '@/entities/parties'
import { tGame } from '@/shared/lib/i18n'

import { useCartographyShortcut } from '../model/cartographyView'
import { marketWindowContext } from '../model/marketWindowContext'
import { useGameplaySession } from '../model/useGameplaySession'
import AutomationPanels from './AutomationPanels.vue'
import CartographyOverlay from './CartographyOverlay.vue'
import ChestContainer from './ChestContainer.vue'
import FurnacePanel from './FurnacePanel.vue'
import GameChat from './GameChat.vue'
import GameNotice from './GameNotice.vue'
import GameplayAdventurePanel from './GameplayAdventurePanel.vue'
import GameplayOverlay from './GameplayOverlay.vue'
import GameWindows from './GameWindows.vue'
import InventoryHud from './InventoryHud.vue'
import MapLoadError from './MapLoadError.vue'
import NearbyInteraction from './NearbyInteraction.vue'
import OvenPanel from './OvenPanel.vue'
import TestControlPanel from './TestControlPanel.vue'
import TreePlanting from './TreePlanting.vue'

const props = defineProps<{
    canEnterWorld: () => Promise<boolean>
    debugCharacterSelection?: boolean
}>()
const nearbyTargetKey = ref<string>()
provide(marketWindowContext, { shopOpen: ref(false), whisperPartnerId: ref<string>() })
const isStarted = defineModel<boolean>('started', { default: false })
defineSlots<{
    start(props: {
        nickname: string
        heroClass: HeroClass
        archetype: CharacterArchetype
        joining: boolean
        errorMessage: string
        join: () => Promise<void>
        setNickname: (value: string) => void
        setHeroClass: (value: HeroClass) => void
        setArchetype: (value: CharacterArchetype) => void
        editNickname: () => void
        regenerateName: () => void
    }): unknown
}>()

const {
    gameplay,
    interaction,
    gameWindows,
    errorMessage,
    graphicsRecovery,
    nickname,
    heroName,
    heroClass,
    archetype,
    setArchetype,
    defeated,
    gameHost,
    game,
    selectTarget,
    isJoining,
    snapshot,
    status,
    notice,
    chatHistory,
    chatInput,
    localCharacter,
    visibleCharacters,
    abandoning,
    abandonLife,
    inventoryOpen,
    planting,
    dismissInventory,
    startPlanting,
    chest,
    closeChest,
    chestPending,
    testState,
    testInterface,
    windows,
    gameMenu,
    automationPanels,
    worldInputBlocked,
    prepareAutomationWindow,
    canSelectTarget,
    isPositionVisible,
    leaveSession,
    joinGame,
} = useGameplaySession(
    isStarted,
    () => props.canEnterWorld(),
    () => props.debugCharacterSelection === true
)
provideItemFreshnessClock(() => snapshot.value?.realTime)

useCartographyShortcut(windows.openMap, () =>
    Boolean(localCharacter.value?.alive && !windows.characterOpen.value && !worldInputBlocked.value)
)

function interact(command: ClientMessage): void {
    if (command.type === 'world_interact') {
        const object = snapshot.value?.adventure?.worldObjects?.find(
            ({ id }) => id === command.objectId
        )
        if (object?.kind === 'furnace' || object?.kind === 'oven') {
            windows.openStation(object.id, object.kind)
            return
        }
    }
    gameWindows.value?.command(command)
}
</script>

<template>
    <main class="app-shell">
        <slot
            v-if="!isStarted"
            name="start"
            :nickname="nickname"
            :hero-class="heroClass"
            :archetype="archetype"
            :joining="isJoining"
            :error-message="errorMessage"
            :join="joinGame"
            :set-nickname="(value) => (nickname = value)"
            :set-hero-class="(value) => (heroClass = value)"
            :set-archetype="setArchetype"
            :edit-nickname="heroName.edited"
            :regenerate-name="heroName.regenerate"
        />

        <section v-else class="game-screen" :aria-label="tGame('game.join.gameScreen')">
            <div
                :inert="gameMenu.open.value || windows.characterOpen.value || undefined"
                style="display: contents"
            >
                <InventoryHud
                    :snapshot="snapshot"
                    :player="localCharacter"
                    :target-status="gameplay?.targetStatus"
                    :inventory-open="inventoryOpen"
                    @open-menu="gameMenu.show"
                    @close-inventory="dismissInventory"
                    @cancel-equipment="game?.sendCommand({ type: 'cancel_equipment' })"
                    @plant="startPlanting"
                    @assign-hotbar="gameplay?.assignItem($event.slot, $event.itemId)"
                    @equipment-action="game?.sendCommand({ type: 'equipment_action', ...$event })"
                    @inventory-action="game?.sendCommand({ type: 'inventory_action', ...$event })"
                >
                    <template #surface>
                        <div ref="gameHost" class="game-host" data-testid="game-host"></div>
                    </template>
                </InventoryHud>
                <CartographyOverlay
                    v-if="snapshot && localCharacter?.alive"
                    :blocked="worldInputBlocked"
                    :snapshot="snapshot"
                    :game="game"
                    @open="windows.openMap"
                    @command="game?.sendCommand($event)"
                />
                <TreePlanting
                    v-if="planting && game && localCharacter && status === 'Connected'"
                    :game="game"
                    :player="localCharacter"
                    :location="snapshot?.location"
                    @close="planting = false"
                    @command="game.sendCommand($event)"
                />
                <PartyPanel
                    v-if="snapshot?.party && localCharacter"
                    class="gameplay-party-panel"
                    :party="snapshot.party"
                    :player-id="localCharacter.id"
                    :current-location-id="snapshot.location?.id"
                    :selected-id="gameplay?.selectedId"
                    @select="gameplay?.select($event)"
                    @transfer="gameWindows?.requestTransfer($event)"
                    @leave="game?.sendCommand({ type: 'party_leave' })"
                />
                <GameplayOverlay
                    v-if="snapshot && localCharacter"
                    ref="gameplay"
                    :game="game"
                    :snapshot="snapshot"
                    :player="localCharacter"
                    :characters="visibleCharacters"
                    :blocked="worldInputBlocked"
                    :inventory-open="inventoryOpen"
                    :nearby-target-key="nearbyTargetKey"
                    :interaction-prompt="interaction?.prompt"
                    @interact="windows.openNearbyMenu"
                    @request-interact="windows.openNearbyMenu(undefined, true)"
                    @open-menu="gameMenu.show"
                    @plant="startPlanting"
                />
                <NearbyInteraction
                    ref="interaction"
                    :selected-key="gameplay?.selectedKey"
                    :snapshot="snapshot"
                    :player="localCharacter"
                    :characters="visibleCharacters"
                    :can-select-target="canSelectTarget"
                    :select-target="selectTarget"
                    :is-position-visible="isPositionVisible"
                    :blocked="worldInputBlocked"
                    @command="interact"
                    @target-change="nearbyTargetKey = $event?.key"
                />
                <GameplayAdventurePanel
                    v-if="snapshot && localCharacter"
                    :snapshot="snapshot"
                    :characters="visibleCharacters"
                    :inventory-open="inventoryOpen || chestPending"
                    :player="localCharacter"
                    :target-switch="windows.dialogueSwitch"
                    @command="game?.sendCommand($event)"
                />
                <AutomationPanels
                    v-if="snapshot && localCharacter"
                    ref="automationPanels"
                    :snapshot="snapshot"
                    :player="localCharacter"
                    :characters="visibleCharacters"
                    :game="game"
                    :connected="status === 'Connected'"
                    :blocked="worldInputBlocked"
                    @open="prepareAutomationWindow"
                    @command="game?.sendCommand($event)"
                />
                <ChestContainer
                    v-if="chest && localCharacter && !inventoryOpen"
                    :key="chest.chestId"
                    :chest="chest"
                    :player="localCharacter"
                    @close="closeChest"
                    @command="game?.sendCommand($event)"
                />
                <FurnacePanel
                    v-if="windows.station.value?.furnace && localCharacter && snapshot"
                    :object="windows.station.value"
                    :inventory="localCharacter.inventory"
                    @close="windows.closeStation"
                    @command="game?.sendCommand($event)"
                />
                <OvenPanel
                    v-if="windows.station.value?.oven && localCharacter && snapshot"
                    :oven-id="windows.station.value.id"
                    :oven="windows.station.value.oven"
                    :inventory="localCharacter.inventory"
                    :server-time="snapshot.serverTime"
                    :real-time="snapshot.realTime"
                    @close="windows.closeStation"
                    @command="game?.sendCommand($event)"
                />
                <GameChat
                    :state="chatInput"
                    :entries="chatHistory.entries.value"
                    @draft="game?.updateChatDraft($event)"
                    @suspend="game?.suspendChat()"
                />
                <MapLoadError
                    v-if="!defeated"
                    :message="errorMessage"
                    :status="status"
                    :graphics="graphicsRecovery"
                    @retry="game?.retryMap()"
                    @retry-graphics="game?.retryGraphics()"
                />
            </div>
            <GameWindows
                ref="gameWindows"
                :game="game"
                :blocked="worldInputBlocked || planting"
                :menu-open="gameMenu.open.value"
                :character-open="windows.characterOpen.value"
                :character-tab="windows.characterTab.value"
                :player="localCharacter"
                :characters="visibleCharacters"
                :snapshot="snapshot"
                :connected="status === 'Connected'"
                :defeated="defeated"
                :abandoning="abandoning"
                @open="prepareAutomationWindow"
                @open-menu="gameMenu.show"
                @resume="gameMenu.resume"
                @leave="gameMenu.leave"
                @open-character="windows.openCharacter"
                @close-character="windows.closeCharacter"
                @change-character-tab="windows.setCharacterTab"
                @open-inventory="windows.openInventory"
                @open-automation="windows.openAutomation"
                @abandon-life="abandonLife"
                @new-life="leaveSession('hero-class')"
                @command="game?.sendCommand($event)"
            />
            <GameNotice v-if="notice" :text="notice" />
        </section>
        <TestControlPanel v-if="testInterface" :api="testInterface.api" :state="testState" />
    </main>
</template>
