import type {
    AdventureSnapshot,
    SetViewportClientMessage,
    WorldSnapshot,
} from '@my-game-ratata/contracts'

import type { AdventureService } from './adventure'
import type { AdventureBroadcast } from './adventureViews'
import type { GameCharacter } from './character'
import { observeGraveCombat } from './combatObservation'
import { dungeonDoorCryForObserver } from './dungeonDoorCry'
import { dungeonPassageDraftLevel } from './dungeonDraft'
import { heardFootsteps } from './hearing'
import { knowsHerbalism } from './herbalism'
import { observeHerbItem } from './herbObservation'
import type { NavigationService } from './navigation'
import type { PartyService } from './parties'
import { snapshotProfessionAction } from './professionAction'
import { createSnapshot } from './queries'
import type { GameRoom } from './room'
import type { RoomLife } from './roomLife'
import { snapshotPlayerSlimeMealChests } from './roomSlimeFeeding'
import { projectRoomCharacter } from './roomSnapshotCharacter'
import type { RoomSocial } from './roomSocial'
import { serverEpoch } from './serverEpoch'
import { locationInputs, type SnapshotBroadcast } from './snapshotBroadcast'
import type { TheftService } from './theft'
import { projectViewport } from './viewportProjection'
import type { WorldLocations } from './worldLocations'
import { centerLocationId, type LocationState } from './worldLocations'

export type { SnapshotBroadcast } from './snapshotBroadcast'

export interface SnapshotContext {
    social?: RoomSocial
    adventure: AdventureService
    characters: Map<string, GameCharacter>
    parties: PartyService
    theft: TheftService
    tick: number
    world: WorldLocations
    life?: RoomLife
    debugWorld?: boolean
    magicEffects?: GameRoom['magicEffectsFor']
}

export function createRoomSnapshotter(
    context: () => SnapshotContext,
    room: GameRoom
) {
    return (
        now = room.gameplayNow(),
        locationId = centerLocationId,
        playerId?: string,
        broadcast?: SnapshotBroadcast,
        viewport?: SetViewportClientMessage
    ): WorldSnapshot => {
        const state = context()
        const snapshot = roomSnapshot(
            state,
            now,
            locationId,
            playerId,
            broadcast,
            viewport
        )
        snapshot.realTime = room.realNow()
        const observer =
            playerId === undefined ? undefined : state.characters.get(playerId)
        if (observer !== undefined) {
            snapshot.automation = room.scenarios.snapshot(observer, now)
            if (observer.locationId === locationId) {
                snapshot.cartography = room.cartography.view(
                    observer,
                    now,
                    snapshot.automation.markers
                )
                const local = broadcast?.locations.get(locationId)
                Object.assign(
                    snapshot,
                    room.construction.view(observer, now, local)
                )
                const work = snapshotProfessionAction(observer, now)
                if (work !== undefined) {
                    snapshot.professionAction = work
                }
                const footsteps = heardFootsteps(room, observer, now)
                if (footsteps.length > 0) {
                    snapshot.heardFootsteps = footsteps
                }
            }
        }
        return snapshot
    }
}

export function roomSnapshot(
    context: SnapshotContext,
    now: number,
    locationId: string,
    playerId?: string,
    broadcast?: SnapshotBroadcast,
    viewport?: SetViewportClientMessage
): WorldSnapshot {
    const location = context.world.get(locationId)
    const observer =
        playerId === undefined ? undefined : context.characters.get(playerId)
    const combatView = {
        observer,
        getCharacter: (id: string) => context.characters.get(id),
        navigation: location.navigation,
        now,
    }
    const identified = observer !== undefined && knowsHerbalism(observer)
    const local = locationInputs(context, locationId, location, broadcast)
    const snapshot = createSnapshot(
        local.actors.values(),
        local.items.map((item) => observeHerbItem(item, identified)),
        snapshotPlayerSlimeMealChests(
            context.debugWorld,
            observer,
            location,
            context.life,
            now
        ),
        context.tick,
        now,
        location.navigation,
        playerId,
        broadcast?.characters
    )
    const portals = context.world.portals.snapshot(locationId, now)
    const world: WorldSnapshot = {
        ...snapshot,
        serverEpoch: context.world.serverEpoch ?? serverEpoch,
        magicEffects: observedMagic(context, locationId, now, snapshot),
        graves: (context.life?.graves(locationId) ?? []).map((grave) =>
            observeGraveCombat(grave, combatView)
        ),
        location: location.description,
        ...(portals.length === 0 ? {} : { portals }),
        ...dungeonView(location, observer, now),
        ...dungeonDoorCryForObserver(
            context.world,
            context.characters.values(),
            location,
            observer
        ),
        ...(playerId === undefined
            ? {}
            : {
                  chest: location.inventory.containers.snapshot(observer, now),
                  adventure: adventureForObserver(
                      context,
                      locationId,
                      playerId,
                      observer,
                      location.navigation,
                      now,
                      local.adventure
                  ),
                  party: context.parties.snapshot(playerId),
                  ...(observer === undefined || context.social === undefined
                      ? {}
                      : { social: context.social.snapshot(observer, now) }),
              }),
    }
    return projectViewport(world, viewport, playerId, (character) =>
        projectRoomCharacter(context, character, combatView, playerId)
    )
}

function observedMagic(
    context: SnapshotContext,
    locationId: string,
    now: number,
    snapshot: WorldSnapshot
) {
    return (
        context.magicEffects?.(locationId, now, (actor) =>
            snapshot.characters.some((visible) => visible.id === actor.id)
        ) ?? []
    )
}

function adventureForObserver(
    context: SnapshotContext,
    locationId: string,
    playerId: string,
    observer: GameCharacter | undefined,
    navigation: NavigationService,
    now: number,
    broadcast?: AdventureBroadcast
): AdventureSnapshot {
    const service = context.adventure
    const adventure = service.snapshot(
        playerId,
        locationId,
        observer,
        now,
        broadcast
    )
    if (adventure.dialogue?.kind !== 'quest_board') {
        return adventure
    }
    const objectId = adventure.dialogue.npcId
    if (
        observer?.locationId !== locationId ||
        context.social === undefined ||
        !service.canReadQuestBoard(observer, objectId, navigation, now)
    ) {
        return { ...adventure, dialogue: null }
    }
    return {
        ...adventure,
        questBoard: {
            objectId,
            entries: context.social.questBoardEntries(observer, now),
        },
    }
}

function dungeonView(
    location: LocationState,
    observer: GameCharacter | undefined,
    now: number
): Pick<
    WorldSnapshot,
    'dungeonReveals' | 'dungeonDraft' | 'dungeonDraftLevel' | 'dungeonRubble'
> {
    const { secrets, collapses, spikes } = location
    const dungeonReveals = [
        ...(secrets?.snapshot ?? []),
        ...(collapses?.map(({ reveal }) => reveal) ?? []),
        ...(spikes?.map(({ reveal }) => reveal) ?? []),
    ].filter((reveal) => reveal !== undefined)
    return {
        ...(dungeonReveals.length === 0 ? {} : { dungeonReveals }),
        ...dungeonSounds(location, observer, now),
    }
}

function dungeonSounds(
    { description, navigation, secrets, collapses = [] }: LocationState,
    observer: GameCharacter | undefined,
    now: number
): Pick<WorldSnapshot, 'dungeonDraft' | 'dungeonDraftLevel' | 'dungeonRubble'> {
    if (
        description.biome !== 'dungeon' ||
        !isDraftListener(description.id, observer, now)
    ) {
        return {}
    }
    const draftLevel = Math.max(
        dungeonPassageDraftLevel(navigation.grid, observer.position),
        secrets?.draftAt(observer.position) ?? 0,
        ...collapses.map((collapse) => collapse.draftAt(observer.position))
    )
    const hearsRubble = collapses.some((collapse) =>
        collapse.rubbleAt(observer.position)
    )
    return {
        ...(draftLevel > 0
            ? { dungeonDraft: true, dungeonDraftLevel: draftLevel }
            : {}),
        ...(hearsRubble ? { dungeonRubble: true } : {}),
    }
}

function isDraftListener(
    locationId: string,
    observer: GameCharacter | undefined,
    now: number
): observer is GameCharacter {
    return (
        observer?.locationId === locationId &&
        observer.alive &&
        observer.connected &&
        !observer.tags.has('offline') &&
        observer.movement.dashUntil <= now &&
        observer.combat.lunge === undefined
    )
}
