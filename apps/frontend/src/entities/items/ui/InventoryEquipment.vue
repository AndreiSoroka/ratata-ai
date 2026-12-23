<script setup lang="ts">
import {
    type CharacterSnapshot,
    type EquipmentSlotId,
    ITEM_DEFINITIONS,
    resolveCombatWeapon,
} from '@my-game-ratata/contracts'
import { computed, nextTick, ref, watch } from 'vue'

import { itemDescription, itemName, tGame } from '@/shared/lib/i18n'
import { itemAssetCatalog } from '@/shared/lib/item-assets'
import { ItemSlot, UiButton, UiFrame } from '@/shared/ui/common'

import { equipmentSummary } from '../model/equipmentSummary'
import ItemCondition from './ItemCondition.vue'

type Slot = EquipmentSlotId | 'ammo'
const props = defineProps<{
    character: Pick<CharacterSnapshot, 'archetype' | 'equipment' | 'ammunition'>
    changingEquipment?: boolean
}>()
const emit = defineEmits<{ unequip: [slot: EquipmentSlotId] }>()
const selection = defineModel<Slot>('selection')
const panel = ref<HTMLElement>()
const slotOrder: Slot[] = ['weapon', 'offhand', 'body', 'boots', 'light', 'ammo']
const labels = {
    weapon: 'game.character.weaponSlot',
    offhand: 'game.character.offhandSlot',
    boots: 'game.character.bootsSlot',
    light: 'game.character.lightSlot',
    body: 'game.character.bodySlot',
    ammo: 'game.character.arrowSlot',
} as const
const weapon = computed(() => props.character.equipment.weapon)
const backupKnife = computed(
    () => resolveCombatWeapon(props.character.archetype, weapon.value).kind === 'knife'
)
const occupied = computed(() => weapon.value && ITEM_DEFINITIONS[weapon.value.itemId].hands === 2)
const ammo = computed(() => props.character.ammunition)
const slots = computed(() =>
    slotOrder.map((slot) => ({
        slot,
        item: slot === 'ammo' ? undefined : props.character.equipment[slot],
        itemId: slot === 'ammo' ? ammo.value?.itemId : props.character.equipment[slot]?.itemId,
        locked: slot === 'offhand' && occupied.value,
        hint: slotHint(slot),
    }))
)

function slotHint(slot: Slot) {
    if (slot === 'ammo')
        return ammo.value
            ? tGame('game.character.ammoCount', {
                  item: itemName(ammo.value.itemId),
                  count: ammo.value.quantity,
              })
            : tGame('game.character.ammoChoose')
    if (slot === 'weapon' && backupKnife.value) return tGame('game.character.knifeDescription')
    if (slot === 'offhand' && occupied.value && weapon.value)
        return tGame('game.character.blockedHand', { item: itemName(weapon.value.itemId) })
    const item = props.character.equipment[slot]
    return item && itemName(item.itemId)
}
const selected = computed(() => slots.value.find(({ slot }) => slot === selection.value))
function inspect(slot: Slot) {
    if (props.changingEquipment) return
    const opening = selection.value !== slot
    selection.value = opening ? slot : undefined
    if (opening)
        void nextTick(() =>
            panel.value?.querySelector<HTMLButtonElement>('.equipment-actions button')?.focus()
        )
}
watch([selection, () => selected.value?.item?.instanceId], ([current, id], [prior, previous]) => {
    if (current !== prior || !previous || id || !selection.value) return
    const slot = selection.value
    const hadFocus = panel.value?.querySelector('.equipment-actions button:focus')
    selection.value = undefined
    if (hadFocus)
        void nextTick(() => {
            if (document.activeElement === document.body)
                panel.value
                    ?.querySelector<HTMLButtonElement>(`[data-equipment-slot="${slot}"]`)
                    ?.focus()
        })
})
function removeItem() {
    if (
        selection.value &&
        selection.value !== 'ammo' &&
        selected.value?.item &&
        !props.changingEquipment
    )
        emit('unequip', selection.value)
}
</script>

<template>
    <section
        ref="panel"
        class="inventory-overlay__equipment game-frame-host"
        :aria-label="tGame('game.character.equipment')"
    >
        <UiFrame variant="window" />
        <header class="inventory-overlay__header">
            <h2>{{ tGame('game.character.equipped') }}</h2>
        </header>
        <div class="equipment-slots">
            <UiButton
                v-for="{ slot, item, itemId, locked, hint } in slots"
                :key="slot"
                size="small"
                stretch
                class="equipment-slot"
                :data-equipment-slot="slot"
                :title="hint"
                :aria-description="hint"
                :aria-pressed="selection === slot"
                :selected="selection === slot"
                :aria-disabled="changingEquipment || undefined"
                @click="inspect(slot)"
            >
                <span class="equipment-slot__content">
                    <ItemSlot
                        class="equipment-slot__socket"
                        :empty="!itemId"
                        :src="itemId && itemAssetCatalog[itemId].src"
                        :alt="itemId && itemName(itemId)"
                    >
                        <svg
                            v-if="slot === 'weapon' && backupKnife"
                            viewBox="0 0 32 32"
                            width="32"
                            height="32"
                            role="img"
                            :aria-label="tGame('game.character.backupKnife')"
                        >
                            <path
                                d="M25 3 27 5 16 21 12 17Z"
                                fill="#c7d3d3"
                                stroke="#4f686b"
                                stroke-width="2"
                            />
                            <path
                                d="m12 17 4 4-8 8-4-4Z"
                                fill="#91643e"
                                stroke="#352a22"
                                stroke-width="2"
                            />
                            <path d="m10 17 7 7" stroke="#d4ba76" stroke-width="3" />
                        </svg>
                        <svg
                            v-else-if="locked"
                            viewBox="0 0 16 16"
                            width="22"
                            height="22"
                            aria-hidden="true"
                            fill="currentColor"
                        >
                            <path
                                fill-rule="evenodd"
                                d="M4 7V4h1V2h6v2h1v3h2v7H2V7zm2 0h4V4H6zm1 2v3h2V9z"
                            />
                        </svg>
                    </ItemSlot>
                    <span class="equipment-slot__meta">
                        <span class="equipment-slot__label">{{ tGame(labels[slot]) }}</span>
                        <ItemCondition v-if="item" :item="item" compact />
                        <small v-else-if="locked">{{ tGame('game.character.twoHands') }}</small>
                        <small v-else-if="slot === 'ammo' && ammo">× {{ ammo.quantity }}</small>
                    </span>
                </span>
            </UiButton>
        </div>
        <div v-if="selected?.hint" class="equipment-actions">
            <strong>{{ selected.hint }}</strong>
            <template v-if="selected.item">
                <small v-if="equipmentSummary(selected.item)">{{
                    equipmentSummary(selected.item)
                }}</small>
                <small v-if="itemDescription(selected.item.itemId)">{{
                    itemDescription(selected.item.itemId)
                }}</small>
                <ItemCondition :item="selected.item" />
                <UiButton
                    size="small"
                    :aria-disabled="changingEquipment || undefined"
                    @click="removeItem"
                >
                    {{ tGame('game.character.unequipItem') }}
                </UiButton>
            </template>
            <small v-else-if="selected.slot === 'ammo' && ammo">{{
                tGame('game.character.ammoChoose')
            }}</small>
        </div>
    </section>
</template>

<style scoped>
.inventory-overlay__equipment {
    position: relative;
    padding: 10px;
    border: 2px solid transparent;
    color: var(--ui-dark-panel-text);
}
.inventory-overlay__header {
    display: flex;
    min-height: 28px;
    align-items: center;
    margin-bottom: 8px;
}
.inventory-overlay__header h2 {
    margin: 0;
    color: var(--ui-dark-panel-title);
    font:
        800 16px/1.4 var(--ratata-font-family),
        sans-serif;
}

.equipment-slots {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
}
.equipment-slot {
    min-height: 66px;
    padding: 6px;
}
.equipment-slot__content {
    display: grid;
    grid-template-columns: 38px minmax(0, 1fr);
    gap: 5px;
    align-items: center;
}
.equipment-slot__meta {
    --condition-height: 6px;
    display: grid;
    gap: 4px;
    text-align: left;
    line-height: 1.2;
    min-width: 0;
}
.equipment-slot__label {
    font-size: 12px;
}
.equipment-slot__socket {
    --ui-item-slot-size: 38px;
    --ui-item-slot-image-size: 28px;
}
.equipment-actions {
    display: grid;
    gap: 6px;
    margin-top: 10px;
    line-height: 1.4;
    font-size: 14px;
}
.equipment-actions strong {
    color: var(--ui-dark-panel-title);
}
.equipment-actions small,
.equipment-slot__meta small {
    font:
        12px/1.35 system-ui,
        sans-serif;
}
</style>
