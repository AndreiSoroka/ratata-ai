import type {
    CharacterControlSnapshot,
    FurnaceActivitySnapshot,
    Vector2,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import type { NavigationService } from './navigation'
import type { WorldObjectDefinition } from './worldObjectData'
import { workstationReachable } from './worldObjectReach'

export interface FurnaceAttendance {
    actor: GameCharacter
    position: Vector2
    deathSequence: number
    lifeStartedAt: number
}

const activities = new WeakMap<GameCharacter, FurnaceActivitySnapshot>()

export function setFurnaceActivity(
    actor: GameCharacter,
    activity: FurnaceActivitySnapshot
): FurnaceAttendance {
    activities.set(actor, activity)
    return {
        actor,
        position: { ...actor.position },
        deathSequence: actor.deathSequence,
        lifeStartedAt: actor.lifeStartedAt,
    }
}

export function clearFurnaceActivity(
    actor: GameCharacter,
    id?: string
): boolean {
    if (id !== undefined && activities.get(actor)?.id !== id) {
        return false
    }
    return activities.delete(actor)
}

export function snapshotFurnaceActivity(
    actor: GameCharacter
): CharacterControlSnapshot | undefined {
    const furnace = activities.get(actor)
    if (furnace === undefined || !actor.alive || !actor.connected) {
        return undefined
    }
    return { mode: 'action', targetId: furnace.id, waiting: 'action', furnace }
}

export function stillAttendingFurnace(
    attendance: FurnaceAttendance,
    site: WorldObjectDefinition,
    warehouse: boolean,
    navigation: NavigationService,
    now: number
): boolean {
    const { actor, position, deathSequence, lifeStartedAt } = attendance
    return (
        activities.get(actor)?.id === site.id &&
        actor.deathSequence === deathSequence &&
        actor.lifeStartedAt === lifeStartedAt &&
        (warehouse || actor.connected) &&
        actor.position.x === position.x &&
        actor.position.y === position.y &&
        workstationReachable(actor, site, navigation, now)
    )
}
