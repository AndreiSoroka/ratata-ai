import {
    authoredPhrase,
    CENTER_LOCATION_ID,
    type GameEventPayload,
    type Vector2,
    WORLD_LOCATION_DEFINITIONS,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { CityPortals, type PortalPassage } from './cityPortals'
import type { CorpseWallet } from './corpseWallet'
import type { DungeonCollapseDefinition } from './dungeonCollapseData'
import { validateDungeonLinks } from './dungeonLinks'
import type { NavigationService } from './navigation'
import { npcModelRole } from './npcRoster'
import { withinSpringSlimeRange } from './pursuitDungeon'
import { returnFromPursuit } from './pursuitState'
import {
    canPursuitTravel,
    recordPursuitEntry,
    recordPursuitPortalEntry,
} from './pursuitTravel'
import { edgeExitDirection, surfaceArrival } from './regionalNavigation'
import { parkCart } from './worldCart'
import { transferSurfaceCart } from './worldCartTravel'
import {
    canEnterPortal,
    dungeonFallLedge,
    dungeonStairLanding,
    forbiddenCityEntry,
    type ObserveStairCrossing,
    recordDungeonStairArrival,
} from './worldDungeonTravel'
import { createLocationState, type LocationState } from './worldLocationState'
import { resolveDungeonFall, transferCharacter } from './worldLocationTransfer'
export type { LocationState } from './worldLocationState'
import type { WildlifePopulations } from './wildlifePopulations'
import type { WorldMaps } from './worldMaps'
import {
    type DungeonPassageCrossing,
    dungeonPassageCrossing,
    nextLocationToward,
    type PassageMovement,
    stairCrossingPoint,
    stopForPassage,
} from './worldPassages'

export const centerLocationId = CENTER_LOCATION_ID
export type TravelNotice = ReturnType<typeof authoredPhrase>

export class WorldLocations {
    public wildlife?: WildlifePopulations
    public readonly serverEpoch: string | undefined
    public readonly locations = new Map<string, LocationState>()
    public readonly portals = new CityPortals(this.locations)
    private readonly blockedEdges = new Map<string, string>()

    public constructor(
        center: NavigationService,
        wallet?: CorpseWallet,
        private readonly maps?: WorldMaps,
        realNow = Date.now
    ) {
        this.serverEpoch = maps?.epoch
        for (const definition of [
            ...(maps?.surfaceLocations ?? WORLD_LOCATION_DEFINITIONS),
            ...(maps?.dungeons ?? []),
        ]) {
            this.locations.set(
                definition.id,
                createLocationState(definition, center, wallet, maps, realNow)
            )
        }
        if (maps !== undefined && maps.dungeons.length > 0) {
            validateDungeonLinks(this.locations)
        }
    }

    public readonly nextLocationToward = (from: string, to: string) =>
        nextLocationToward(
            from,
            to,
            (id) => this.locations.get(id)?.navigation.grid.dungeonPassages,
            (id) => this.locations.has(id)
        )

    public readonly scoutingLocationId = (locationId: string) =>
        this.locations.get(locationId)?.description.dungeonId ?? locationId

    public get(id = centerLocationId): LocationState {
        const location = this.locations.get(id)
        if (location === undefined) {
            throw new Error(`Unknown location: ${id}`)
        }
        return location
    }

    public mapAsset(epoch: string, locationId: string) {
        return this.maps?.asset(epoch, locationId)
    }

    public closeChestViews(actorId: string): void {
        for (const location of this.locations.values()) {
            location.inventory.containers.close(actorId)
        }
    }

    public updateChestViews(
        characters: ReadonlyMap<string, GameCharacter>,
        now: number
    ): void {
        for (const location of this.locations.values()) {
            location.inventory.containers.update(characters, now)
        }
    }

    private adjacentLocation(
        current: LocationState,
        direction: Vector2
    ): LocationState | undefined {
        const { column, row } = current.description
        const surfaces =
            this.maps?.surfaceLocations ?? WORLD_LOCATION_DEFINITIONS
        const next = surfaces.find(
            (map) =>
                map.column === column + direction.x &&
                map.row === row + direction.y
        )
        return next === undefined ? undefined : this.locations.get(next.id)
    }

    public travel(
        character: GameCharacter,
        intent: Vector2,
        now = Date.now(),
        movement?: PassageMovement,
        observeStairCrossing?: ObserveStairCrossing
    ): TravelNotice | undefined {
        const current = this.get(character.locationId)
        const crossing = dungeonPassageCrossing(
            current.navigation,
            movement,
            character.position,
            intent
        )
        if (crossing !== undefined) {
            return this.useDungeonPassage(
                character,
                crossing,
                current,
                now,
                observeStairCrossing
            )
        }
        return current.description.biome === 'dungeon'
            ? undefined
            : this.travelSurface(character, intent, current, now)
    }

    public fallThrough(
        actor: GameCharacter,
        {
            destination,
            destinationLocationId,
            position,
        }: DungeonCollapseDefinition,
        amount: number,
        now: number
    ): GameEventPayload[] {
        const next = this.get(destinationLocationId)
        const allowed = withinSpringSlimeRange(actor, next.description)
        const landing = allowed ? next : this.get(actor.locationId)
        const point = allowed
            ? destination
            : dungeonFallLedge(actor.position, position, landing.navigation)
        return resolveDungeonFall(actor, amount, now, () =>
            point === undefined
                ? undefined
                : this.transfer(actor, landing, point, now)
        )
    }

    private travelSurface(
        character: GameCharacter,
        intent: Vector2,
        current: LocationState,
        now: number
    ) {
        const direction =
            npcModelRole(character.id) === 'city_coordinator'
                ? undefined
                : edgeExitDirection(
                      character.position,
                      intent,
                      current.navigation
                  )
        if (direction === undefined) {
            this.blockedEdges.delete(character.id)
            return undefined
        }
        const next = this.adjacentLocation(current, direction)
        if (next === undefined || forbiddenCityEntry(character, next)) {
            returnFromPursuit(character)
            const edge = `${character.locationId}:${String(direction.x)}:${String(direction.y)}`
            if (this.blockedEdges.get(character.id) === edge) {
                return undefined
            }
            this.blockedEdges.set(character.id, edge)
            return authoredPhrase(
                next === undefined
                    ? 'world.dragonBoundary'
                    : 'world.cityEntryDenied'
            )
        }
        const position = surfaceArrival(
            character.position,
            direction,
            current.navigation,
            next.navigation
        )
        if (
            position === undefined ||
            !this.canTravel(character, next.description.id, now) ||
            !transferSurfaceCart(character, current, next, direction, position)
        ) {
            return undefined
        }
        const notice = this.transfer(character, next, position, now)
        recordPursuitEntry(character, now)
        return notice
    }

    private canTravel(character: GameCharacter, to: string, now: number) {
        if (character.archetype === 'hare') {
            return false
        }
        return canPursuitTravel(character, to, now, (home) =>
            this.nextLocationToward(character.locationId, home)
        )
    }

    private useDungeonPassage(
        character: GameCharacter,
        { passage, step, fraction }: DungeonPassageCrossing,
        current: LocationState,
        now: number,
        observeStairCrossing?: ObserveStairCrossing
    ): TravelNotice | undefined {
        const next = this.locations.get(passage.destinationLocationId)
        if (next === undefined) {
            return undefined
        }
        const landing = dungeonStairLanding(
            character,
            passage,
            current,
            next,
            now,
            () => this.canTravel(character, next.description.id, now)
        )
        if (landing === undefined) {
            return undefined
        }
        observeStairCrossing?.(
            passage,
            stairCrossingPoint(step, fraction),
            next.description
        )
        stopForPassage(character)
        const notice = this.transfer(character, next, landing, now)
        recordDungeonStairArrival(character, now)
        return notice
    }

    public usePortal(
        character: GameCharacter,
        endpointId: string,
        now: number,
        onPassage: (passage: PortalPassage) => void
    ): TravelNotice | undefined {
        const { locationId } = character
        const passage = this.portals.passage(endpointId, locationId, now)
        if (
            passage === undefined ||
            !this.portals.reachable(character, passage)
        ) {
            return undefined
        }
        const next = this.get(passage.destination.locationId)
        if (!canEnterPortal(character, next, now)) {
            return undefined
        }
        parkCart(character)
        onPassage(passage)
        stopForPassage(character)
        const notice = this.transfer(
            character,
            next,
            passage.destination.position,
            now
        )
        this.portals.recordCrossing(character, passage)
        recordPursuitPortalEntry(character, passage, now)
        return notice
    }

    private transfer(
        character: GameCharacter,
        next: LocationState,
        position: Vector2,
        now: number
    ): TravelNotice {
        this.closeChestViews(character.id)
        this.portals.forgetCrossing(character)
        this.blockedEdges.delete(character.id)
        return transferCharacter(character, next, position, now)
    }
}
