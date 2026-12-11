import type { ProfessionActionSnapshot } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'

const activeActions = new WeakMap<
    GameCharacter,
    ProfessionActionSnapshot & { locationId: string; deathSequence: number }
>()

export function startProfessionAction(
    actor: GameCharacter,
    kind: ProfessionActionSnapshot['kind'],
    startedAt: number,
    completesAt: number
): ProfessionActionSnapshot {
    const action = {
        kind,
        startedAt,
        completesAt,
        locationId: actor.locationId,
        deathSequence: actor.deathSequence,
    }
    activeActions.set(actor, action)
    return action
}

export function clearProfessionAction(
    actor: GameCharacter,
    action: ProfessionActionSnapshot
): boolean {
    return activeActions.get(actor) === action && activeActions.delete(actor)
}

export function snapshotProfessionAction(
    actor: GameCharacter,
    now: number
): ProfessionActionSnapshot | undefined {
    const action = currentProfessionAction(actor)
    if (action === undefined || now >= action.completesAt) {
        return undefined
    }
    const { kind, startedAt, completesAt } = action
    return { kind, startedAt, completesAt }
}

export function holdsProfessionAction(
    actor: GameCharacter,
    kind: ProfessionActionSnapshot['kind']
): boolean {
    return currentProfessionAction(actor)?.kind === kind
}

function currentProfessionAction(actor: GameCharacter) {
    const action = activeActions.get(actor)
    if (action === undefined) {
        return undefined
    }
    const { completesAt, locationId, deathSequence } = action
    if (
        !actor.alive ||
        actor.tags.has('offline') ||
        actor.locationId !== locationId ||
        actor.deathSequence !== deathSequence ||
        actor.actionLockUntil !== completesAt
    ) {
        return undefined
    }
    return action
}
