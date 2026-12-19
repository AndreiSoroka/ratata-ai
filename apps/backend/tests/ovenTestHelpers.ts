import {
    CENTER_LOCATION_ID,
    type CookingRecipeId,
    INVENTORY_CAPACITY,
    type OvenClientMessage,
} from '@my-game-ratata/contracts'
import { expect } from 'vitest'

import { AdventureService } from '../src/game/adventure'
import { GameCharacter } from '../src/game/character'
import { addInventoryItems, createItemInstance } from '../src/game/inventory'
import { NavigationService } from '../src/game/navigation'
import type { WorldObjectDefinition } from '../src/game/worldObjectData'
import { required } from './containerTestHelpers'

export const firstOven: WorldObjectDefinition = {
    id: 'oven-one',
    kind: 'oven',
    name: 'Печь',
    text: '',
    locationId: CENTER_LOCATION_ID,
    bounds: { x: 104, y: 80, width: 32, height: 16 },
}
export const secondOven: WorldObjectDefinition = {
    ...firstOven,
    id: 'oven-two',
    locationId: 'map-2-1',
}
export const front = { x: 120, y: 112 }

export function fixture(random = () => 0) {
    let now = 0
    let wall = 100_000
    const navigation = new NavigationService({
        id: CENTER_LOCATION_ID,
        tileWidth: 16,
        tileHeight: 16,
        width: 20,
        height: 20,
        solid: Array<boolean>(400).fill(false),
        solidLayerNames: [],
        buildings: [
            {
                id: 'bakery',
                kind: 'home',
                name: 'Пекарня',
                bounds: { x: 88, y: 64, width: 80, height: 80 },
                entry: { x: 128, y: 143 },
                interior: front,
            },
        ],
    })
    const service = new AdventureService({
        now: () => now,
        realNow: () => wall,
        ovenRandom: random,
        navigationForLocation: () => navigation,
        resourceNodes: [],
        worldObjects: [firstOven, secondOven],
    })
    const player = character('player')
    const other = character('other')
    const characters = [player, other]
    return {
        player,
        other,
        service,
        wallNow: () => wall,
        advanceWall: (delta: number) => {
            wall += delta
        },
        advance: (delta: number) => {
            now += delta
            wall += delta
            service.update(now, () => navigation, characters)
        },
        send: (actor: GameCharacter, message: OvenClientMessage) =>
            service.handleResult(actor, message, characters, navigation, now),
        supply: (actor: GameCharacter, wood = 4) => {
            expect(
                addInventoryItems(actor.inventory, [
                    createItemInstance('grain', 9),
                    createItemInstance('wood', wood),
                ])
            ).toBe(true)
        },
        snapshot: (actor: GameCharacter, oven = firstOven) =>
            required(
                service
                    .snapshot(actor.id, oven.locationId, actor, now)
                    .worldObjects?.find(({ id }) => id === oven.id)?.oven
            ),
    }
}

export function character(
    id: string,
    controllerKind: 'network_player' | 'scripted' = 'network_player',
    nickname = id
) {
    return new GameCharacter({
        id,
        nickname,
        archetype: 'human',
        locationId: CENTER_LOCATION_ID,
        spawnPosition: front,
        controllerKind,
        spawnedAt: 0,
    })
}

export function fillBag(actor: GameCharacter) {
    expect(
        addInventoryItems(
            actor.inventory,
            Array.from(
                { length: INVENTORY_CAPACITY - actor.inventory.length },
                () => createItemInstance('stone')
            )
        )
    ).toBe(true)
}

export function startCommand(
    requestId: string,
    recipeId: CookingRecipeId = 'bread',
    ovenId = firstOven.id
) {
    return { type: 'oven_start', ovenId, recipeId, requestId } as const
}

export function collectCommand(requestId: string, batchId: string) {
    return {
        type: 'oven_collect',
        ovenId: firstOven.id,
        batchId,
        requestId,
    } as const
}
