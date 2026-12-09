<script setup lang="ts">
import './automationControls.css'

import {
    authoredMessage,
    canAcceptInventoryItem,
    COOKING_RECIPES,
    type CookingRecipeId,
    type ItemId,
    type ItemInstanceSnapshot,
    OVEN_QUANTITIES,
    ovenBatchCosts,
    type OvenClientMessage,
    type OvenQuantity,
    type OvenSnapshot,
} from '@my-game-ratata/contracts'
import { computed, ref } from 'vue'

import { itemIsFresh } from '@/entities/items'
import { formatGameNumber, itemName, tGame, tLocalized } from '@/shared/lib/i18n'
import { itemAssetCatalog } from '@/shared/lib/item-assets'
import { createRandomId } from '@/shared/lib/random-id'
import { ItemSlot, UiButton, UiInput } from '@/shared/ui/common'

import AutomationWindow from './AutomationWindow.vue'

const props = defineProps<{
    ovenId: string
    oven: OvenSnapshot
    inventory: readonly ItemInstanceSnapshot[]
    serverTime: number
    realTime?: number
}>()
const emit = defineEmits<{ close: []; command: [command: OvenClientMessage] }>()
const panel = ref<InstanceType<typeof AutomationWindow>>()
const portions = ref<OvenQuantity>(OVEN_QUANTITIES[2])

const ingredients = computed(() => {
    const counts = new Map<ItemId, number>()
    for (const item of props.inventory) {
        if (itemIsFresh(item, props.realTime))
            counts.set(item.itemId, (counts.get(item.itemId) ?? 0) + (item.quantity ?? 1))
    }
    return counts
})
const recipes = computed(() =>
    props.oven.cooking.recipes.map(({ recipeId, missingStars }) => {
        const { output } = COOKING_RECIPES[recipeId]
        const { wood, ...ingredientsCost } = ovenBatchCosts(recipeId, portions.value)
        const entries = Object.entries(ingredientsCost) as [ItemId, number][]
        const ingredientLabel = entries
            .map(([id, quantity]) => `${itemName(id)} × ${quantity}`)
            .join(' · ')
        return {
            recipeId,
            output,
            locked: missingStars.length > 0,
            cost: `${ingredientLabel} · ${tGame('game.world.ovenFuel', {
                item: itemName('wood'),
                quantity: wood,
            })}`,
            reason: missingStars.length
                ? tLocalized(authoredMessage('oven.recipeLocked'))
                : (ingredients.value.get('wood') ?? 0) < wood ||
                    entries.some(([id, quantity]) => (ingredients.value.get(id) ?? 0) < quantity)
                  ? tGame('game.world.ovenMissingIngredients')
                  : undefined,
        }
    })
)
const canCollect = computed(() => {
    const { oven } = props
    return (
        oven.status === 'ready' &&
        oven.canCollect &&
        canAcceptInventoryItem(props.inventory, {
            instanceId: '',
            itemId: oven.itemId,
            quantity: oven.quantity,
        })
    )
})

function secondsUntil(deadline: number): number {
    return Math.max(0, Math.ceil((deadline - props.serverTime) / 1000))
}
function start(recipeId: CookingRecipeId): void {
    if (props.oven.status !== 'idle' && props.oven.status !== 'burnt') return
    const recipe = recipes.value.find((recipe) => recipe.recipeId === recipeId)
    if (!recipe || recipe.reason) return
    emit('command', {
        type: 'oven_start',
        ovenId: props.ovenId,
        recipeId,
        quantity: portions.value,
        requestId: createRandomId(),
    })
    panel.value?.focus()
}
function collect(): void {
    const { oven, ovenId } = props
    if (oven.status !== 'ready' || !canCollect.value) return
    emit('command', {
        type: 'oven_collect',
        ovenId,
        batchId: oven.batchId,
        requestId: createRandomId(),
    })
    panel.value?.focus()
}
</script>

<template>
    <AutomationWindow
        v-if="oven.status !== 'working'"
        ref="panel"
        :title="tGame('game.world.oven')"
        station
        @close="emit('close')"
    >
        <div class="automation-list oven-list">
            <template v-if="oven.status === 'ready'">
                <p class="automation-muted" role="status">
                    {{
                        tGame('game.world.ovenReady', {
                            item: itemName(oven.itemId),
                            quantity: oven.quantity,
                        })
                    }}
                </p>
                <p v-if="!oven.canCollect" class="automation-muted">
                    {{
                        tGame('game.world.ovenReserved', {
                            seconds: secondsUntil(oven.ownerOnlyUntil),
                        })
                    }}
                </p>
                <p v-else-if="!canCollect" class="automation-muted">
                    {{ tGame('game.world.makeBackpackRoom') }}
                </p>
                <UiButton type="button" variant="success" :disabled="!canCollect" @click="collect">
                    {{ tGame('game.world.ovenCollect') }}
                </UiButton>
            </template>
            <template v-else>
                <p v-if="oven.status === 'burnt'" class="automation-error" role="status">
                    {{ tGame('game.world.ovenBurnt') }}
                </p>
                <p class="automation-muted">
                    {{
                        tGame('game.world.ovenBatchSettings', {
                            chance: formatGameNumber(oven.cooking.successChance, {
                                style: 'percent',
                            }),
                            seconds: oven.cooking.durationMs / 1000,
                        })
                    }}
                </p>
                <label class="automation-row oven-portions">
                    {{ tGame('game.world.ovenPortions') }}
                    <UiInput
                        v-model.number="portions"
                        type="range"
                        :min="OVEN_QUANTITIES[0]"
                        :max="OVEN_QUANTITIES[2]"
                        :step="1"
                        :aria-label="tGame('game.world.ovenPortions')"
                    />
                    <span aria-hidden="true">{{ portions }}</span>
                </label>
                <article
                    v-for="recipe in recipes"
                    :key="recipe.recipeId"
                    class="oven-recipe"
                    :class="{ 'oven-recipe--locked': recipe.locked }"
                >
                    <ItemSlot
                        class="oven-recipe__icon"
                        size="compact"
                        :src="itemAssetCatalog[recipe.output].src"
                        alt=""
                    />
                    <div class="oven-recipe__details">
                        <strong>{{ itemName(recipe.output) }}</strong>
                        <small class="automation-muted">{{ recipe.cost }}</small>
                        <small v-if="recipe.reason" class="automation-muted">{{
                            recipe.reason
                        }}</small>
                    </div>
                    <UiButton
                        v-if="!recipe.locked"
                        size="small"
                        type="button"
                        variant="primary"
                        :aria-label="`${tGame('game.world.ovenStart')} · ${itemName(recipe.output)}`"
                        :disabled="Boolean(recipe.reason)"
                        @click="start(recipe.recipeId)"
                    >
                        {{ tGame('game.world.ovenStart') }}
                    </UiButton>
                </article>
            </template>
        </div>
    </AutomationWindow>
</template>

<style scoped>
.oven-list p {
    margin: 0;
}
.oven-portions {
    color: var(--ui-dark-panel-text);
    font-size: 13px;
}
.oven-portions .ui-input {
    min-width: 80px;
    flex: 1;
    accent-color: var(--ui-themed-panel-accent, var(--game-ui-brass));
}
.oven-recipe {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
    padding-block: 4px;
    border-block-start: 1px solid var(--ui-dark-panel-divider);
}
.oven-recipe__details {
    display: grid;
    gap: 2px;
}
.oven-recipe__details strong {
    color: var(--ui-dark-panel-title);
    font:
        600 14px/1.35 system-ui,
        sans-serif;
}
.oven-recipe--locked .oven-recipe__icon {
    filter: grayscale(1);
}
.oven-recipe--locked .oven-recipe__details strong {
    color: var(--ui-dark-panel-muted);
}
@media (max-width: 430px) {
    .oven-recipe {
        grid-template-columns: auto minmax(0, 1fr);
    }
    .oven-recipe > button {
        grid-column: 2;
        justify-self: start;
    }
}
</style>
