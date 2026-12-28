import {
    type FurnaceSnapshot,
    type LocalizedMessage,
    type OvenSnapshot,
    wallFixtureApproach,
    type WorldObjectSnapshot,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import type { NavigationService } from './navigation'
import { snapshotDoor } from './plotDoors'
import type { WorldObjectDefinition } from './worldObjectData'
import { worldObjectCenter } from './worldObjectGeometry'
import { isWallFixture } from './worldObjectReach'

export interface WorldObjectView {
    viewer: GameCharacter | undefined
    furnaceStatus: (id: string) => FurnaceSnapshot
    ovenStatus: (id: string, viewer: GameCharacter | undefined) => OvenSnapshot
    broadcast: { worldObjects?: WorldObjectSnapshot[] } | undefined
}

/** Detached, observer-independent state for one location and simulation step. */
export function commonWorldObject(
    object: WorldObjectDefinition,
    navigation: NavigationService | undefined,
    depleted: boolean,
    bell: Pick<WorldObjectSnapshot, 'bell'>,
    furnaceStatus: WorldObjectView['furnaceStatus'] | undefined
): WorldObjectSnapshot {
    return {
        id: object.id,
        kind: object.kind,
        ...(object.nameMessage === undefined
            ? { name: object.name }
            : { nameMessage: copyName(object.nameMessage) }),
        bounds: { ...object.bounds },
        ...(object.interactionAreas === undefined
            ? {}
            : {
                  interactionAreas: object.interactionAreas.map((area) => ({
                      ...area,
                  })),
              }),
        ...(isWallFixture(object)
            ? {
                  wallMounted: true as const,
                  position: wallFixtureApproach(object.bounds),
              }
            : { position: worldObjectCenter(object.bounds) }),
        depleted,
        ...snapshotDoor(object, navigation),
        ...bell,
        ...(object.kind === 'furnace'
            ? {
                  furnace: furnaceStatus?.(object.id) ?? {
                      status: 'idle' as const,
                  },
              }
            : {}),
        ...(object.masteryStone === undefined
            ? {}
            : { masteryStone: { ...object.masteryStone } }),
    }
}

function copyName(message: LocalizedMessage): LocalizedMessage {
    return message.params === undefined &&
        message.messageParams === undefined &&
        message.following === undefined
        ? { ...message }
        : structuredClone(message)
}

/** Oven permissions and cooking skill, keys, deeds and the interior check are private. */
export function projectWorldObjects(
    objects: WorldObjectSnapshot[],
    navigation: NavigationService | undefined,
    { viewer, ovenStatus }: WorldObjectView
): WorldObjectSnapshot[] {
    return objects.map((object) => {
        if (object.kind === 'oven') {
            return { ...object, oven: ovenStatus(object.id, viewer) }
        }
        if (object.door?.lock !== undefined) {
            const door = { id: object.id, doorState: object.door.state }
            return { ...object, ...snapshotDoor(door, navigation, viewer) }
        }
        return object
    })
}
