<script setup lang="ts">
import './chestContainer.css'

import {
    canAcceptInventoryItem,
    type CharacterSnapshot,
    type ChestContainerSnapshot,
    type ClientMessage,
    containerAcceptsItem,
    INVENTORY_CAPACITY,
    isStorageKind,
    ITEM_DEFINITIONS,
} from '@my-game-ratata/contracts'
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'

import { ChestPane, containerLabel } from '@/entities/items'
import { dialogActionKeys } from '@/pages/gameplay/model/dialogActionKeys'
import { gameUiSoundKey } from '@/pages/gameplay/model/gameUiSound'
import { useEscapeOwner } from '@/pages/gameplay/model/uiEscapeOwners'
import { focusPanelSurface } from '@/pages/gameplay/model/uiKeyboard'
import { useChestTakeAll } from '@/pages/gameplay/model/useChestTakeAll'
import { tGame } from '@/shared/lib/i18n'
import { darkPanelButtonColors, UiButton, UiFrame, UiKeyHint } from '@/shared/ui/common'
import { KenneyInputPrompt } from '@/shared/ui/external'

const props = defineProps<{ chest: ChestContainerSnapshot; player: CharacterSnapshot }>()
const emit = defineEmits<{ command: [message: ClientMessage]; close: [] }>()
const panel = ref<HTMLElement>()
const playUiSound = inject(gameUiSoundKey)
useEscapeOwner({ active: () => true, escape: close, element: panel })
const titleId = useId()
const focusedId = ref('')
const isCorpse = computed(() => props.chest.kind === 'corpse')
const containerTitle = computed(() => containerLabel(props.chest))
const containerKind = computed(() => {
    const kind = props.chest.kind
    return kind === 'cart' || isStorageKind(kind) ? kind : 'chest'
})
const containerName = computed(() => tGame(`game.world.${containerKind.value}Lower`))
const containerPlace = computed(() => {
    if (isCorpse.value) return tGame('game.world.inBody')
    const container = tGame(`game.world.${containerKind.value}Prepositional`)
    return tGame('game.world.inContainer', { container })
})
const hasGold = computed(() => (props.chest.gold ?? 0) > 0)
const freeSlots = computed(() => Math.max(0, INVENTORY_CAPACITY - props.player.inventory.length))
const takeableItems = computed(() =>
    props.chest.items.filter((item) => canAcceptInventoryItem(props.player.inventory, item))
)
const canTakeAll = computed(() => takeableItems.value.length > 0 || hasGold.value)
const hold = useChestTakeAll(panel, () => props.chest.chestId, canTakeAll, takeAll)
const { remaining } = hold
const bagItems = computed(() =>
    props.player.inventory.filter(
        (item) =>
            !Object.values(props.player.equipment).some(
                (equipped) => equipped?.instanceId === item.instanceId
            )
    )
)
const placeableItemIds = computed(() => {
    const { capacity, items, kind } = props.chest
    const admitted = bagItems.value.filter((item) => containerAcceptsItem(kind, item.itemId))
    const placeable =
        capacity === undefined
            ? admitted
            : admitted.filter(
                  (item) =>
                      canAcceptInventoryItem(items, item, capacity, false) ||
                      (item.itemId === 'unknown_herb' &&
                          items.some(
                              (stack) =>
                                  stack.itemId === 'unknown_herb' &&
                                  (stack.quantity ?? 1) <
                                      (ITEM_DEFINITIONS.unknown_herb.maxStack ?? 1)
                          ))
              )
    return new Set(placeable.map((item) => item.instanceId))
})
const bagCapacityHint = computed(() => {
    if (takeableItems.value.length) return tGame('game.world.remainingStackSpace')
    if (isCorpse.value) return tGame('game.world.lootDoesNotFit')
    if (props.chest.capacity !== undefined && !placeableItemIds.value.size)
        return tGame('game.world.makeBackpackRoom')
    return tGame('game.world.makeRoom')
})
const actionIds = computed(() => [
    ...Array.from(placeableItemIds.value, (id) => `bag:${id}`),
    ...takeableItems.value.map((item) => `chest:${item.instanceId}`),
    ...(hasGold.value ? ['chest:gold'] : []),
])
function buttons(): HTMLButtonElement[] {
    return Array.from(
        panel.value?.querySelectorAll<HTMLButtonElement>('[data-dialog-action]:not(:disabled)') ??
            []
    )
}
function focusAction(id: string): void {
    const button = buttons().find((item) => item.dataset.dialogAction === id)
    if (button) {
        button.focus()
        return
    }
    const side = id.startsWith('bag:') ? 'bag' : 'chest'
    panel.value?.querySelector<HTMLElement>(`[data-chest-pane="${side}"]`)?.focus()
}
function trackFocus(event: FocusEvent): void {
    if (!(event.target instanceof HTMLElement)) return
    focusedId.value =
        event.target.dataset.dialogAction ?? `${event.target.dataset.chestPane ?? 'chest'}:`
}
function onKeydown(event: KeyboardEvent): void {
    if (hold.keydown(event)) return
    if (dialogActionKeys(event, panel.value, close)) playUiSound?.('uiSlotSelect')
}
function close(): void {
    hold.cancel()
    emit('close')
}
function take(itemInstanceId: string): void {
    if (takeableItems.value.some((item) => item.instanceId === itemInstanceId))
        emit('command', { type: 'take_chest_item', chestId: props.chest.chestId, itemInstanceId })
}
function put(itemInstanceId: string): void {
    if (placeableItemIds.value.has(itemInstanceId))
        emit('command', { type: 'put_chest_item', chestId: props.chest.chestId, itemInstanceId })
}
function takeAll(): void {
    if (canTakeAll.value)
        emit('command', { type: 'take_all_chest_items', chestId: props.chest.chestId })
}
function takeGold(): void {
    if (hasGold.value) emit('command', { type: 'take_chest_gold', chestId: props.chest.chestId })
}
watch(
    [() => actionIds.value.join('|'), freeSlots] as const,
    ([ids], [previousIds]) => {
        const previous = focusedId.value
        const current = buttons().find((button) => button.dataset.dialogAction === previous)
        if (current) {
            current.focus()
            return
        }
        const side = previous.startsWith('bag:') ? 'bag:' : 'chest:'
        const nextIds = ids.split('|').filter((id) => id.startsWith(side))
        const index = Math.max(
            0,
            previousIds
                .split('|')
                .filter((id) => id.startsWith(side))
                .indexOf(previous)
        )
        focusAction(nextIds[Math.min(index, nextIds.length - 1)] ?? side)
    },
    { flush: 'post' }
)
onMounted(async () => {
    await nextTick()
    const actions = actionIds.value
    focusAction(actions.find((id) => id.startsWith('chest:')) ?? actions[0] ?? 'close')
    hold.onOpen()
})
onBeforeUnmount(() => {
    void nextTick(() => {
        if (!document.querySelector('[role="dialog"], .inventory-overlay'))
            document.querySelector<HTMLCanvasElement>('[data-game-canvas]')?.focus()
    })
})
</script>
<template>
    <div class="chest-backdrop" @pointerdown.self.prevent.stop @click.self.stop>
        <section
            ref="panel"
            class="chest-window game-frame-host"
            role="dialog"
            aria-modal="true"
            tabindex="-1"
            :aria-labelledby="titleId"
            @keydown.stop="onKeydown"
            @keyup.stop="hold.keyup"
            @focusout="hold.cancel"
            @pointerdown.capture="hold.cancel"
            @pointerdown.stop="focusPanelSurface($event, panel)"
            @click.stop="hold.cancel"
            @focusin="trackFocus"
        >
            <UiFrame variant="window" />
            <header class="chest-header">
                <div>
                    <h2 :id="titleId">
                        {{
                            isCorpse
                                ? containerTitle
                                : tGame('game.world.backpackAndContainer', {
                                      container: containerName,
                                  })
                        }}
                    </h2>
                    <p v-if="isCorpse">{{ tGame('game.world.takeRemainingLoot') }}</p>
                    <p v-else>{{ tGame('game.world.transferBetweenBags') }}</p>
                </div>
                <UiButton
                    size="small"
                    border="border-015"
                    :colors="darkPanelButtonColors"
                    type="button"
                    data-dialog-action="close"
                    :aria-label="
                        isCorpse
                            ? tGame('game.world.closeLoot')
                            : tGame('game.world.closeContainer')
                    "
                    @click="close"
                >
                    ×
                </UiButton>
            </header>
            <p
                class="chest-capacity"
                :class="{ 'chest-capacity--full': freeSlots === 0 }"
                role="status"
            >
                {{ tGame('game.world.backpack') }} {{ player.inventory.length }} /
                {{ INVENTORY_CAPACITY }} {{ tGame('game.world.slotsFree') }}
                {{ freeSlots }}
                <span v-if="freeSlots === 0">{{ bagCapacityHint }}</span>
            </p>
            <div class="chest-columns">
                <ChestPane
                    side="bag"
                    :title="tGame('game.world.myBackpack')"
                    :items="bagItems"
                    :is-item-disabled="(item) => !placeableItemIds.has(item.instanceId)"
                    :action-label="tGame('game.world.putIn')"
                    :empty-text="tGame('game.world.yourBackpackIsEmpty')"
                    @select="put"
                >
                    <p class="chest-pane-hint">{{ tGame('game.world.equippedItemsStayOnYour') }}</p>
                </ChestPane>
                <ChestPane
                    side="chest"
                    :title="containerTitle"
                    :items="chest.items"
                    :capacity="chest.capacity"
                    :is-item-disabled="(item) => !canAcceptInventoryItem(player.inventory, item)"
                    :action-label="tGame('game.world.take')"
                    :empty-text="
                        isCorpse
                            ? tGame('game.world.noRemainingLoot')
                            : tGame('game.world.emptyContainer')
                    "
                    @select="take"
                >
                    <UiButton
                        size="small"
                        border="border-015"
                        :colors="darkPanelButtonColors"
                        v-if="hasGold"
                        type="button"
                        data-dialog-action="chest:gold"
                        @click="takeGold"
                    >
                        {{ tGame('game.world.takeGold') }} {{ chest.gold }}
                    </UiButton>
                    <UiButton
                        size="small"
                        border="border-015"
                        :colors="darkPanelButtonColors"
                        class="chest-take-all"
                        type="button"
                        data-dialog-action="all"
                        :highlighted="
                            focusedId === 'all' || remaining !== undefined ? true : undefined
                        "
                        :disabled="!canTakeAll"
                        @click="takeAll"
                    >
                        <span class="chest-take-all__label">
                            {{ tGame('game.world.takeAll') }}
                            <small class="chest-take-all__hint">
                                {{ tGame('game.world.holdKey') }}
                                <KenneyInputPrompt icon="F" :size="24" />
                            </small>
                        </span>
                        <span
                            v-if="canTakeAll && remaining !== undefined"
                            aria-hidden="true"
                            class="chest-take-all__progress"
                            :style="{ animationDuration: `${remaining}ms` }"
                        />
                    </UiButton>
                </ChestPane>
            </div>
            <p class="chest-hint">
                <UiKeyHint
                    :text="tGame('game.world.transferControls')"
                    :keys="['←', '→', 'A', 'D', '↑', '↓', 'W', 'S', 'F', 'Enter', 'Esc']"
                />
                {{ tGame('game.world.stackTransferPolicy', { place: containerPlace }) }}
            </p>
        </section>
    </div>
</template>
