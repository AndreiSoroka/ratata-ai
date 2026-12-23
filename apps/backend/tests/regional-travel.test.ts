import {
    CART_HITCH_DISTANCE,
    CENTER_LOCATION_ID,
    type Vector2,
    type WorldDirection,
    worldLocationNeighbor,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { GameCharacter } from '../src/game/character'
import { createItemInstance } from '../src/game/inventory'
import { advanceCharacter } from '../src/game/movement'
import { NavigationService } from '../src/game/navigation'
import { regionalCartExit } from '../src/game/regionalNavigation'
import type { GameRoom } from '../src/game/room'
import { characterMovementIntent } from '../src/game/roomTravel'
import { resolveRouteDestination } from '../src/game/routeDestination'
import { navigateScenario } from '../src/game/scenarioNavigation'
import { stepState } from '../src/game/scenarioState'
import { parkCart, type WorldCart } from '../src/game/worldCart'
import { WorldLocations } from '../src/game/worldLocations'
import { required } from './containerTestHelpers'

const east = required(worldLocationNeighbor(CENTER_LOCATION_ID, 'east')).id
const north = required(worldLocationNeighbor(CENTER_LOCATION_ID, 'north')).id
const northeast = required(worldLocationNeighbor(east, 'north')).id
const size = 12
const eastward = { x: 1, y: 0 }

function fixture(start: Vector2 = { x: 184, y: 104 }) {
    const origin = new NavigationService({
        id: 'regional-travel-test',
        width: size,
        height: size,
        tileWidth: 16,
        tileHeight: 16,
        solid: Array<boolean>(size * size).fill(false),
        solidLayerNames: [],
    })
    const world = new WorldLocations(origin)
    const room = {
        navigationFor: (character: GameCharacter) =>
            world.get(character.locationId).navigation,
    } as GameRoom
    const actor = new GameCharacter({
        id: 'traveller',
        nickname: 'Traveller',
        archetype: 'human',
        controllerKind: 'network_player',
        spawnPosition: start,
    })
    function tow() {
        const cart: WorldCart = {
            id: 'regional-cart',
            kind: 'cart',
            position: { x: start.x - CART_HITCH_DISTANCE, y: start.y },
            facing: 'right',
            locationId: CENTER_LOCATION_ID,
            carrierId: actor.id,
            attachmentRevision: 1,
            opened: false,
            contents: [createItemInstance('brushwood')],
        }
        actor.cart = cart
        world.get().inventory.carts.register(cart)
        return cart
    }
    return {
        world,
        room,
        actor,
        tow,
        origin,
        destination: world.get(east).navigation,
    }
}

function roads(...sides: WorldDirection[]) {
    const cells = new Set<number>()
    for (const side of sides) {
        for (let d = 0; d < 4; d++) {
            for (let i = 5; i <= 7; i++) {
                const x =
                    side === 'west' ? d : side === 'east' ? size - 1 - d : i
                const y =
                    side === 'north' ? d : side === 'south' ? size - 1 - d : i
                cells.add(y * size + x)
            }
        }
    }
    return cells
}

function travelEast({ actor, room, world }: ReturnType<typeof fixture>) {
    const visited: string[] = []
    const run = { step: stepState(actor) }
    for (let now = 1000; now < 30_000 && actor.locationId !== east; now += 50) {
        const navigation = room.navigationFor(actor)
        navigateScenario(actor, run, room, east, { x: 104, y: 104 }, 0, now)
        const intent = characterMovementIntent(actor, now, 50)
        advanceCharacter({ character: actor, navigation, now, deltaMs: 50 })
        expect(
            navigation.isSolidTile(navigation.worldToTile(actor.position))
        ).toBe(false)
        if (world.travel(actor, intent, now) !== undefined) {
            visited.push(actor.locationId)
        }
    }
    return visited
}

it('tows cargo around a missing road even when the departure side alone advertises it', () => {
    const f = fixture({ x: 104, y: 104 })
    f.origin.grid.roads = roads('north', 'east')
    f.world.get(north).navigation.grid.roads = roads('south', 'east')
    f.world.get(northeast).navigation.grid.roads = roads('west', 'south')
    f.destination.grid.roads = roads('north')
    const cart = f.tow()
    const cargo = cart.contents[0]
    expect(travelEast(f)).toEqual([north, northeast, east])
    expect(f.actor.cart).toBe(cart)
    expect(cart.locationId).toBe(east)
    expect(cart.contents[0]).toBe(cargo)
})

it('allows a dry roadless crossing on foot only, preserving the lateral position', () => {
    const { actor, tow, world, room } = fixture({ x: 184, y: 72.5 })
    const cart = tow()
    expect(regionalCartExit(actor, east, room)).toBeUndefined()
    expect(world.travel(actor, eastward, 1000)).toBeUndefined()
    expect(cart.locationId).toBe(CENTER_LOCATION_ID)
    parkCart(actor)
    expect(world.travel(actor, eastward, 1100)).toBeDefined()
    expect(actor.locationId).toBe(east)
    expect(actor.position).toEqual({ x: 40, y: 72.5 })
})

it.each([-1, 0, 1, 2])(
    'blocks walking and towing through a submerged seam at offset %i',
    (offset) => {
        const { origin, destination, actor, tow, world, room } = fixture()
        origin.grid.roads = roads('east')
        destination.grid.roads = roads('west')
        const blocked = offset < 0 ? origin : destination
        const column = offset < 0 ? size - 1 : offset
        for (let y = 5; y <= 7; y++) {
            blocked.setPlotObstacle(y * size + column, true)
        }
        expect(world.travel(actor, eastward, 1000)).toBeUndefined()
        expect(actor.locationId).toBe(CENTER_LOCATION_ID)
        const cart = tow()
        expect(regionalCartExit(actor, east, room)).toBeUndefined()
        expect(world.travel(actor, eastward, 1100)).toBeUndefined()
        expect(actor.locationId).toBe(CENTER_LOCATION_ID)
        expect(cart.locationId).toBe(CENTER_LOCATION_ID)
        expect(cart.contents).toHaveLength(1)
    }
)

it('routes around a shared lake and only accepts a reachable dry fallback near a shore click', () => {
    const f = fixture({ x: 40, y: 56 })
    for (let y = 1; y <= 5; y++) {
        for (let x = 0; x < 4; x++) {
            f.origin.setPlotObstacle(y * size + size - 1 - x, true)
            f.destination.setPlotObstacle(y * size + x, true)
        }
    }
    const route = (x: number) =>
        resolveRouteDestination(f.actor.position, { x, y: 56 }, f.origin)
    expect(route(184)).toBeUndefined()
    expect(route(136)?.destination).toEqual({ x: 120, y: 56 })
    expect(travelEast(f)).toEqual([east])
    expect(
        f.destination.isSolidTile(f.destination.worldToTile(f.actor.position))
    ).toBe(false)
})
