import type { GameCharacter } from './character'
import { cityStoryDefinitions } from './cityStoryDefinitions'

type FatalContext =
    { kind: 'starvation' } | { kind: 'hostile'; attacker: GameCharacter }

type Death =
    | { kind: 'starvation'; cityId: string }
    | { kind: 'grave_skeleton'; sourceId: string }

const deaths = new WeakMap<GameCharacter, Death>()
const famineSources = new WeakMap<
    GameCharacter,
    { sourceId: string; cityId: string }
>()

export function isCityResident(actor: GameCharacter): boolean {
    return (
        actor.locationId === actor.spawnLocationId &&
        actor.controllerKind !== 'network_player' &&
        actor.soul.controlSource !== 'human' &&
        actor.faction === 'peaceful'
    )
}

export function recordDeath(
    actor: GameCharacter,
    context?: FatalContext
): void {
    deaths.delete(actor)
    if (context?.kind === 'starvation') {
        const cityId = actor.locationId
        if (cityStoryDefinitions.some((city) => city.cityId === cityId)) {
            deaths.set(actor, { kind: 'starvation', cityId })
        }
    } else if (context?.kind === 'hostile') {
        const source = famineSources.get(context.attacker)
        if (source?.cityId === actor.locationId && isCityResident(actor)) {
            deaths.set(actor, {
                kind: 'grave_skeleton',
                sourceId: source.sourceId,
            })
        }
    }
}

export function cityStarvationDeath(actor: GameCharacter): string | undefined {
    const death = deaths.get(actor)
    return death?.kind === 'starvation' ? death.cityId : undefined
}

export function currentDeathIsPermanent(actor: GameCharacter): boolean {
    return actor.mortal || deaths.has(actor)
}

export function clearDeath(actor: GameCharacter): void {
    deaths.delete(actor)
}

export function rememberFamineSource(
    skeleton: GameCharacter,
    sourceId: string,
    cityId: string
): void {
    famineSources.set(skeleton, { sourceId, cityId })
}

export type { FatalContext }
