<script setup lang="ts">
import {
    type AdventureMaterial,
    type AdventureRecipe,
    type AdventureSnapshot,
    type ClientMessage,
    type ItemInstanceSnapshot,
    spendableItemCounts,
    workshopMaterialShortfall,
} from '@my-game-ratata/contracts'
import { computed } from 'vue'

import { craftOrderPaymentText, craftOrderStatusLabels } from '@/entities/shops'
import { itemName, tGame, tLocalized } from '@/shared/lib/i18n'
import { UiButton } from '@/shared/ui/common'

const props = defineProps<{
    adventure: AdventureSnapshot
    alive: boolean
    inventory: readonly ItemInstanceSnapshot[]
}>()
defineEmits<{ command: [message: ClientMessage] }>()
const materials: { id: AdventureMaterial; label: string }[] = [
    {
        id: 'brushwood',
        get label() {
            return itemName('brushwood')
        },
    },
    {
        id: 'stone',
        get label() {
            return itemName('stone')
        },
    },
    {
        id: 'herbs',
        get label() {
            return itemName('herbs')
        },
    },
    {
        id: 'fiber',
        get label() {
            return tGame('game.character.fiber')
        },
    },
    {
        id: 'scrap',
        get label() {
            return tGame('game.character.metal')
        },
    },
    {
        id: 'wood',
        get label() {
            return tGame('game.character.timber')
        },
    },
    {
        id: 'grain',
        get label() {
            return tGame('game.character.wheatGrain')
        },
    },
]
const visibleMaterials = computed(() =>
    props.adventure.recipes.some(({ id }) => id === 'food')
        ? materials
        : materials.filter(({ id }) => id !== 'herbs')
)

function costLabel(recipe: AdventureRecipe): string {
    return (Object.entries(recipe.cost) as [AdventureMaterial, number][])
        .map(
            ([id, quantity]) =>
                `${materials.find((material) => material.id === id)?.label ?? itemName(id)}: ${String(quantity)}`
        )
        .join(' · ')
}

const recipes = computed(() => {
    const counts = spendableItemCounts(props.inventory)
    return props.adventure.recipes.map((recipe) => ({
        ...recipe,
        shortage: workshopMaterialShortfall(
            'notice.noMaterials',
            recipe.cost,
            (id) => counts.get(id) ?? 0
        ),
    }))
})
</script>

<template>
    <section class="character-crafting" :aria-label="tGame('game.character.materialsAndCrafting')">
        <dl class="crafting-materials">
            <template v-for="material in visibleMaterials" :key="material.id">
                <dt>{{ material.label }}</dt>
                <dd>{{ adventure.materials[material.id] }}</dd>
            </template>
        </dl>
        <p class="crafting-hint">
            {{ tGame('game.character.lookForResourcesInWorld') }}
        </p>
        <article v-for="recipe in recipes" :key="recipe.id" class="crafting-recipe">
            <div>
                <strong>
                    {{ tLocalized(recipe.labelMessage, recipe.label) }}
                    <span v-if="recipe.outputQuantity">× {{ recipe.outputQuantity }}</span>
                </strong>
                <p>{{ costLabel(recipe) }}</p>
                <p v-if="recipe.shortage">{{ tLocalized(recipe.shortage.textMessage) }}</p>
            </div>
            <UiButton
                size="small"
                :disabled="!alive || recipe.shortage !== undefined"
                @click="$emit('command', { recipeId: recipe.id, type: 'craft' })"
            >
                {{ tGame('game.character.craft') }}
            </UiButton>
        </article>
        <section
            v-if="adventure.craftOrders?.length"
            :aria-label="tGame('game.quests.workshopOrders')"
        >
            <h3>{{ tGame('game.quests.workshopOrders') }}</h3>
            <p v-for="order in adventure.craftOrders" :key="order.id">
                <strong
                    >{{ itemName(order.itemId) }} —
                    {{ craftOrderStatusLabels[order.status] }}</strong
                ><br /><small>{{ craftOrderPaymentText(order) }}</small>
            </p>
        </section>
    </section>
</template>

<style scoped>
.character-crafting {
    max-inline-size: 640px;
}
.crafting-materials {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr) auto;
    gap: 8px 12px;
    margin: 0 0 18px;
    font-size: 13px;
}
.crafting-materials dd {
    color: #eacf8b;
    margin: 0;
    font-variant-numeric: tabular-nums;
}
.crafting-hint,
.crafting-recipe p {
    color: #b3bdab;
}
.crafting-hint {
    margin: 0 0 12px;
}
.crafting-recipe {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 13px 0;
    border-top: 1px solid #526049;
    font-size: 13px;
}
.crafting-recipe p {
    font-size: 11px;
    margin: 4px 0 0;
}
</style>
