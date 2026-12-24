import type {
    AdventureSnapshot,
    WorldSnapshot,
} from '@my-game-ratata/contracts'

import type { AdventureService } from './adventure'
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
import { createSnapshot, type NonOwnerSnapshots } from './queries'
import type { GameRoom } from './room'
import type { RoomLife } from './roomLife'
import { charactersInLocation } from './roomQueries'
import { snapshotPlayerSlimeMealChests } from './roomSlimeFeeding'
import { projectRoomCharacter } from './roomSnapshotCharacter'
import type { RoomSocial } from './roomSocial'
import { serverEpoch } from './serverEpoch'
import type { TheftService } from './theft'
import type { WorldLocations } from './worldLocations'
import { centerLocationId, type LocationState } from './worldLocations'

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
        nonOwnerSnapshots?: NonOwnerSnapshots
    ): WorldSnapshot => {
        const state = context()
        const snapshot = roomSnapshot(
            state,
            now,
            locationId,
            playerId,
            nonOwnerSnapshots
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
                Object.assign(snapshot, room.construction.view(observer, now))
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
    nonOwnerSnapshots?: NonOwnerSnapshots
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
    const snapshot = createSnapshot(
        charactersInLocation(context.characters, locationId).values(),
        location.inventory
            .snapshotItems()
            .map((item) => observeHerbItem(item, identified)),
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
        nonOwnerSnapshots
    )
    const portals = context.world.portals.snapshot(locationId, now)
    return {
        ...snapshot,
        serverEpoch: context.world.serverEpoch ?? serverEpoch,
        magicEffects: observedMagic(context, locationId, now, snapshot),
        graves: (context.life?.graves(locationId) ?? []).map((grave) =>
            observeGraveCombat(grave, combatView)
        ),
        characters: snapshot.characters.map((character) =>
            projectRoomCharacter(context, character, combatView, playerId)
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
                      now
                  ),
                  party: context.parties.snapshot(playerId),
                  ...(observer === undefined || context.social === undefined
                      ? {}
                      : { social: context.social.snapshot(observer, now) }),
              }),
    }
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
    now: number
): AdventureSnapshot {
    const adventure = context.adventure.snapshot(
        playerId,
        locationId,
        observer,
        now
    )
    if (adventure.dialogue?.kind !== 'quest_board') {
        return adventure
    }
    const objectId = adventure.dialogue.npcId
    if (
        observer?.locationId !== locationId ||
        context.social === undefined ||
        !context.adventure.canReadQuestBoard(
            observer,
            objectId,
            navigation,
            now
        )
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
