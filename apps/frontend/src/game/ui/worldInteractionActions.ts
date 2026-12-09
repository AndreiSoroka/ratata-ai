import {
    type CharacterSnapshot,
    DOOR_INTERACTION_RANGE,
    doorActionForState,
    doorApproachPoints,
    facesWallFixture,
    isStorageKind,
    type StorageKind,
    type Vector2,
    WORLD_OBJECT_INTERACTION_RANGE,
    type WorldObjectSnapshot,
    type WorldSnapshot,
} from '@my-game-ratata/contracts'

import { tGame, tLocalized } from '@/shared/lib/i18n'

import { nearestByKind, targetInteractionDistance } from './interactionTargets'
import type { InteractionAction } from './nearbyInteractionActions'

const doorLabels = {
    close: 'game.world.closeDoor',
    knock: 'game.world.knockDoor',
    open: 'game.world.openDoor',
} as const

export function worldInteractionTargets(snapshot: WorldSnapshot, player: CharacterSnapshot) {
    return (snapshot.adventure?.worldObjects ?? [])
        .filter(
            (object) => !isStorageKind(object.kind) && canTargetWorldObject(object, player.position)
        )
        .map((object) => ({
            key: `world:${object.id}`,
            name: tLocalized(object.nameMessage, object.name),
            position: object.position,
            bounds: object.wallMounted ? undefined : object.bounds,
            interactionAreas: object.interactionAreas,
            door: object.door,
            range: object.kind === 'door' ? DOOR_INTERACTION_RANGE : WORLD_OBJECT_INTERACTION_RANGE,
            actions: worldInteractionActions(
                { ...snapshot, adventure: { ...snapshot.adventure!, worldObjects: [object] } },
                player
            ),
        }))
}

export function worldInteractionActions(
    snapshot: WorldSnapshot,
    player: CharacterSnapshot,
    isVisible: (position: Vector2) => boolean = () => true
): InteractionAction[] {
    const distance = (target: WorldObjectSnapshot) =>
        targetInteractionDistance(player.position, {
            ...target,
            bounds: target.wallMounted ? undefined : target.bounds,
        })
    const objects = (snapshot.adventure?.worldObjects ?? [])
        .filter(({ oven, furnace }) => oven?.status !== 'working' && furnace?.status !== 'working')
        .filter(
            (
                target
            ): target is WorldObjectSnapshot & {
                kind: Exclude<WorldObjectSnapshot['kind'], StorageKind>
            } =>
                !isStorageKind(target.kind) &&
                canTargetWorldObject(target, player.position) &&
                (target.kind !== 'bell' || target.bell?.state === 'prepared') &&
                (target.kind === 'door'
                    ? target.door !== undefined &&
                      doorApproachPoints(target.bounds, target.door.state).some(
                          (point) =>
                              Math.hypot(
                                  point.x - player.position.x,
                                  point.y - player.position.y
                              ) <= DOOR_INTERACTION_RANGE && isVisible(point)
                      )
                    : distance(target) <= WORLD_OBJECT_INTERACTION_RANGE &&
                      isVisible(target.position))
        )
    const labels = {
        sign: tGame('game.world.read'),
        water: tGame('game.world.drink'),
        wall_torch: tGame('game.world.takeWallTorch'),
        bell: tGame('game.world.awaken'),
        quest_board: tGame('game.quests.readBoard'),
        furnace: tGame('game.world.furnaceOpen'),
        oven: tGame('game.world.ovenOpen'),
        mastery_stone: tGame('game.world.gainMasteryLevel'),
    }
    return nearestByKind(objects, (target) => target.kind, distance).map((target) => {
        if (target.kind === 'door') {
            const doorAction = doorActionForState(target.door!.state)
            return {
                id: `world:${target.id}`,
                label: tGame(doorLabels[doorAction]),
                command: { type: 'world_interact', objectId: target.id, doorAction },
            }
        }
        const label =
            target.masteryStone?.constellationId === 'fat_zombie' &&
            player.archetype === 'fat_zombie'
                ? tGame('game.world.openMasteryStar')
                : labels[target.kind]
        return {
            id: `world:${target.id}`,
            label:
                target.kind === 'quest_board' ||
                target.kind === 'wall_torch' ||
                target.kind === 'mastery_stone'
                    ? label
                    : `${label}: ${tLocalized(target.nameMessage, target.name)}`,
            command: { type: 'world_interact', objectId: target.id },
        }
    })
}

export function canTargetWorldObject(object: WorldObjectSnapshot, position: Vector2): boolean {
    return !object.depleted && (!object.wallMounted || facesWallFixture(object.position, position))
}
