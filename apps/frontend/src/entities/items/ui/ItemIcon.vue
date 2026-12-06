<script setup lang="ts">
import type { ItemInstanceSnapshot } from '@my-game-ratata/contracts'

import { itemAssetCatalog } from '@/shared/lib/item-assets'
import { ItemSlot } from '@/shared/ui/common'

import { useItemFreshnessClock } from '../model/itemFreshness'
import { itemStackLabel, itemTooltip } from '../model/itemLabels'

defineProps<{ item: Omit<ItemInstanceSnapshot, 'instanceId'>; showQuantity?: boolean }>()
const realTime = useItemFreshnessClock()
</script>
<template>
    <ItemSlot
        class="rpg-item-icon"
        :title="itemTooltip(item, realTime())"
        :quantity="showQuantity ? item.quantity : undefined"
        :src="itemAssetCatalog[item.itemId].src"
        :alt="itemStackLabel(item)"
    />
</template>
<style scoped>
.rpg-item-icon {
    flex: 0 0 40px;
}
</style>
