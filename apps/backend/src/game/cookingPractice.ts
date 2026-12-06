import {
    ARTISAN_STARS,
    COOKING_BASE_CHANCE,
    COOKING_BASE_DURATION_MS,
    COOKING_DRY_STORE_MULTIPLIER,
    COOKING_HOT_DURATION_MS,
    COOKING_PRACTICED_CHANCE,
    COOKING_RECIPE_IDS,
    COOKING_RECIPES,
    COOKING_STARS,
    COOKING_STEADY_CHANCE,
    type CookingRecipeId,
    type OvenCookingSnapshot,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { hasStar } from './constellationActivity'
import { cookPracticeThresholds } from './constellationCooking'

const thresholds = new Map(Object.entries(cookPracticeThresholds))
const maximum = cookPracticeThresholds[COOKING_STARS.dryStore]

export function recordCookSuccess(actor: GameCharacter): void {
    // The batch belongs to the identity that spent ingredients. Travel,
    // disconnect and a recoverable death do not invalidate that action.
    if (actor.tags.has('state.retired') || actor.trainingTarget !== undefined) {
        return
    }
    const practice = (actor.progression.cookPractice ??= { success: 0 })
    practice.success = Math.min(maximum, practice.success + 1)
    const { opened } = actor.progression.constellations
    if (practice.success >= cookPracticeThresholds[COOKING_STARS.root]) {
        opened.add(ARTISAN_STARS.root)
    }
    for (const [star, required] of thresholds) {
        if (practice.success >= required) {
            opened.add(star)
        }
    }
}

export function grantStartingCookPractice(actor: GameCharacter): void {
    const { opened } = actor.progression.constellations
    for (const id of [
        ARTISAN_STARS.root,
        COOKING_STARS.root,
        COOKING_STARS.steadyHand,
        COOKING_STARS.rusks,
        COOKING_STARS.applePie,
    ]) {
        opened.add(id)
    }
}

export function hasCookPracticeForStar(
    actor: GameCharacter,
    star: string
): boolean {
    const required = thresholds.get(star)
    return (
        required === undefined ||
        (actor.progression.cookPractice?.success ?? 0) >= required
    )
}

function missingRecipeStars(
    actor: GameCharacter | undefined,
    recipeId: CookingRecipeId
) {
    return COOKING_RECIPES[recipeId].requiredStars.filter(
        (star) => actor === undefined || !hasStar(actor, star)
    )
}

export function knowsCookingRecipe(
    actor: GameCharacter,
    recipeId: CookingRecipeId
): boolean {
    return missingRecipeStars(actor, recipeId).length === 0
}

export function cookingParameters(actor?: GameCharacter) {
    const has = (id: string) => actor !== undefined && hasStar(actor, id)
    return {
        successChance: has(COOKING_STARS.steadyHand)
            ? COOKING_STEADY_CHANCE
            : has(COOKING_STARS.root)
              ? COOKING_PRACTICED_CHANCE
              : COOKING_BASE_CHANCE,
        durationMs: has(COOKING_STARS.hotHearth)
            ? COOKING_HOT_DURATION_MS
            : COOKING_BASE_DURATION_MS,
        shelfLifeMultiplier: has(COOKING_STARS.dryStore)
            ? COOKING_DRY_STORE_MULTIPLIER
            : 1,
    }
}

export function ovenCookingSnapshot(
    actor?: GameCharacter
): OvenCookingSnapshot {
    const { successChance, durationMs } = cookingParameters(actor)
    return {
        successChance,
        durationMs,
        recipes: COOKING_RECIPE_IDS.map((recipeId) => ({
            recipeId,
            missingStars: missingRecipeStars(actor, recipeId),
        })),
    }
}
