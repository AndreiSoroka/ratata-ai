<script setup lang="ts">
import type {
    CartographyCommand,
    CartographyOrderWait,
    CartographySnapshot,
} from '@my-game-ratata/contracts'
import { computed, ref, watch } from 'vue'

import { cartographyName, gameLocale, itemName, tGame } from '@/shared/lib/i18n'
import { createRandomId } from '@/shared/lib/random-id'
import { UiButton, UiSelect } from '@/shared/ui/common'

import SocialWindow from './SocialWindow.vue'

const props = defineProps<{
    view: CartographySnapshot
    gold: number
    serverTime: number
}>()
const emit = defineEmits<{ command: [message: CartographyCommand] }>()
const selectedMap = ref('')
const archive = computed(() => props.view.nestor)
const quote = computed(() =>
    archive.value?.quote?.mapId === selectedMap.value ? archive.value.quote : undefined
)
const sheets = computed(() => props.view.maps.filter(({ coverage }) => coverage > 0))
const supplyList = computed(() => new Intl.ListFormat(gameLocale.value))
const missingSupplyLabel = {
    map_paper: 'game.cartography.orderMissingPaper',
    quill: 'game.cartography.orderMissingQuill',
    map_ink: 'game.cartography.orderMissingInk',
} as const
watch(
    sheets,
    (maps) => {
        if (maps.some(({ instanceId }) => instanceId === selectedMap.value)) return
        selectedMap.value = maps[0]?.instanceId ?? ''
    },
    { immediate: true }
)
function send(command: CartographyCommand): void {
    emit('command', command)
}
function waitingText(waiting: CartographyOrderWait | undefined): string {
    switch (waiting?.reason) {
        case 'artisan_unavailable':
            return tGame('game.cartography.orderArtisanUnavailable')
        case 'warehouse_unavailable':
            return tGame('game.cartography.orderWarehouseUnavailable')
        case 'missing_supplies':
            return tGame('game.cartography.orderSuppliesMissing', {
                supplies: supplyList.value.format(
                    waiting.missing.map(({ itemId, quantity }) =>
                        tGame(missingSupplyLabel[itemId], quantity)
                    )
                ),
            })
        default:
            return tGame('game.cartography.orderQueued')
    }
}
function sell(): void {
    if (!quote.value || quote.value.total <= 0) return
    const { mapId, revision, total: expectedTotal } = quote.value
    send({
        type: 'cartography',
        action: 'sell',
        mapId,
        revision,
        expectedTotal,
        requestId: createRandomId(),
    })
}
</script>

<template>
    <SocialWindow
        v-if="archive"
        modal
        :title="tGame('game.cartography.title')"
        @close="send({ type: 'cartography', action: 'close' })"
    >
        <div class="nestor-cartography">
            <div class="nestor-header">
                <UiButton
                    v-if="!view.learned"
                    variant="primary"
                    data-dialogue-action
                    @click="send({ type: 'cartography', action: 'learn' })"
                >
                    {{ tGame('game.cartography.lesson') }}
                </UiButton>
                <span>{{ tGame('game.character.gold') }} {{ gold }} ◈</span>
            </div>
            <section v-if="archive.orders.length">
                <h3>{{ tGame('game.cartography.orders') }}</h3>
                <ul>
                    <li v-for="order in archive.orders" :key="order.id">
                        <span
                            >{{
                                cartographyName({
                                    name: order.name,
                                    key: archive.offerMaps.find(({ name }) => name === order.name)
                                        ?.key,
                                })
                            }}
                            ·
                            {{ tGame('game.cartography.entries', { count: order.coverage }) }}</span
                        >
                        <span v-if="order.readyAt === undefined" role="status">{{
                            waitingText(order.waiting)
                        }}</span>
                        <span v-else-if="order.readyAt > serverTime">
                            {{
                                tGame('game.cartography.preparing', {
                                    seconds: Math.ceil((order.readyAt - serverTime) / 1000),
                                })
                            }}
                        </span>
                        <UiButton
                            v-else
                            size="small"
                            :disabled="gold < order.remaining"
                            @click="
                                send({
                                    type: 'cartography',
                                    action: 'claim',
                                    orderId: order.id,
                                    expectedTotal: order.remaining,
                                    requestId: createRandomId(),
                                })
                            "
                        >
                            {{ tGame('game.cartography.claim', { price: order.remaining }) }} ◈
                        </UiButton>
                    </li>
                </ul>
            </section>
            <section>
                <h3>{{ tGame('game.cartography.supplies') }}</h3>
                <ul>
                    <li v-for="supply in archive.supplies" :key="supply.itemId">
                        <span
                            >{{ itemName(supply.itemId) }} ·
                            {{ tGame('game.cartography.stock', { stock: supply.stock }) }}</span
                        >
                        <UiButton
                            size="small"
                            :disabled="supply.stock < 1 || gold < supply.price"
                            @click="
                                send({
                                    type: 'cartography',
                                    action: 'buy_supply',
                                    itemId: supply.itemId,
                                    quantity: 1,
                                    expectedTotal: supply.price,
                                    requestId: createRandomId(),
                                })
                            "
                        >
                            {{ tGame('game.cartography.buy', { price: supply.price }) }} ◈
                        </UiButton>
                    </li>
                </ul>
            </section>
            <section>
                <h3>{{ tGame('game.cartography.sellMap') }}</h3>
                <div v-if="sheets.length" class="nestor-form">
                    <UiSelect
                        v-model="selectedMap"
                        :aria-label="tGame('game.cartography.chooseSheet')"
                    >
                        <option v-for="map in sheets" :key="map.instanceId" :value="map.instanceId">
                            {{ cartographyName(map) }} · {{ map.coverage }} · {{ map.author }}
                        </option>
                    </UiSelect>
                    <UiButton
                        size="small"
                        :disabled="!selectedMap"
                        @click="send({ type: 'cartography', action: 'quote', mapId: selectedMap })"
                    >
                        {{ tGame('game.cartography.quote') }}
                    </UiButton>
                </div>
                <p v-else>{{ tGame('game.cartography.empty') }}</p>
                <div v-if="quote" class="nestor-form">
                    <p role="status">
                        {{
                            quote.total > 0
                                ? tGame('game.cartography.quoteTotal', {
                                      newCount: quote.newCount,
                                      coverage: quote.coverage,
                                      total: quote.total,
                                  })
                                : tGame('game.cartography.quoteNone')
                        }}
                    </p>
                    <UiButton v-if="quote.total > 0" size="small" variant="primary" @click="sell">
                        {{ tGame('game.cartography.sell', { price: quote.total }) }} ◈
                    </UiButton>
                </div>
            </section>
            <section>
                <h3>{{ tGame('game.cartography.orderMaps') }}</h3>
                <ul>
                    <li v-for="map in archive.offerMaps" :key="map.key">
                        <span>
                            {{ cartographyName(map) }} ·
                            {{ tGame('game.cartography.entries', { count: map.coverage }) }}
                            <small>{{
                                tGame('game.cartography.deposit', {
                                    gold: Math.ceil(map.price / 2),
                                })
                            }}</small>
                        </span>
                        <UiButton
                            size="small"
                            :disabled="archive.orders.length > 0 || gold < Math.ceil(map.price / 2)"
                            @click="
                                send({
                                    type: 'cartography',
                                    action: 'order',
                                    key: map.key,
                                    expectedTotal: map.price,
                                    requestId: createRandomId(),
                                })
                            "
                        >
                            {{ tGame('game.cartography.order', { price: map.price }) }} ◈
                        </UiButton>
                    </li>
                </ul>
                <p v-if="archive.offerMaps.length <= 1">
                    {{ tGame('game.cartography.noDungeonMaps') }}
                </p>
            </section>
        </div>
    </SocialWindow>
</template>

<style scoped>
.nestor-cartography {
    display: grid;
    gap: 13px;
    max-height: 72dvh;
    overflow: auto;
}
.nestor-cartography h3,
.nestor-cartography p {
    margin: 0;
}
.nestor-cartography p {
    margin-block-start: 4px;
}
.nestor-cartography h3 {
    margin-block-end: 4px;
    color: var(--ui-dark-panel-title);
}
.nestor-cartography ul {
    display: grid;
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
}
.nestor-header,
.nestor-form,
.nestor-cartography li {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 6px;
}
section small {
    display: block;
}
.nestor-header {
    justify-content: end;
}
.nestor-header button {
    margin-inline-end: auto;
}
.nestor-cartography section {
    border-block-start: 1px solid var(--ui-dark-panel-divider);
    padding-block-start: 8px;
}
</style>
