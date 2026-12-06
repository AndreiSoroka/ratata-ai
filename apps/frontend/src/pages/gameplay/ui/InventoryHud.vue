<script setup lang="ts">
import type {
    CharacterSnapshot,
    EquipmentActionKind,
    EquipmentSlotId,
    InventoryActionKind,
    WorldSnapshot,
} from '@my-game-ratata/contracts'

import type { HotbarItemId } from '../model/hotbarBindings'
import type { TargetStatusData } from '../model/targetStatus'
import GameHud from './GameHud.vue'
import InventoryOverlay from './InventoryOverlay.vue'

defineProps<{
    snapshot: WorldSnapshot | undefined
    player: CharacterSnapshot | undefined
    inventoryOpen: boolean
    targetStatus?: TargetStatusData | undefined
}>()
defineSlots<{ surface?: () => unknown }>()
const emit = defineEmits<{
    openMenu: []
    closeInventory: []
    cancelEquipment: []
    plant: []
    assignHotbar: [payload: { slot: number; itemId: HotbarItemId }]
    equipmentAction: [payload: { action: EquipmentActionKind; slot: EquipmentSlotId }]
    inventoryAction: [payload: { action: InventoryActionKind; itemInstanceId: string }]
}>()
</script>

<template>
    <GameHud
        :snapshot="snapshot"
        :player="player"
        :target-status="targetStatus"
        @open-menu="emit('openMenu')"
    >
        <template #surface><slot name="surface" /></template>
        <InventoryOverlay
            v-if="inventoryOpen && player"
            :character="player"
            :chests="snapshot?.chests ?? []"
            :gold="snapshot?.adventure?.gold"
            :server-time="snapshot?.serverTime"
            @close="emit('closeInventory')"
            @cancel-equipment="emit('cancelEquipment')"
            @plant="emit('plant')"
            @assign-hotbar="emit('assignHotbar', $event)"
            @equipment-action="emit('equipmentAction', $event)"
            @inventory-action="emit('inventoryAction', $event)"
        />
    </GameHud>
</template>
