<script setup lang="ts">
import './rpgControls.css'

import {
    type CharacterSnapshot,
    type ClientMessage,
    type GameEventPayload,
    graveBounds,
    type SpeechTranslationServerMessage,
    type WorldSnapshot,
} from '@my-game-ratata/contracts'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import { movementKeys } from '../../../game/runtime/input'
import type { RatataGame } from '../../../game/runtime/ratataGame'
import { combatKeyBlocked } from '../../../game/ui/combatTargeting'
import type { HotbarItemId } from '../model/hotbarBindings'
import { useEscapeOwner } from '../model/uiEscapeOwners'
import { useWorldTargetSelection } from '../model/useWorldTargetSelection'
import { rejectedAttackTargetKey } from '../model/worldAttackSelection'
import ActionChannelStatus from './ActionChannelStatus.vue'
import ActionHotbar from './ActionHotbar.vue'
import KeyboardTargetGuide from './KeyboardTargetGuide.vue'
import SpeechBubbles from './SpeechBubbles.vue'
import TouchControls from './TouchControls.vue'

const props = defineProps<{
    game?: RatataGame
    snapshot: WorldSnapshot
    player: CharacterSnapshot
    characters: CharacterSnapshot[]
    blocked: boolean
    touchControls?: boolean
    inventoryOpen?: boolean
    interactionPrompt?: string
    nearbyTargetKey?: string
}>()
const emit = defineEmits<{ interact: [id: string]; requestInteract: []; openMenu: []; plant: [] }>()
const hotbar = ref<InstanceType<typeof ActionHotbar>>()
const touch = ref<InstanceType<typeof TouchControls>>()
const speech = ref<InstanceType<typeof SpeechBubbles>>()
const prayerCast = computed(
    () => props.player.abilities?.ashCasting ?? props.player.abilities?.casting
)
const {
    selectedKey,
    focusedTarget,
    selectedId,
    prayerFocusId,
    prayerFocusGrave,
    selectedGraveId,
    targetStatus,
    target,
    grave,
    selectKey,
    select,
    selectGrave,
    selectSelf,
    clearSelection,
    acquireAttackTarget,
    restoreAttackSelection,
    cycle,
    validateSelection,
} = useWorldTargetSelection(props, {
    cancel: () => cancel(),
    resetGesture: () => hotbar.value?.resetSelectionGesture(),
    hasTriageRepeat: () => hotbar.value?.hasTriageRepeat() ?? false,
    hasPendingAttack: (targetKey) => hotbar.value?.hasPendingAttack(targetKey) ?? false,
    loseAttackRetarget: (key) => hotbar.value?.loseAttackRetarget(key),
    keepAttackSelection: (key) => hotbar.value?.keepAttackSelection(key),
    retargetAttack: (id, manual) => hotbar.value?.retargetAttack(id, manual) ?? false,
    interact: (id) => emit('interact', id),
})
const pendingControl = computed(() => {
    if (props.snapshot.professionAction?.kind === 'cartography') return true
    if (hotbar.value?.hasTriageRepeat()) return true
    const key = focusedTarget.value?.key
    return key !== undefined && hotbar.value?.hasPendingAttack(key) === true
})
function send(command: ClientMessage): void {
    if (command.type === 'dash') hotbar.value?.resetGesture()
    props.game?.sendCommand(touch.value?.prepareCommand(command) ?? command)
}
function cancel(clear = false): void {
    hotbar.value?.resetGesture()
    send({ type: 'cancel_control' })
    if (clear) clearSelection()
}
function release(): void {
    touch.value?.reset()
    hotbar.value?.resetGesture()
    send({ type: 'release_input' })
}
function key(event: KeyboardEvent): void {
    if (movementKeys.has(event.code) || event.code === 'Space') hotbar.value?.resetGesture()
    if (combatKeyBlocked(event, props.blocked)) return
    const digit = /^Digit([1-4])$/.exec(event.code)
    if (!['KeyQ', 'KeyE', 'Tab'].includes(event.code) && !digit) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (event.repeat || !props.player.alive || props.player.cooldowns.stunMsLeft > 0) return
    if (digit) {
        activateSlot(Number(digit[1]) - 1, event.shiftKey)
        return
    }
    const actions: Record<string, () => void> = {
        KeyQ: selectSelf,
        KeyE: () => cycle('hostile', event.shiftKey),
        Tab: () => cycle('non-hostile', event.shiftKey),
    }
    actions[event.code]?.()
}
useEscapeOwner({
    priority: 0,
    active: () =>
        !props.blocked &&
        Boolean(
            props.player.equipmentChange ||
            prayerCast.value ||
            props.player.abilities?.magicChannel ||
            props.snapshot.automation?.run?.status === 'running' ||
            selectedKey.value ||
            pendingControl.value ||
            (props.player.control && props.player.control.mode !== 'none')
        ),
    escape: () => {
        if (props.player.equipmentChange) return send({ type: 'cancel_equipment' })
        if (props.player.abilities?.magicChannel) send({ type: 'cancel_magic' })
        if (prayerCast.value) send({ type: 'cancel_prayer' })
        cancel(true)
    },
})
function activateSlot(slot: number, edit: boolean): void {
    if (edit) void hotbar.value?.edit(slot)
    else hotbar.value?.activate(slot)
}
function visibility(): void {
    if (document.hidden) release()
}
function receive(event: GameEventPayload): void {
    if (touch.value?.observeStun(event)) hotbar.value?.resetGesture()
    hotbar.value?.rejectAbilityAction(event)
    const key = rejectedAttackTargetKey(event, props.player.id)
    const recovery = key && hotbar.value?.rejectAttackRetarget(key)
    if (recovery) restoreAttackSelection(recovery.targetKey, recovery.manual)
    speech.value?.receive(event)
}
function assignItem(slot: number, itemId: HotbarItemId): void {
    hotbar.value?.assignItem(slot, itemId)
}
let closingDialogue: string | undefined
function dialogueReachable(speaker: CharacterSnapshot | undefined, allowSpeech: boolean): boolean {
    if (!speaker?.alive || !props.player.alive) return false
    return (
        props.game?.isInteractionVisible(speaker.position, undefined, 48) === true ||
        (allowSpeech && speaker.interactions?.speechReachable === true)
    )
}
watch([() => props.snapshot.adventure?.dialogue, () => props.characters], () => {
    const dialogue = props.snapshot.adventure?.dialogue
    if (!dialogue || dialogue.kind === 'sign' || dialogue.kind === 'quest_board') {
        closingDialogue = undefined
        return
    }
    const speaker = props.characters.find((actor) => actor.id === dialogue.npcId)
    if (
        !dialogueReachable(speaker, dialogue.initialView === undefined) &&
        closingDialogue !== dialogue.npcId
    ) {
        closingDialogue = dialogue.npcId
        send({ type: 'dialogue_choice', choiceId: 'close' })
    }
})
watch(
    () => props.player.id,
    () => {
        clearSelection()
        speech.value?.clear()
    }
)
watch(
    () => props.snapshot.location?.id,
    () => {
        clearSelection()
        if (props.player.control?.mode !== 'follow') release()
        speech.value?.clear()
    }
)
watch(
    () => props.blocked,
    (blocked) => {
        if (blocked) release()
    }
)
watch(
    [() => props.player.alive, () => props.player.cooldowns.stunMsLeft > 0],
    ([alive, stunned]) => {
        if (!alive) release()
        else if (stunned) hotbar.value?.resetGesture()
    }
)
onMounted(() => {
    window.addEventListener('keydown', key, true)
    window.addEventListener('blur', release)
    document.addEventListener('visibilitychange', visibility)
})
onBeforeUnmount(() => {
    window.removeEventListener('keydown', key, true)
    window.removeEventListener('blur', release)
    document.removeEventListener('visibilitychange', visibility)
    release()
})
defineExpose({
    translate: (message: SpeechTranslationServerMessage) => speech.value?.translate(message),
    selectedKey,
    selectedId,
    selectedGraveId,
    targetStatus,
    select,
    selectKey,
    selectGrave,
    receive,
    cancel,
    assignItem,
})
</script>
<template>
    <ActionChannelStatus
        :player="player"
        :server-time="snapshot.serverTime"
        :inventory-open="inventoryOpen"
        @cancel-prayer="send({ type: 'cancel_prayer' })"
        @cancel-magic="send({ type: 'cancel_magic' })"
        @cancel-route="cancel(true)"
        @cancel-equipment="send({ type: 'cancel_equipment' })"
    />
    <ActionHotbar
        :real-time="snapshot.realTime"
        ref="hotbar"
        :data-selected-target-key="selectedKey"
        :data-selected-target-name="selectedKey ? focusedTarget?.name : undefined"
        :data-focused-target-key="focusedTarget?.key"
        :player="player"
        :target="target"
        :prayer-focus-id="prayerFocusId"
        :prayer-focus-grave="prayerFocusGrave"
        :party-members="snapshot.party?.members"
        :grave="grave"
        :approach-grave="grave !== undefined && selectedKey === undefined"
        :graves="snapshot.graves"
        :acquire-attack-target="acquireAttackTarget"
        :validate-selection="validateSelection"
        :can-reach-grave="
            (selected) =>
                game?.isInteractionVisible(
                    selected.position,
                    graveBounds(selected.position),
                    Infinity
                ) ?? false
        "
        :focus-key="focusedTarget?.key"
        :tile-size="game?.selectionTileSize ?? snapshot.location?.map.tileWidth"
        :characters="characters"
        :can-reach="
            (target) => game?.isInteractionVisible(target.position, undefined, Infinity) ?? false
        "
        :blocked="blocked"
        :stunned="touch?.stunned ?? false"
        @command="send"
        @open-menu="emit('openMenu')"
        @plant="emit('plant')"
        @cancel="cancel()"
        @restore-attack-selection="restoreAttackSelection"
        @preview-change="game?.setPrayerPreview?.($event)"
        @shot-preview-change="game?.setShotPreview?.($event)"
    >
        <template v-if="!touchControls" #guide>
            <KeyboardTargetGuide :prompt="interactionPrompt" @interact="emit('requestInteract')" />
        </template>
        <template v-if="touchControls" #touch="{ primary }">
            <TouchControls
                ref="touch"
                :key="player.id + ':' + snapshot.location?.id"
                :player="player"
                :server-time="snapshot.serverTime"
                :action-receipt-id="snapshot.actionReceiptId"
                :primary="primary"
                :prompt="interactionPrompt"
                :selected="Boolean(selectedKey)"
                @cycle="cycle($event, false)"
                @interact="emit('requestInteract')"
                @cancel="cancel(true)"
                @primary="activateSlot(0, !primary)"
                @start="cancel()"
                @turn="hotbar?.resetGesture()"
                @sneak="game?.toggleSneak()"
                @command="send"
            />
        </template>
    </ActionHotbar>
    <SpeechBubbles ref="speech" :game="game" :snapshot="snapshot" :player="player" />
</template>
