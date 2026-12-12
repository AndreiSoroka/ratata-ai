<script setup lang="ts">
import type { AdventureShopOffer, AdventureTradeItemId } from '@my-game-ratata/contracts'

import { tGame, tLocalized } from '@/shared/lib/i18n'
import { itemAssetCatalog } from '@/shared/lib/item-assets'
import { darkPanelButtonColors, ItemSlot, UiButton } from '@/shared/ui/common'

defineProps<{
    offers: readonly AdventureShopOffer[]
    gold: number
    blockedReason?: string | undefined
    blockedReasonId?: string | undefined
}>()
defineSlots<{ market?: () => unknown }>()
const emit = defineEmits<{ buy: [itemId: AdventureTradeItemId] }>()
</script>

<template>
    <section class="adventure-shop" :aria-label="tGame('game.conversation.trade')">
        <div role="status" aria-atomic="true" :class="{ 'trade-refusal': blockedReason }">
            <template v-if="blockedReason">
                <h3>{{ tGame('game.trade.unavailable') }}</h3>
                <p :id="blockedReasonId">{{ blockedReason }}</p>
            </template>
        </div>
        <template v-if="!blockedReason">
            <slot name="market">
                <h3 class="adventure-shop__summary">
                    {{ tGame('game.conversation.forJourney') }}
                    <span>
                        {{ tGame('game.conversation.youHave') }} {{ gold }}
                        {{ tGame('game.conversation.gold') }}
                    </span>
                </h3>
                <p v-if="offers.length === 0">{{ tGame('game.trade.noGoods') }}</p>
                <UiButton
                    v-for="offer in offers"
                    :key="offer.itemId"
                    data-dialogue-action
                    appearance="panel"
                    panel="panel-001"
                    align="start"
                    stretch
                    :colors="darkPanelButtonColors"
                    class="adventure-shop__action"
                    :disabled="gold < offer.price"
                    @click="emit('buy', offer.itemId)"
                >
                    <span class="adventure-shop__offer">
                        <ItemSlot size="compact" :src="itemAssetCatalog[offer.itemId].src" />
                        <span>{{ tLocalized(offer.labelMessage, offer.label) }}</span>
                        <strong>{{ offer.price }} ◈</strong>
                    </span>
                </UiButton>
            </slot>
        </template>
    </section>
</template>

<style scoped>
.adventure-shop {
    min-inline-size: 0;
    color: var(--ui-dark-panel-text);
}

.trade-refusal {
    margin: clamp(8px, 2vw, 14px) 2px;
    padding: clamp(12px, 3vw, 20px);
    border-inline-start: 4px solid var(--ui-dark-panel-warning);
    background: color-mix(in srgb, var(--ui-dark-panel-warning) 12%, transparent);
    overflow-wrap: anywhere;
}

.trade-refusal h3 {
    margin: 0 0 6px;
    color: var(--ui-dark-panel-warning);
    font: 600 clamp(17px, 3vw, 21px) / 1.25 var(--ratata-font-family, system-ui);
}

.trade-refusal p {
    max-inline-size: 48ch;
    margin: 0;
    font-size: clamp(14px, 2.4vw, 16px);
    line-height: 1.5;
}

.adventure-shop__summary {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 8px;
    flex-wrap: wrap;
    margin: 0 0 10px;
    font-size: 14px;
}

.adventure-shop__offer {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
    padding-block: 2px;
}

.adventure-shop__summary span,
.adventure-shop__offer strong {
    color: var(--ui-light-button-selected-edge);
    white-space: nowrap;
}

.adventure-shop__summary span {
    font-size: 11px;
}

.adventure-shop__action {
    --ui-button-panel-padding: 0 4px;
    inline-size: 100%;
    min-block-size: 38px;
    margin-block-start: 5px;
    font-size: 14px;
    font-weight: 600;
}
</style>
