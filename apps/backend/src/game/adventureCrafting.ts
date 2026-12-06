import {
    type AdventureMaterial,
    type AdventureRecipeId,
    authoredPhrase,
    type GameEventPayload,
} from '@my-game-ratata/contracts'

import { adventureRecipes } from './adventureResourceData'
import type { PlayerAdventure } from './adventureState'
import type { GameCharacter } from './character'
import { knowsHerbalism } from './herbalism'
import {
    countInventoryItem,
    craftInventoryItems,
    createItemInstance,
} from './inventory'
import { resetMartyrStreak } from './martyr'
import { setAuthoredNotice, setNotice } from './notices'
import { canPerformSkillAction } from './skillProgression'
import { parkCart } from './worldCart'

export function craftAdventureRecipe(
    actor: GameCharacter,
    state: PlayerAdventure,
    recipeId: AdventureRecipeId,
    now: number,
    realNow: number,
    onCraft?: (
        actor: GameCharacter,
        recipeId: AdventureRecipeId,
        instanceId: string
    ) => void
): GameEventPayload[] {
    const recipe = adventureRecipes.find(({ id }) => id === recipeId)

    if (
        !canPerformSkillAction(actor, now) ||
        actor.tags.has('state.retired') ||
        recipe === undefined
    ) {
        setAuthoredNotice(state, 'notice.cannotCraft')
        return []
    }

    if (recipe.id === 'food' && !knowsHerbalism(actor)) {
        setAuthoredNotice(state, 'resource.herbTrainingRequired')
        return []
    }

    const costs = Object.entries(recipe.cost) as Array<
        [AdventureMaterial, number]
    >

    if (
        costs.some(
            ([kind, amount]) =>
                countInventoryItem(actor.inventory, kind) < amount
        )
    ) {
        setAuthoredNotice(state, 'notice.noMaterials')
        return []
    }

    const output = createItemInstance(recipe.itemId, 1, realNow)
    if (!craftInventoryItems(actor.inventory, recipe.cost, [output])) {
        setAuthoredNotice(state, 'notice.noCraftingSpace')
        return []
    }

    parkCart(actor)
    resetMartyrStreak(actor)
    onCraft?.(actor, recipe.id, output.instanceId)
    const result = authoredPhrase('resource.crafted', undefined, {
        recipe: recipe.labelMessage,
    })
    setNotice(state, result.text, result.textMessage)
    return [{ actorId: actor.id, itemId: recipe.itemId, kind: 'item_pickup' }]
}
