import type {
    AdventureResourceNode,
    AgentDecision,
    Vector2,
    WorldObjectBounds,
    WorldObjectSnapshot,
    WorldSnapshot,
} from '@my-game-ratata/contracts'
import {
    CHEST_INTERACTION_RANGE,
    containerBounds,
    DOOR_INTERACTION_RANGE,
    doorActionForState,
    doorApproachPoints,
    FARM_INTERACTION_RANGE,
    HERB_ITEM_IDS,
    interactionApproachPoints,
    ITEM_DEFINITIONS,
    worldSignMessages,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from '../game/character'
import { distance } from '../game/math'
import type { NavigationService } from '../game/navigation'
import type { NpcAiTarget } from './observationTypes'

interface EnvironmentTarget extends Omit<
    NpcAiTarget,
    'key' | 'distance' | 'commands'
> {
    command?: AgentDecision
    additionalCommands?: AgentDecision[]
}
type Approach = (areas: readonly WorldObjectBounds[]) => Vector2 | undefined

export function environmentTargets(
    snapshot: WorldSnapshot,
    actor: GameCharacter,
    navigation: NavigationService,
    visible: (point: Vector2) => boolean
): NpcAiTarget[] {
    const approach: Approach = (areas) =>
        interactionApproachPoints(actor.position, areas, 8).find(
            (point) =>
                !navigation.isSolidTile(navigation.worldToTile(point)) &&
                visible(point)
        )
    return [
        ...itemTargets(snapshot),
        ...chestTargets(snapshot, approach),
        ...worldTargets(snapshot, actor, visible, approach),
        ...resourceTargets(snapshot, actor.locationId, approach),
        ...farmTargets(snapshot, actor.locationId),
    ].flatMap(({ command, additionalCommands, ...target }) => {
        if (!visible(target.position)) {
            return []
        }
        const range = distance(actor.position, target.position)
        return [
            {
                ...target,
                key: `${target.kind}:${target.id}`,
                position: { ...target.position },
                distance: range,
                commands: [
                    {
                        type: 'move_to' as const,
                        target: { ...target.position },
                    },
                    ...(command !== undefined &&
                    target.kind !== 'cart' &&
                    range <= target.interactionRange
                        ? [command, ...(additionalCommands ?? [])]
                        : []),
                ],
            },
        ]
    })
}

function itemTargets(snapshot: WorldSnapshot): EnvironmentTarget[] {
    return snapshot.items.map((item) => ({
        kind: 'item',
        id: item.id,
        name: item.itemId,
        position: item.position,
        interactionRange: 24,
        command: { type: 'pickup_item', worldItemId: item.id },
        details: { itemId: item.itemId, quantity: item.quantity ?? 1 },
    }))
}

function chestTargets(
    snapshot: WorldSnapshot,
    approach: Approach
): EnvironmentTarget[] {
    return snapshot.chests.flatMap((chest) => {
        const point =
            chest.kind === 'cart'
                ? chest.position
                : approach([chest.bounds ?? containerBounds(chest.position)])
        return point === undefined
            ? []
            : [
                  {
                      kind: chest.kind === 'cart' ? 'cart' : 'chest',
                      id: chest.id,
                      name:
                          chest.title ??
                          (chest.kind === 'cart' ? 'Тележка' : 'Сундук'),
                      position: point,
                      interactionRange: CHEST_INTERACTION_RANGE,
                      command: { type: 'open_chest', chestId: chest.id },
                      details: {
                          kind: chest.kind ?? 'chest',
                          state: chest.state,
                          ...(chest.kind === 'cart'
                              ? { carrierId: chest.carrierId ?? null }
                              : {}),
                      },
                  },
              ]
    })
}

function worldTargets(
    snapshot: WorldSnapshot,
    actor: GameCharacter,
    visible: (point: Vector2) => boolean,
    approach: Approach
): EnvironmentTarget[] {
    return (snapshot.adventure?.worldObjects ?? []).flatMap((object) => {
        const door = object.door?.state
        const point =
            door === undefined
                ? approach(object.interactionAreas ?? [object.bounds])
                : doorApproachPoints(object.bounds, door)
                      .filter(visible)
                      .sort(
                          (a, b) =>
                              distance(actor.position, a) -
                              distance(actor.position, b)
                      )[0]
        return point === undefined
            ? []
            : [
                  {
                      kind: 'world',
                      id: object.id,
                      name: worldObjectObservationName(object),
                      position: point,
                      interactionRange:
                          door === undefined ? 48 : DOOR_INTERACTION_RANGE,
                      command: {
                          type: 'world_interact',
                          objectId: object.id,
                          ...(door === undefined
                              ? {}
                              : { doorAction: doorActionForState(door) }),
                      },
                      details: {
                          kind: object.kind,
                          depleted: object.depleted,
                          ...(door === undefined ? {} : { state: door }),
                      },
                  },
              ]
    })
}

function worldObjectObservationName(object: WorldObjectSnapshot): string {
    return (
        object.name ??
        worldSignMessages[object.nameMessage?.key ?? '']?.[0] ??
        object.id
    )
}

function resourceTargets(
    snapshot: WorldSnapshot,
    locationId: string,
    approach: Approach
): EnvironmentTarget[] {
    return (snapshot.adventure?.resourceNodes ?? []).flatMap((resource) => {
        if (
            resource.locationId !== locationId ||
            resource.phase === 'removed'
        ) {
            return []
        }
        const bounds = resource.collisionBounds ?? resource.bounds
        const point =
            bounds === undefined ? resource.position : approach([bounds])
        return point === undefined
            ? []
            : [
                  {
                      kind: 'resource',
                      id: resource.id,
                      name:
                          resource.kind === 'herbs'
                              ? ITEM_DEFINITIONS[
                                    resource.herbKind === undefined
                                        ? 'unknown_herb'
                                        : HERB_ITEM_IDS[resource.herbKind]
                                ].name
                              : resource.kind,
                      position: point,
                      interactionRange: 48,
                      command: { type: 'gather', nodeId: resource.id },
                      additionalCommands: appleCommands(resource),
                      details: {
                          kind: resource.kind,
                          ...(resource.appleHarvest === undefined
                              ? {}
                              : { appleHarvest: resource.appleHarvest }),
                          ...(resource.herbKind === undefined
                              ? {}
                              : { herbKind: resource.herbKind }),
                          phase: resource.phase,
                          remaining: resource.remaining,
                      },
                  },
              ]
    })
}

function appleCommands(resource: AdventureResourceNode): AgentDecision[] {
    return (resource.appleHarvest?.quantity ?? 0) > 0
        ? [{ type: 'gather', nodeId: resource.id, operation: 'pick_apples' }]
        : []
}

function farmTargets(
    snapshot: WorldSnapshot,
    locationId: string
): EnvironmentTarget[] {
    return (snapshot.adventure?.farmPlots ?? [])
        .filter((plot) => plot.locationId === locationId)
        .map((plot) => ({
            kind: 'farm',
            id: plot.id,
            name: plot.name,
            position: plot.position,
            interactionRange: FARM_INTERACTION_RANGE,
            ...(plot.phase === 'growing' || plot.sowingUntil !== undefined
                ? {}
                : {
                      command: {
                          type: 'farm_action' as const,
                          plotId: plot.id,
                          action:
                              plot.phase === 'overgrown'
                                  ? 'restore'
                                  : plot.phase === 'ripe'
                                    ? 'harvest'
                                    : 'sow',
                      },
                  }),
            details: {
                phase: plot.phase,
                crop: plot.crop,
                ...(plot.sowingUntil === undefined
                    ? {}
                    : { sowingUntil: plot.sowingUntil }),
            },
        }))
}
