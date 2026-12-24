import {
    type Vector2,
    WILDERNESS_AGGRO_POLICY,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { satietyNeedsFood } from './characterHunger'
import { visibilityRadius } from './characterSight'
import { available } from './crimeRules'
import { canTargetByFaction } from './factions'
import { distance } from './math'
import type { NavigationService } from './navigation'
import type { GameRoom } from './room'
import { wildlifeBehavior as rules, wildWolf } from './wildlifeBehavior'

interface PackCall {
    locationId: string
    targetId: string
    targetLife: number
    prey: boolean
    point: Vector2
    until: number
}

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
        preparePack(group, wolves, navigation, now)
        for (const hare of hares) {
            const radius = rules.hareSightTiles * navigation.grid.tileWidth
            const visible = wolves
                .filter((wolf) => sees(hare, wolf, navigation, now, radius))
                .sort(
                    (a, b) =>
                        distance(hare.position, a.position) -
                        distance(hare.position, b.position)
                )[0]
            views.set(hare, { now, wolves, visible })
        }
    }
}

function sees(
    observer: GameCharacter,
    target: GameCharacter,
    navigation: NavigationService,
    now: number,
    radius: number = WILDERNESS_AGGRO_POLICY.sightRadius
) {
    return (
        distance(observer.position, target.position) <=
            visibilityRadius(observer, target, radius, now) &&
        navigation.hasLineOfSight(observer.position, target.position)
    )
}

function heard(
    scout: GameCharacter,
    wolf: GameCharacter,
    navigation: NavigationService
) {
    return (
        scout.spawnLocationId === wolf.spawnLocationId &&
        Math.hypot(
            (wolf.position.x - scout.position.x) / navigation.grid.tileWidth,
            (wolf.position.y - scout.position.y) / navigation.grid.tileHeight
        ) <= rules.callTiles
    )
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
    navigation: NavigationService,
    now: number
): void {
    const hungry = wolves.filter((wolf) => satietyNeedsFood(wolf))
    const hunting = (scout: GameCharacter) =>
        hungry.some((wolf) => heard(scout, wolf, navigation))
    const sightings = wolves.flatMap((scout) =>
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
    for (const wolf of wolves) {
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
            wolves,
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
