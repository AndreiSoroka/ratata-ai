<script setup lang="ts">
import {
    type CharacterSnapshot,
    type ClientMessage,
    type PartyMemberSnapshot,
    type ProjectilePath,
    type WorldCombatTarget,
    type WorldGraveSnapshot,
} from '@my-game-ratata/contracts'
import { computed, nextTick, ref, watch } from 'vue'

import { hotbarGlyphs as glyphs, type QuickAction, QuickActionBar } from '@/entities/quick-actions'
import { abilityName, itemName, tGame } from '@/shared/lib/i18n'
import { itemAssetCatalog } from '@/shared/lib/item-assets'
import { HudFrame, UiButton, type UiButtonColors } from '@/shared/ui/common'

import type { PrayerPreviewHighlight } from '../../../game/runtime/prayerPreviewPresentation'
import { focusWorldInput } from '../../../game/ui/keyboardOwnership'
import { dialogActionKeys } from '../model/dialogActionKeys'
import {
    type HotbarBinding as Binding,
    type HotbarItemId,
    isHotbarItem,
} from '../model/hotbarBindings'
import { abilityCostLabel, arrowCount } from '../model/hotbarPresentation'
import { worldHudButtonAttrs } from '../model/uiKeyboard'
import { useDialogEscape } from '../model/useDialogEscape'
import { useGameOverlayHeight } from '../model/useGameOverlayHeight'
import { useHotbarActions } from '../model/useHotbarActions'
import { useShotPreview } from '../model/useShotPreview'
import GameMenuButton from './GameMenuButton.vue'
const props = defineProps<{
    player: CharacterSnapshot
    target?: CharacterSnapshot
    prayerFocusId?: string
    prayerFocusGrave?: WorldCombatTarget
    partyMembers?: readonly PartyMemberSnapshot[]
    grave?: WorldGraveSnapshot
    approachGrave?: boolean
    graves?: WorldGraveSnapshot[]
    focusKey?: string
    tileSize?: number
    acquireAttackTarget?: () => string | undefined
    validateSelection?: () => boolean
    canReachGrave?: (grave: WorldGraveSnapshot) => boolean
    characters: CharacterSnapshot[]
    canReach?: (target: CharacterSnapshot) => boolean
    blocked: boolean
    realTime?: number
}>()
const emit = defineEmits<{
    command: [message: ClientMessage]
    cancel: []
    openMenu: []
    plant: []
    previewChange: [preview: PrayerPreviewHighlight | undefined]
    shotPreviewChange: [path: ProjectilePath | undefined]
    restoreAttackSelection: [key: string, manual?: boolean]
}>()
const {
    bindings,
    identity,
    foodTypes,
    foodCount,
    saplings,
    known,
    label,
    cooldown,
    unavailable,
    tooltip,
    activate: activateBinding,
    active,
    waiting,
    resetGesture,
    resetSelectionGesture,
    hasTriageRepeat,
    hasPendingAttack,
    keepAttackSelection,
    retargetAttack,
    loseAttackRetarget,
    rejectAttackRetarget,
    rejectAbilityAction,
} = useHotbarActions(props, emit)
const actions = computed(() => bindings.value.map(describeAction))
const inventoryItemIds = computed(() => [...foodTypes.value, 'sapling'] as const)
const stock = (id: HotbarItemId) => (id === 'sapling' ? saplings.value : foodCount(id))

function activate(index: number): void {
    if (props.validateSelection?.() === false) void nextTick(() => activateBinding(index))
    else activateBinding(index)
}

function describeAction(binding: Binding | null, index: number): QuickAction | null {
    if (!binding) return null
    const reason = unavailable(binding)
    const isActive = active(binding, index)
    return {
        label: label(binding),
        description: reason ?? tooltip(binding),
        icon:
            binding.kind === 'item'
                ? { kind: 'image', src: itemAssetCatalog[binding.id].src }
                : { kind: 'glyph', text: binding.kind === 'attack' ? '⚔' : glyphs[binding.id] },
        quantity: binding.kind === 'item' ? stock(binding.id) : arrowCount(binding, props.player),
        cooldownMs: cooldown(binding),
        active: isActive,
        repeat:
            isActive && !props.player.combat?.defensiveStance
                ? (waiting.value ?? tGame('game.world.autoRepeatEnabled'))
                : undefined,
        unavailable: reason !== undefined,
    }
}

const pickerButtonColors: UiButtonColors = {
    normal: {
        text: 'var(--ui-dark-panel-text)',
        border: 'var(--ui-dark-panel-divider)',
    },
    highlighted: {
        text: 'var(--ui-dark-panel-title)',
        border: 'var(--ui-dark-panel-border)',
        backgroundTop: 'var(--ui-dark-bar-track)',
        backgroundBottom: 'var(--ui-dark-panel-surface)',
    },
    focus: 'var(--ui-dark-panel-title)',
}

useShotPreview(props, bindings, emit)
const editing = ref<number>()
watch(
    identity,
    () => {
        editing.value = undefined
    },
    { flush: 'sync' }
)
const dockContent = ref<HTMLElement>()
useGameOverlayHeight(dockContent, '--ratata-hotbar-height')
const picker = ref<HTMLElement>()
async function edit(index: number): Promise<void> {
    if (props.blocked) return
    editing.value = index
    resetGesture()
    emit('cancel')
    await nextTick()
    picker.value?.querySelector<HTMLButtonElement>('button')?.focus()
}
function assign(binding: Binding | null): void {
    if (editing.value !== undefined) bindings.value[editing.value] = binding
    close()
}
function assignItem(index: number, itemId: HotbarItemId): void {
    if (
        !Number.isInteger(index) ||
        index < 0 ||
        index >= bindings.value.length ||
        !isHotbarItem(itemId) ||
        !props.player.inventory.some((item) => item.itemId === itemId)
    )
        return
    bindings.value[index] = { kind: 'item', id: itemId }
    resetGesture()
}
async function clearSlot(index: number): Promise<void> {
    if (active(bindings.value[index] ?? null, index)) emit('cancel')
    bindings.value[index] = null
    resetGesture()
    await nextTick()
    focusWorldInput()
}
function close(): void {
    editing.value = undefined
    document.querySelector<HTMLCanvasElement>('[data-game-canvas]')?.focus()
}
useDialogEscape(picker, close)
defineExpose({
    activate,
    edit,
    assignItem,
    resetGesture,
    resetSelectionGesture,
    hasTriageRepeat,
    hasPendingAttack,
    keepAttackSelection,
    retargetAttack,
    loseAttackRetarget,
    rejectAttackRetarget,
    rejectAbilityAction,
})
</script>
<template>
    <div class="hotbar">
        <div ref="dockContent" class="hotbar-content">
            <div
                v-if="
                    player.combat?.defensiveStance || player.combat?.combo?.stacks || $slots.guide
                "
                class="hotbar-context"
            >
                <HudFrame
                    v-if="player.combat?.defensiveStance"
                    class="hotbar-context__line"
                    role="status"
                >
                    {{ tGame('game.world.defensiveStanceMovementAttacksAnd') }}
                </HudFrame>
                <HudFrame
                    v-if="player.combat?.combo?.stacks"
                    class="hotbar-context__line"
                    role="status"
                    :aria-label="tGame('game.world.strikeCombo')"
                >
                    {{ tGame('game.world.strikeComboActionHotbar') }}
                    {{ player.combat.combo.stacks }} / {{ player.combat.combo.limit }}
                </HudFrame>
                <slot name="guide" />
            </div>
            <QuickActionBar
                class="hotbar__tray"
                :actions="actions"
                :blocked="blocked || !player.alive"
                :waiting="waiting"
                :button-attrs="worldHudButtonAttrs"
                @activate="activate"
                @assign="edit"
                @clear="clearSlot"
            >
                <template #trailing>
                    <GameMenuButton class="hotbar-menu" @open="emit('openMenu')" />
                </template>
            </QuickActionBar>
        </div>
        <section
            v-if="editing !== undefined"
            ref="picker"
            class="hotbar-picker"
            role="dialog"
            aria-modal="true"
            :aria-label="tGame('game.world.assignSlotNumber', { number: editing + 1 })"
            @keydown.stop="dialogActionKeys($event, picker, close)"
            @keyup.stop
        >
            <HudFrame>
                <h2>{{ tGame('game.world.slot') }} {{ editing + 1 }}</h2>
                <div class="hotbar-picker__actions">
                    <UiButton
                        v-for="ability in known"
                        :key="ability"
                        appearance="ghost"
                        border="border-015"
                        :colors="pickerButtonColors"
                        data-dialog-action
                        @click="assign({ kind: 'ability', id: ability })"
                    >
                        {{ glyphs[ability] }} {{ abilityName(ability) }}
                        <small>{{ abilityCostLabel(player, ability) }}</small>
                    </UiButton>
                    <UiButton
                        appearance="ghost"
                        border="border-015"
                        :colors="pickerButtonColors"
                        data-dialog-action
                        @click="assign({ kind: 'attack' })"
                    >
                        ⚔ {{ label({ kind: 'attack' }) }}
                    </UiButton>
                    <UiButton
                        v-for="id in inventoryItemIds"
                        :key="id"
                        appearance="ghost"
                        border="border-015"
                        :colors="pickerButtonColors"
                        data-dialog-action
                        @click="assign({ kind: 'item', id })"
                    >
                        {{ itemName(id) }} · {{ stock(id) }}
                    </UiButton>
                    <UiButton
                        appearance="ghost"
                        border="border-015"
                        :colors="pickerButtonColors"
                        data-dialog-action
                        @click="assign(null)"
                    >
                        {{ tGame('game.world.clearSlot') }}
                    </UiButton>
                    <UiButton
                        appearance="ghost"
                        border="border-015"
                        :colors="pickerButtonColors"
                        data-dialog-action
                        @click="close"
                    >
                        {{ tGame('game.world.closeEsc') }}
                    </UiButton>
                </div>
            </HudFrame>
        </section>
    </div>
</template>
<style scoped src="./actionHotbar.css"></style>
