import {
    authoredMessage,
    authoredRussian,
    type GameEventPayload,
    isStorageKind,
    wallFixtureApproach,
    type WorldObjectSnapshot,
} from '@my-game-ratata/contracts'

import type { PlayerAdventure } from './adventureState'
import type { AdventureActionResult } from './adventureTrading'
import type { GameCharacter } from './character'
import type { CityWorldState } from './cityWorldState'
import { useDebugMasteryStone } from './debugMasteryStone'
import type { NavigationService } from './navigation'
import { setAuthoredNotice, setNotice } from './notices'
import { nextSpeechId } from './speechReceipts'
import { parkCart } from './worldCart'
import { loadWorldObjects, type WorldObjectDefinition } from './worldObjectData'
import { worldObjectCenter } from './worldObjectGeometry'
import {
    canInteractWithWorldObject as canInteract,
    isWallFixture,
} from './worldObjectReach'
import { takeWallTorch } from './worldTorch'
import { drinkWater } from './worldWater'

export class WorldObjects {
    private readonly drinkAllowedAt = new Map<string, number>()
    private readonly takenTorches = new Set<string>()

    public constructor(
        private readonly definitions?: WorldObjectDefinition[],
        private readonly openContainer?: (
            actor: GameCharacter,
            id: string,
            now: number
        ) => AdventureActionResult,
        private readonly cities?: CityWorldState,
        private readonly navigationForLocation?: (
            id: string
        ) => NavigationService,
        private readonly waterRandom: () => number = Math.random,
        private readonly debugMasteryStones = false
    ) {}

    public forgetActor(actorId: string): void {
        this.drinkAllowedAt.delete(actorId)
    }

    public open(
        actor: GameCharacter,
        id: string,
        now: number
    ): AdventureActionResult | undefined {
        return this.inLocation(actor.locationId).some(
            (object) => object.id === id && isStorageKind(object.kind)
        )
            ? this.openStorage(actor, id, now)
            : undefined
    }

    private openStorage(actor: GameCharacter, id: string, now: number) {
        return (
            this.openContainer?.(actor, id, now) ?? {
                accepted: false,
                error: 'Контейнер недоступен.',
                events: [],
            }
        )
    }

    public snapshot(
        locationId: string,
        workstationStatus: (
            object: WorldObjectDefinition
        ) => Pick<WorldObjectSnapshot, 'furnace' | 'oven'> = ({ kind }) =>
            kind === 'furnace' ? { furnace: { status: 'idle' } } : {}
    ): WorldObjectSnapshot[] {
        const navigation = this.navigationForLocation?.(locationId)
        return this.inLocation(locationId)
            .filter(
                (object) =>
                    !isStorageKind(object.kind) &&
                    (object.kind !== 'door' ||
                        navigation === undefined ||
                        navigation.door(object.id) !== undefined)
            )
            .map((object) => ({
                id: object.id,
                kind: object.kind,
                ...(object.nameMessage === undefined
                    ? { name: object.name }
                    : { nameMessage: object.nameMessage }),
                bounds: { ...object.bounds },
                ...(object.interactionAreas === undefined
                    ? {}
                    : {
                          interactionAreas: object.interactionAreas.map(
                              (area) => ({
                                  ...area,
                              })
                          ),
                      }),
                ...(isWallFixture(object)
                    ? {
                          wallMounted: true as const,
                          position: wallFixtureApproach(object.bounds),
                      }
                    : { position: worldObjectCenter(object.bounds) }),
                depleted: this.takenTorches.has(object.id),
                ...(object.doorState === undefined
                    ? {}
                    : {
                          door: {
                              state:
                                  navigation?.door(object.id)?.state ??
                                  object.doorState,
                          },
                      }),
                ...this.bellSnapshot(object),
                ...workstationStatus(object),
                ...(object.masteryStone === undefined
                    ? {}
                    : { masteryStone: { ...object.masteryStone } }),
            }))
    }

    public workstation(
        kind: 'furnace' | 'oven',
        locationId: string,
        objectId?: string
    ): WorldObjectDefinition | undefined {
        return this.inLocation(locationId).find(
            (object) =>
                object.kind === kind &&
                (objectId === undefined || object.id === objectId)
        )
    }

    public canReadQuestBoard(
        actor: GameCharacter,
        objectId: string,
        navigation: NavigationService | undefined,
        now: number
    ): boolean {
        const board = this.inLocation(actor.locationId).find(
            (object) => object.kind === 'quest_board' && object.id === objectId
        )
        return actor.connected && canInteract(actor, board, navigation, now)
    }

    public interact(
        actor: GameCharacter,
        state: PlayerAdventure,
        objectId: string,
        navigation: NavigationService | undefined,
        now: number
    ): GameEventPayload[] {
        const object = this.inLocation(actor.locationId).find(
            (candidate) => candidate.id === objectId
        )
        if (object !== undefined && isStorageKind(object.kind)) {
            return this.openStorage(actor, object.id, now).events
        }
        if (
            !canInteract(actor, object, navigation, now) ||
            object.kind === 'door'
        ) {
            setAuthoredNotice(state, 'world.outOfReach')
            return []
        }
        switch (object.kind) {
            case 'sign':
            case 'quest_board':
                parkCart(actor)
                readWorldObject(actor, state, object)
                return []
            case 'bell':
                return this.ringBell(actor, state, object)
            case 'wall_torch': {
                const source = { object, navigation, now }
                return takeWallTorch(actor, state, this.takenTorches, source)
            }
            case 'mastery_stone':
                return object.masteryStone === undefined
                    ? []
                    : useDebugMasteryStone(
                          actor,
                          state,
                          object.masteryStone.constellationId,
                          now
                      )
            case 'water':
                return this.drink(actor, state, object, now)
            default:
                return []
        }
    }

    private bellSnapshot(
        object: WorldObjectDefinition
    ): Pick<WorldObjectSnapshot, 'bell'> {
        if (object.kind !== 'bell') {
            return {}
        }
        const city = this.cities?.snapshot(object.locationId)
        const activationId = city?.activationId
        return {
            bell: {
                state: city?.bellState ?? 'silent',
                ...(activationId === undefined ? {} : { activationId }),
            },
        }
    }

    private ringBell(
        actor: GameCharacter,
        state: PlayerAdventure,
        object: WorldObjectDefinition
    ): GameEventPayload[] {
        const definition = this.cities?.byBell(object.id)
        const city = this.cities?.snapshot(object.locationId)
        if (definition?.cityId !== actor.locationId || city === undefined) {
            setAuthoredNotice(state, 'world.bellUnavailable')
            return []
        }
        if (city.bellState !== 'prepared') {
            setAuthoredNotice(
                state,
                city.bellState === 'active'
                    ? 'world.bellAlreadyActive'
                    : 'world.bellSilent'
            )
            return []
        }
        parkCart(actor)
        const events =
            this.cities?.activate(
                object.locationId,
                actor.id,
                worldObjectCenter(object.bounds),
                object.bounds
            ) ?? []
        if (events[0]?.text === undefined) {
            setAuthoredNotice(state, 'world.bellActivated')
        } else {
            setNotice(state, events[0].text, events[0].textMessage)
        }
        return events
    }

    private drink(
        actor: GameCharacter,
        state: PlayerAdventure,
        object: WorldObjectDefinition,
        now: number
    ): GameEventPayload[] {
        if (now < (this.drinkAllowedAt.get(actor.id) ?? 0)) {
            setAuthoredNotice(state, 'world.drinkWait')
            return []
        }
        const events = drinkWater(actor, state, object, now, this.waterRandom)
        this.drinkAllowedAt.set(actor.id, now + 5_000)
        return events
    }

    private inLocation(locationId: string): WorldObjectDefinition[] {
        const objects = this.definitions ?? loadWorldObjects(locationId)
        return objects.filter(
            (object) =>
                object.locationId === locationId &&
                (this.debugMasteryStones || object.kind !== 'mastery_stone')
        )
    }
}

function readWorldObject(
    actor: GameCharacter,
    state: PlayerAdventure,
    object: WorldObjectDefinition
): void {
    const board = object.kind === 'quest_board'
    if (board && !actor.connected) {
        return
    }
    setNotice(state, null)
    state.dialogue = {
        kind: board ? 'quest_board' : 'sign',
        speechId: nextSpeechId(actor),
        npcId: board ? object.id : `object:${object.id}`,
        npcName: object.name,
        ...(object.nameMessage === undefined
            ? {}
            : {
                  npcNameMessage: object.nameMessage,
                  titleMessage: object.nameMessage,
              }),
        title: object.name,
        text: object.text,
        ...(object.textMessage === undefined
            ? {}
            : { textMessage: object.textMessage }),
        canTrade: false,
        choices: [
            {
                id: 'leave',
                label: authoredRussian('dialogue.close'),
                labelMessage: authoredMessage('dialogue.close'),
            },
        ],
    }
}
