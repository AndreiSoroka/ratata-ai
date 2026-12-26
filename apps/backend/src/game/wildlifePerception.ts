import { WILDERNESS_AGGRO_POLICY } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { satietyNeedsFood } from './characterHunger'
import { available } from './crimeRules'
import { canTargetByFaction, isWildSkeleton } from './factions'
import { distance } from './math'
import type { NavigationService } from './navigation'
import { isLivingHuman } from './personalHostility'
import type { GameRoom } from './room'
import { wildlifeBehavior as rules, wildWolf } from './wildlifeBehavior'
import { heard, type PackCall, packDefense, sees } from './wildlifeSignals'

interface Sighting {
    scout: GameCharacter
    target: GameCharacter
    range: number
    call: PackCall
}

interface WildlifeView {
    now: number
    wolves: GameCharacter[]
    visible: GameCharacter | undefined
    escapeFrom?: GameCharacter
    call?: PackCall
}

const views = new WeakMap<GameCharacter, WildlifeView>()

/** Snapshot all direct sightings before any controller moves or commits to a bite. */
export function prepareWildlifePerception(
    room: GameRoom,
    characters: Iterable<GameCharacter>,
    now: number
): void {
    const groups = new Map<string, GameCharacter[]>()
    for (const actor of characters) {
        if (!available(actor) || actor.trainingTarget !== undefined) {
            continue
        }
        const group = groups.get(actor.locationId)
        if (group === undefined) {
            groups.set(actor.locationId, [actor])
        } else {
            group.push(actor)
        }
    }
    for (const group of groups.values()) {
        const wolves = group.filter(wildWolf)
        const hares = group.filter((actor) => actor.archetype === 'hare')
        const first = wolves[0] ?? hares[0]
        if (first === undefined) {
            continue
        }
        const navigation = room.navigationFor(first)
        const skeletons = group.filter(isWildSkeleton)
        preparePack(group, wolves, skeletons, navigation, now)
        const predators = [
            ...wolves,
            ...skeletons,
            ...group.filter(isLivingHuman),
        ]
        for (const hare of hares) {
            const radius = rules.hareSightTiles * navigation.grid.tileWidth
            const visible = nearestThreat(
                hare,
                predators,
                navigation,
                now,
                radius
            )
            views.set(hare, { now, wolves, visible })
        }
    }
}

function nearestThreat(
    observer: GameCharacter,
    threats: GameCharacter[],
    navigation: NavigationService,
    now: number,
    radius: number = WILDERNESS_AGGRO_POLICY.sightRadius
) {
    return threats
        .filter((actor) => sees(observer, actor, navigation, now, radius))
        .sort(
            (a, b) =>
                distance(observer.position, a.position) -
                distance(observer.position, b.position)
        )[0]
}

function observe(
    scout: GameCharacter,
    group: GameCharacter[],
    navigation: NavigationService,
    now: number,
    hunting: boolean
): Sighting[] {
    const sightings: Sighting[] = []
    for (const target of group) {
        const prey = target.archetype === 'hare'
        if (
            (prey && !hunting) ||
            isWildSkeleton(target) ||
            !canTargetByFaction(scout, target, now) ||
            !sees(scout, target, navigation, now)
        ) {
            continue
        }
        sightings.push({
            scout,
            target,
            range: distance(scout.position, target.position),
            call: {
                locationId: scout.locationId,
                targetId: target.id,
                targetLife: target.deathSequence,
                point: { ...target.position },
                until: now + rules.callDurationMs,
                prey,
            },
        })
    }
    return sightings
}

function preparePack(
    group: GameCharacter[],
    wolves: GameCharacter[],
    skeletons: GameCharacter[],
    navigation: NavigationService,
    now: number
): void {
    const scouts: GameCharacter[] = []
    for (const wolf of wolves) {
        const defense = packDefense(wolf, skeletons, navigation, now)
        if (defense !== undefined) {
            views.set(wolf, { now, wolves, ...defense })
            continue
        }
        const escapeFrom = nearestThreat(wolf, skeletons, navigation, now)
        if (escapeFrom !== undefined) {
            views.set(wolf, { now, wolves, visible: undefined, escapeFrom })
        } else {
            scouts.push(wolf)
        }
    }
    prepareHunt(group, scouts, navigation, now)
}

function prepareHunt(
    group: GameCharacter[],
    scouts: GameCharacter[],
    navigation: NavigationService,
    now: number
): void {
    const hungry = scouts.filter((wolf) => satietyNeedsFood(wolf))
    const hunting = (scout: GameCharacter) =>
        hungry.some((wolf) => heard(scout, wolf, navigation))
    const sightings = scouts.flatMap((scout) =>
        observe(scout, group, navigation, now, hunting(scout))
    )
    // Every listener ranks the same firsthand reports. Receiving a call never creates another.
    sightings.sort((a, b) => {
        if (a.call.prey !== b.call.prey) {
            return a.call.prey ? 1 : -1
        }
        return a.range === b.range
            ? a.call.targetId.localeCompare(b.call.targetId)
            : a.range - b.range
    })
    for (const wolf of scouts) {
        const fresh = sightings.find(
            ({ scout, target }) =>
                heard(scout, wolf, navigation) &&
                canTargetByFaction(wolf, target, now)
        )?.call
        const prior = rememberedCall(wolf, now, group, hunting(wolf))
        const call =
            prior?.prey === false && fresh?.prey === true
                ? prior
                : (fresh ?? prior)
        const target = group.find((actor) => actor.id === call?.targetId)
        const visible =
            target !== undefined && sees(wolf, target, navigation, now)
                ? target
                : undefined
        views.set(wolf, {
            now,
            wolves: scouts,
            visible,
            ...(call === undefined ? {} : { call }),
        })
    }
}

function rememberedCall(
    wolf: GameCharacter,
    now: number,
    group: GameCharacter[],
    hunting: boolean
) {
    const old = views.get(wolf)?.call
    if (
        old === undefined ||
        old.defense ||
        old.until <= now ||
        old.locationId !== wolf.locationId ||
        (old.prey && !hunting)
    ) {
        return undefined
    }
    return group.some(
        (actor) =>
            actor.id === old.targetId &&
            actor.deathSequence === old.targetLife &&
            canTargetByFaction(wolf, actor, now)
    )
        ? old
        : undefined
}

export function wildlifeView(
    actor: GameCharacter,
    now: number
): WildlifeView | undefined {
    const view = views.get(actor)
    return view?.now === now ? view : undefined
}
