import { MAX_SATIETY } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import {
    canRestoreSatiety,
    restoreSatiety,
    satietyNeedsFood,
} from './characterHunger'
import type { PendingAttackHit } from './characterState'
import type { AttackContext } from './combat'
import { available, humanControlled } from './crimeRules'
import { distance } from './math'
import type { NavigationService } from './navigation'

export const wildlifeBehavior = {
    callTiles: 10,
    callDurationMs: 4_000,
    feedingTiles: 2,
    wolfPatrolTiles: 6,
    huntTiles: 12,
    harePatrolTiles: 5,
    hareSightTiles: 4,
    grazeMs: 2_000,
    grazePoints: 25,
    wanderMs: 2_000,
    searchMs: 500,
    replanMs: 150,
} as const

export function wildWolf(actor: GameCharacter): boolean {
    return (
        actor.archetype === 'wolf' &&
        actor.trainingTarget === undefined &&
        available(actor) &&
        !humanControlled(actor)
    )
}

function atPrey(
    wolf: GameCharacter,
    hare: GameCharacter,
    navigation: NavigationService
): boolean {
    return (
        wildWolf(wolf) &&
        wolf.locationId === hare.locationId &&
        distance(wolf.position, hare.position) <=
            wildlifeBehavior.feedingTiles * navigation.grid.tileWidth &&
        navigation.hasLineOfSight(wolf.position, hare.position)
    )
}

/** A faster helper waits until a hungry packmate can actually reach the meal. */
export function packReadyToFeed(
    actor: GameCharacter,
    hare: GameCharacter,
    pack: GameCharacter[],
    navigation: NavigationService
): boolean {
    return pack.some(
        (wolf) =>
            wolf.spawnLocationId === actor.spawnLocationId &&
            satietyNeedsFood(wolf) &&
            atPrey(wolf, hare, navigation)
    )
}

/** Only the lethal contact can feed the pack, before publishing any replayable death events. */
export function feedWolfPack(
    { actor, targets, navigation }: AttackContext,
    hare: GameCharacter,
    attack: PendingAttackHit
): void {
    if (
        hare.alive ||
        hare.archetype !== 'hare' ||
        attack.origin !== 'basic' ||
        attack.delivery !== 'melee_physical' ||
        !wildWolf(actor) ||
        actor.locationId !== hare.locationId ||
        navigation === undefined
    ) {
        return
    }
    const diners = [actor, ...targets]
        .filter(
            (wolf) =>
                wolf.spawnLocationId === actor.spawnLocationId &&
                canRestoreSatiety(wolf) &&
                atPrey(wolf, hare, navigation)
        )
        .sort((a, b) => {
            const hunger = a.satietyReserveMs - b.satietyReserveMs
            const range =
                distance(a.position, hare.position) -
                distance(b.position, hare.position)
            return hunger !== 0
                ? hunger
                : range !== 0
                  ? range
                  : a.id.localeCompare(b.id)
        })
    const diner = diners[0]
    if (diner !== undefined) {
        restoreSatiety(diner, MAX_SATIETY)
    }
}
