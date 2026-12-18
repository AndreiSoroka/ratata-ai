import type {
    CharacterSnapshot,
    ClientMessage,
    Vector2,
    WorldObjectBounds,
    WorldObjectSnapshot,
    WorldSnapshot,
} from '@my-game-ratata/contracts'
import {
    COMPANION_REQUEST_RANGE,
    doorApproachPoints,
    FARM_INTERACTION_RANGE,
    interactionApproachPoints,
    PORTAL_INTERACTION_TILES,
    THEFT_RULES,
} from '@my-game-ratata/contracts'

import { itemStackLabel } from '@/entities/items'
import { characterName, portalName, tGame, tLocalized } from '@/shared/lib/i18n'

import type { TargetHighlight } from '../runtime/interactionTargetViews'
import { ashCharacterActions } from './ashActions'
import { nearbyCartographyTargets } from './cartographyActions'
import { chestTargets } from './chestActions'
import { relation } from './combatTargeting'
import { graveTargets } from './graveInteractions'
import { facingInteractionTarget, interactionDistance } from './interactionTargets'
import { justiceActions } from './justiceActions'
import type { NearbyAction } from './nearbyActions'
import {
    characterActions,
    civicServiceActions,
    followActions,
    hostilityActions,
    partyActions,
    socialActions,
} from './nearbyCharacterActions'
import { farmAction, pickupActions, resourceActions } from './nearbyMaterialActions'
import { nearbyPlotActions } from './plotActions'
import { canSelectFallen, revivalChoice } from './revival'
import { theftActions } from './theftActions'
import { worldInteractionTargets } from './worldInteractionActions'

export interface InteractionAction extends NearbyAction {
    command: ClientMessage
}
export interface InteractionTarget extends TargetHighlight {
    name: string
    actions: InteractionAction[]
}
interface TargetCandidate extends InteractionTarget {
    range: number
    door?: WorldObjectSnapshot['door']
    speechReachable?: boolean
}
type InteractionVisibility = (
    position: Vector2,
    bounds?: WorldObjectBounds,
    range?: number
) => boolean
type CanSelectTarget = (key: string) => boolean

export function nearbyInteractionTarget(
    snapshot: WorldSnapshot,
    player: CharacterSnapshot,
    characters: CharacterSnapshot[],
    isPositionVisible: InteractionVisibility = () => true,
    targetKey?: string,
    ignoreFacing = false,
    canSelectTarget?: CanSelectTarget
): InteractionTarget | undefined {
    if (!player.alive || player.tags.includes('offline')) return undefined
    const candidates = [
        ...characterTargets(snapshot, player, characters, targetKey),
        ...nearbyCartographyTargets(snapshot, player),
        ...nearbyPlotActions(snapshot, player),
        ...portalTargets(snapshot, player),
        ...graveTargets(snapshot, player),
        ...worldInteractionTargets(snapshot, player),
        ...resourceTargets(snapshot, player),
        ...farmTargets(snapshot, player),
        ...chestTargets(snapshot, player),
        ...itemTargets(snapshot, player),
    ]
    return facingInteractionTarget(
        candidates
            .filter((candidate) => targetKey === undefined || candidate.key === targetKey)
            .flatMap(
                (candidate) =>
                    availableTarget(candidate, player, isPositionVisible, canSelectTarget) ?? []
            ),
        player,
        targetKey,
        ignoreFacing
    )
}

export function nearbyCharacterInteractionTargets(
    snapshot: WorldSnapshot,
    player: CharacterSnapshot,
    characters: CharacterSnapshot[],
    isPositionVisible: InteractionVisibility = () => true,
    canSelectTarget?: CanSelectTarget
): InteractionTarget[] {
    if (!player.alive || player.tags.includes('offline')) return []
    return characterTargets(snapshot, player, characters)
        .flatMap(
            (candidate) =>
                availableTarget(candidate, player, isPositionVisible, canSelectTarget) ?? []
        )
        .filter((candidate) => candidate.actions.some((action) => !action.disabled))
}

function availableTarget(
    candidate: TargetCandidate,
    player: CharacterSnapshot,
    visible: InteractionVisibility,
    canSelectTarget?: CanSelectTarget
): TargetCandidate | undefined {
    if (
        (candidate.actions.length === 0 && !candidate.key.startsWith('grave:')) ||
        canSelectTarget?.(candidate.key) === false
    )
        return
    if (targetVisible(candidate, player.position, visible)) return candidate
    if (!candidate.speechReachable) return
    const actions = candidate.actions.filter(
        ({ command }) =>
            command.type === 'whisper_open' ||
            command.type === 'quest_inquire' ||
            (command.type === 'interact' &&
                (command.service === undefined ||
                    command.service === 'city_affairs' ||
                    command.service === 'worker_requests'))
    )
    return actions.length ? { ...candidate, actions } : undefined
}

function portalTargets(snapshot: WorldSnapshot, player: CharacterSnapshot): TargetCandidate[] {
    if (
        player.abilities?.rootedUntil ||
        player.abilities?.magicChannel ||
        player.abilities?.casting ||
        player.cooldowns.stunMsLeft > 0
    )
        return []
    const range = (snapshot.location?.map.tileWidth ?? 16) * PORTAL_INTERACTION_TILES
    return (snapshot.portals ?? [])
        .filter(
            (portal) =>
                portal.expiresAt > snapshot.serverTime &&
                (snapshot.location === undefined || portal.locationId === snapshot.location.id) &&
                interactionDistance(player, portal) <= range
        )
        .map((portal) => ({
            key: `portal:${portal.id}`,
            name: portalName(portal),
            position: portal.position,
            range,
            actions: [
                {
                    id: 'use-portal',
                    label: tGame('game.world.enter'),
                    command: { type: 'use_portal', endpointId: portal.id },
                },
            ],
        }))
}
function targetVisible(
    target: TargetCandidate,
    from: Vector2,
    visible: InteractionVisibility
): boolean {
    if (target.door && target.bounds) {
        return doorApproachPoints(target.bounds, target.door.state, target.door.plot).some(
            (point) => visible(point, undefined, target.range)
        )
    }
    if (!target.interactionAreas) return visible(target.position, target.bounds, target.range)
    return interactionApproachPoints(from, target.interactionAreas).some(
        (point) =>
            Math.hypot(point.x - from.x, point.y - from.y) <= target.range &&
            visible(point, undefined, target.range)
    )
}
function characterTargets(
    snapshot: WorldSnapshot,
    player: CharacterSnapshot,
    characters: CharacterSnapshot[],
    targetKey?: string
): TargetCandidate[] {
    return characters
        .filter(
            (character) =>
                character.id !== player.id &&
                !character.tags.includes('offline') &&
                (character.alive || canSelectFallen(character, player))
        )
        .map((character) => {
            const one = [character]
            const target = {
                key: `character:${character.id}`,
                kind: 'character' as const,
                relationship: relation(character, player),
                name: characterName(character.id, character.nickname),
                position: character.position,
            }
            if (!character.alive) {
                const { inReach, radius, action } = revivalChoice(player, character)
                return { ...target, fallen: true, range: radius, actions: inReach ? [action] : [] }
            }
            return {
                ...target,
                speechReachable: character.interactions?.speechReachable === true,
                range: Math.max(
                    COMPANION_REQUEST_RANGE,
                    THEFT_RULES.reportRange,
                    THEFT_RULES.absolutionRange
                ),
                actions: [
                    ...(snapshot.social?.quests ?? [])
                        .filter((quest) => quest.status === 'active')
                        .flatMap((quest) =>
                            quest.objectives.flatMap((objective, objectiveIndex) =>
                                objective.kind === 'inspect' &&
                                objective.targetId === character.id &&
                                interactionDistance(player, character) <= 48 &&
                                (quest.progress[objectiveIndex] ?? 0) === 0
                                    ? [
                                          {
                                              id: `quest-inquire:${quest.instanceId}:${objectiveIndex}`,
                                              label: tGame('game.world.askAboutQuest', {
                                                  quest: tLocalized(
                                                      quest.titleMessage,
                                                      quest.title
                                                  ),
                                              }),
                                              command: {
                                                  type: 'quest_inquire' as const,
                                                  instanceId: quest.instanceId,
                                                  objectiveIndex,
                                              },
                                          },
                                      ]
                                    : []
                            )
                        ),
                    ...justiceActions(snapshot, player, one),
                    ...characterActions(character, player),
                    ...civicServiceActions(character, player),
                    ...ashCharacterActions(player, character),
                    ...socialActions(one, player),
                    ...theftActions(snapshot, player, one),
                    ...partyActions(one, player, snapshot.party),
                    ...followActions(one, player),
                    ...(targetKey === `character:${character.id}`
                        ? hostilityActions(character, player)
                        : []),
                ],
            }
        })
}
function resourceTargets(snapshot: WorldSnapshot, player: CharacterSnapshot): TargetCandidate[] {
    return (snapshot.adventure?.resourceNodes ?? []).map((node) => {
        const actions = resourceActions(
            { ...snapshot, adventure: { ...snapshot.adventure!, resourceNodes: [node] } },
            player
        )
        return {
            key: `resource:${node.id}`,
            name: node.appleHarvest ? tGame('game.world.appleTree') : (actions[0]?.label ?? ''),
            position: node.position,
            ...(node.bounds === undefined ? {} : { bounds: node.bounds }),
            range: 48,
            actions,
        }
    })
}
function farmTargets(snapshot: WorldSnapshot, player: CharacterSnapshot): TargetCandidate[] {
    return (snapshot.adventure?.farmPlots ?? [])
        .filter((plot) => interactionDistance(player, plot) <= FARM_INTERACTION_RANGE)
        .map((plot) => ({
            key: `farm:${plot.id}`,
            name: tGame('game.world.wheatPlot'),
            position: plot.position,
            range: FARM_INTERACTION_RANGE,
            actions: [farmAction(plot, player, snapshot.serverTime)],
        }))
}
function itemTargets(snapshot: WorldSnapshot, player: CharacterSnapshot): TargetCandidate[] {
    return snapshot.items.map((item) => ({
        key: `item:${item.id}`,
        name: itemStackLabel(item),
        position: item.position,
        range: 24,
        actions: pickupActions({ ...snapshot, items: [item] }, player),
    }))
}
