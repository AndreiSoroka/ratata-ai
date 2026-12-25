import {
    CART_HITCH_DISTANCE,
    CENTER_LOCATION_ID,
    type Vector2,
    worldLocationNeighbor,
} from '@my-game-ratata/contracts'
import { describe, expect, it } from 'vitest'

import { cartTranslationFits } from '../src/game/cartCollision'
import { cartFits } from '../src/game/cartMovement'
import { GameCharacter } from '../src/game/character'
import { createItemInstance } from '../src/game/inventory'
import { advanceCharacter } from '../src/game/movement'
import { handleMovementCommand } from '../src/game/movementActions'
import { NavigationService } from '../src/game/navigation'
import type { GameRoom } from '../src/game/room'
import { characterMovementIntent } from '../src/game/roomTravel'
import { navigateScenario } from '../src/game/scenarioNavigation'
import { stepState } from '../src/game/scenarioState'
import { handleCartControl, type WorldCart } from '../src/game/worldCart'
import { WorldLocations } from '../src/game/worldLocations'
import { required } from './containerTestHelpers'

const right = { x: 1, y: 0 }
const down = { x: 0, y: 1 }

function movementFixture(
    roads: ReadonlySet<number> = new Set(),
    controllerKind: GameCharacter['controllerKind'] = 'network_player',
    start: Vector2 = { x: 122, y: 104 }
) {
    const navigation = new NavigationService({
        id: 'cart-test',
        width: 32,
        height: 16,
        tileWidth: 16,
        tileHeight: 16,
        solid: new Array<boolean>(512).fill(false),
        solidLayerNames: [],
        roads,
    })
    const actor = new GameCharacter({
        id: 'hauler',
        nickname: 'Hauler',
        archetype: 'human',
        controllerKind,
        spawnPosition: start,
    })
    const cart: WorldCart = {
        id: 'cart-in-test',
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
    actor.setMoveInput(right)
    return { actor, cart, navigation, start }
}

function step(
    character: GameCharacter,
    navigation: NavigationService,
    now: number,
    deltaMs = 1000
) {
    advanceCharacter({ character, navigation, now, deltaMs })
}

function roadRow(y: number) {
    return new Set(Array.from({ length: 32 }, (_, x) => y * 32 + x))
}

function addRoof(navigation: NavigationService) {
    for (let x = 8; x <= 12; x++) {
        navigation.grid.solid[6 * navigation.grid.width + x] = true
    }
}

describe('authoritative cart movement', () => {
    it.each(['network_player', 'scripted'] as const)(
        'uses road and off-road pace and charges energy for %s',
        (controllerKind) => {
            for (const [roads, multiplier] of [
                [roadRow(6), 0.7],
                [new Set<number>(), 0.5],
            ] as const) {
                const { actor, cart, navigation, start } = movementFixture(
                    roads,
                    controllerKind
                )
                const initialEnergy = actor.energy
                step(actor, navigation, 2000)
                expect(actor.position.x - start.x).toBeCloseTo(90 * multiplier)
                expect(actor.position.x - cart.position.x).toBeCloseTo(
                    CART_HITCH_DISTANCE
                )
                expect(actor.energy).toBeCloseTo(initialEnergy - 6)
            }
        }
    )

    it('waits for six energy after exhaustion without unhitching', () => {
        const { actor, cart, navigation, start } = movementFixture(roadRow(6))
        actor.energy = 0.3
        step(actor, navigation, 1000)
        const exhaustedAt = actor.position.x
        expect(exhaustedAt - start.x).toBeCloseTo(3.15)
        expect(actor.energy).toBeCloseTo(0)
        step(actor, navigation, 2000)
        expect(actor.energy).toBeCloseTo(0)
        step(actor, navigation, 2500, 500)
        expect(actor.energy).toBeCloseTo(3)
        step(actor, navigation, 3000, 500)
        expect(actor.energy).toBeCloseTo(6)
        expect(actor.position.x).toBeCloseTo(exhaustedAt)
        expect(actor.cart).toBe(cart)
        step(actor, navigation, 3250, 250)
        expect(actor.position.x - exhaustedAt).toBeCloseTo(15.75)
    })

    it('follows the turn and stops both bodies when the cart hits an adjacent wall', () => {
        const turning = movementFixture()
        step(turning.actor, turning.navigation, 1000)
        turning.actor.setMoveInput(down)
        step(turning.actor, turning.navigation, 2000)
        expect(turning.cart.facing).toBe('down')
        expect(turning.cart.position.x).toBeCloseTo(turning.actor.position.x)
        expect(turning.actor.position.y - turning.cart.position.y).toBeCloseTo(
            CART_HITCH_DISTANCE
        )

        const blocked = movementFixture(new Set(), 'network_player', {
            x: 100 + CART_HITCH_DISTANCE,
            y: 98,
        })
        blocked.navigation.grid.solid[5 * 32 + 7] = true
        step(blocked.actor, blocked.navigation, 1000)
        expect(blocked.actor.position.x).toBeLessThanOrEqual(
            105 + CART_HITCH_DISTANCE
        )
        expect(blocked.cart.position.x).toBeLessThanOrEqual(105)
    })

    it('parks before the accepted dash and still pays ordinary dash cost', () => {
        const { actor, cart, navigation, start } = movementFixture(roadRow(6))
        const originalEnergy = actor.energy
        expect(
            handleMovementCommand(actor, { type: 'dash' }, 1000)
        ).toHaveLength(1)
        expect(actor.cart).toBeUndefined()
        expect(cart.carrierId).toBeUndefined()
        step(actor, navigation, 1600, 600)
        expect(actor.position.x - start.x).toBeCloseTo(90 * 1.6 * 0.6)
        expect(cart.position.x).toBe(start.x - CART_HITCH_DISTANCE)
        expect(actor.energy).toBeCloseTo(originalEnergy - 30)
    })

    it('moves the same loaded cart across aligned road edges only', () => {
        const { actor, cart, navigation } = movementFixture(
            roadRow(6),
            'scripted',
            {
                x: 504,
                y: 120,
            }
        )
        const world = new WorldLocations(navigation)
        const east = required(worldLocationNeighbor(CENTER_LOCATION_ID, 'east'))
        const source = world.get(CENTER_LOCATION_ID).inventory
        const destination = world.get(east.id).inventory
        source.carts.register(cart)
        expect(world.travel(actor, right, 1000)).toBeUndefined()
        expect(actor.locationId).toBe(CENTER_LOCATION_ID)
        actor.position = { x: 504, y: 104 }
        cart.position = { x: 504 - CART_HITCH_DISTANCE, y: 104 }
        const occupied = { ...cart, locationId: east.id }
        expect(destination.carts.register(occupied)).toBe(true)
        expect(world.travel(actor, right, 1500)).toBeUndefined()
        expect(cart.locationId).toBe(CENTER_LOCATION_ID)
        expect(actor.cart).toBe(cart)
        destination.carts.remove(occupied)
        const destinationGrid = world.get(east.id).navigation.grid
        destinationGrid.solid[6 * 32 + 1] = true
        expect(world.travel(actor, right, 1750)).toBeUndefined()
        expect(cart.locationId).toBe(CENTER_LOCATION_ID)
        destinationGrid.solid[6 * 32 + 1] = false
        expect(world.travel(actor, right, 2000)).toBeDefined()
        expect(actor.locationId).toBe(east.id)
        expect(actor.cart).toBe(cart)
        expect(cart.position).toEqual({
            x: actor.position.x - CART_HITCH_DISTANCE,
            y: 104,
        })
        expect(cart.locationId).toBe(east.id)
        expect(cart.contents).toHaveLength(1)
        expect(source.snapshotChests().map(({ id }) => id)).not.toContain(
            cart.id
        )
        expect(destination.snapshotChests().map(({ id }) => id)).toContain(
            cart.id
        )
    })
})

describe('scenario cart crossings', () => {
    it.each([
        {
            side: 'east',
            start: { x: 504, y: 136 },
            arrival: { x: 40, y: 184 },
            returnTo: { x: 472, y: 184 },
            axis: right,
            centerTile: 11,
        },
        {
            side: 'south',
            start: { x: 264, y: 248 },
            arrival: { x: 200, y: 40 },
            returnTo: { x: 200, y: 216 },
            axis: down,
            centerTile: 12,
        },
    ] as const)(
        'tows cargo sideways onto the shifted $side road and back via a scenario',
        ({ side, start, arrival, returnTo, axis, centerTile }) => {
            const roads = new Set<number>()
            for (let i = 0; i < 32 * 16; i++) {
                const tile = side === 'east' ? Math.floor(i / 32) : i % 32
                if (Math.abs(tile - centerTile) <= 1) {
                    roads.add(i)
                }
            }
            const { actor, cart, navigation } = movementFixture(
                roads,
                'network_player',
                start
            )
            const cargo = cart.contents[0]
            const world = new WorldLocations(navigation)
            const next = required(
                worldLocationNeighbor(CENTER_LOCATION_ID, side)
            )
            const room = {
                navigationFor: (character: GameCharacter) =>
                    world.get(character.locationId).navigation,
            } as GameRoom
            world.get().inventory.carts.register(cart)
            let now = 1000
            expect(world.travel(actor, axis, now)).toBeUndefined()
            expect(cart.locationId).toBe(CENTER_LOCATION_ID)
            const cross = (to: string, point: Vector2) => {
                const run = { step: stepState(actor) }
                const from = actor.locationId
                for (let i = 0; i < 80 && actor.locationId === from; i++) {
                    now += 50
                    navigateScenario(actor, run, room, to, point, 0, now)
                    const intent = characterMovementIntent(actor, now, 50)
                    step(actor, room.navigationFor(actor), now, 50)
                    world.travel(actor, intent, now)
                }
                expect(actor.locationId).toBe(to)
                expect(actor.position).toEqual(point)
                expect(actor.cart).toBe(cart)
                expect(cart.locationId).toBe(to)
                expect(cart.contents).toHaveLength(1)
                expect(cart.contents[0]).toBe(cargo)
            }
            cross(next.id, arrival)
            cross(CENTER_LOCATION_ID, returnTo)
        }
    )
})

describe('towing along solid edges', () => {
    it('can steer away when the next part of the carrier trail is too close to a roof', () => {
        const { actor, cart, navigation } = movementFixture(
            new Set(),
            'network_player',
            { x: 106, y: 91 }
        )
        addRoof(navigation)
        step(actor, navigation, 1000)
        expect(actor.position.x).toBeGreaterThan(106)
        expect(actor.position.x).toBeLessThanOrEqual(121)
        const stoppedAt = { ...actor.position }
        const parkedAt = { ...cart.position }
        step(actor, navigation, 1250, 250)
        expect(actor.position).toEqual(stoppedAt)
        expect(cart.position).toEqual(parkedAt)

        actor.setMoveInput({ x: 0, y: -1 })
        step(actor, navigation, 1750, 500)
        expect(actor.position.y).toBeLessThan(stoppedAt.y - CART_HITCH_DISTANCE)
        actor.setMoveInput(right)
        step(actor, navigation, 2750)
        expect(actor.position.x).toBeGreaterThan(160)
        expect(cart.position.x).toBeGreaterThan(140)
        expect(actor.cart).toBe(cart)
        expect(cartFits(navigation, cart.position, cart.facing)).toBe(true)
    })

    it('walks flush along a roof and rolls away before rotating into the turn', () => {
        const { actor, cart, navigation } = movementFixture(
            new Set(),
            'network_player',
            { x: 150, y: 90 }
        )
        addRoof(navigation)
        step(actor, navigation, 1250, 250)
        expect(actor.position).toEqual({ x: 161.25, y: 90 })
        expect(cart.position).toEqual({ x: 145.25, y: 90 })
        expect(cartFits(navigation, actor.position, 'up')).toBe(false)

        actor.setMoveInput({ x: 0, y: -1 })
        step(actor, navigation, 1750, 500)
        expect(actor.position.y).toBeCloseTo(67.5)
        expect(cart.position.y).toBeCloseTo(83.5)
        expect(cart.facing).toBe('up')
        expect(actor.cart).toBe(cart)
    })

    it('keeps the previous footprint for a whole leg approaching the edge', () => {
        const { actor, cart, navigation } = movementFixture(
            new Set(),
            'network_player',
            { x: 136, y: 88 }
        )
        addRoof(navigation)
        actor.setMoveInput(down)
        step(actor, navigation, 1000, 2 / 0.045)
        actor.setMoveInput(right)
        for (let index = 1; index <= 6; index++) {
            step(actor, navigation, 1000 + (index * 1000) / 12, 1000 / 12)
            expect(cartFits(navigation, cart.position, cart.facing)).toBe(true)
        }
        expect(actor.position.x).toBeCloseTo(158.5)
        expect(cart.position).toEqual({ x: 142.5, y: 90 })
        expect(cart.facing).toBe('right')
    })

    it('slides along the larger axis around a solid corner within the movement budget', () => {
        const { actor, cart, navigation, start } = movementFixture(
            new Set(),
            'network_player',
            { x: 119.9, y: 88.9 }
        )
        addRoof(navigation)
        const energy = actor.energy
        actor.setMoveInput({ x: 0.6, y: 0.8 })
        step(actor, navigation, 1080, 80)
        expect(actor.position.x).toBe(start.x)
        expect(actor.position.y).toBeCloseTo(start.y + 2.88)
        expect(cart.position.x).toBeCloseTo(
            start.x - CART_HITCH_DISTANCE + 2.88
        )
        expect(actor.energy).toBeCloseTo(energy - 6 * 0.08 * 0.8)
    })
})

describe('recovering the hitch trail', () => {
    it('steers from a reachable off-center hitch until the cart can roll again', () => {
        const { actor, cart, navigation } = movementFixture(
            new Set(),
            'network_player',
            { x: 136, y: 91 }
        )
        addRoof(navigation)
        actor.cart = undefined
        cart.carrierId = undefined
        cart.position = { x: 104, y: 91 }
        expect(
            handleCartControl(
                actor,
                cart,
                'attach',
                navigation,
                1000,
                () => undefined
            ).accepted
        ).toBe(true)
        actor.setMoveInput(right)
        step(actor, navigation, 1050, 50)
        expect(actor.position).toEqual({ x: 136, y: 91 })
        expect(cart.position).toEqual({ x: 104, y: 91 })

        actor.setMoveInput({ x: 0, y: -1 })
        step(actor, navigation, 1100, 50)
        expect(actor.position.y).toBeLessThan(90)
        expect(cart.position).toEqual({ x: 104, y: 91 })
        step(actor, navigation, 1650, 550)
        expect(actor.position.y).toBeLessThan(70)
        expect(cart.position.x).toBeGreaterThan(104)
        expect(cartFits(navigation, cart.position, cart.facing)).toBe(true)
        expect(actor.cart).toBe(cart)
    })

    it('retains the initial recovery reach and reconnects around a nearby corner', () => {
        const { actor, cart, navigation } = movementFixture(
            new Set(),
            'network_player',
            { x: 136, y: 91 }
        )
        addRoof(navigation)
        cart.position = { x: 104, y: 91 }
        actor.setMoveInput({ x: -1, y: 0 })
        step(actor, navigation, 1050, 50)
        expect(actor.position.x).toBeCloseTo(133.75)
        actor.setMoveInput(right)
        step(actor, navigation, 1100, 50)
        expect(actor.position.x).toBeCloseTo(136)
        expect(cart.position).toEqual({ x: 104, y: 91 })

        actor.setMoveInput({ x: 0, y: -1 })
        step(actor, navigation, 1127, 27)
        const corner = { ...actor.position }
        expect(corner.y).toBeLessThan(90)
        expect(
            cartTranslationFits(navigation, cart.position, corner, 'right')
        ).toBe(false)
        actor.setMoveInput(right)
        step(actor, navigation, 1177, 50)
        expect(actor.position.x).toBeGreaterThan(corner.x + 2)
        expect(cart.position.x).toBeGreaterThan(104)
        expect(actor.cart).toBe(cart)
    })

    it('backs out if a new obstacle blocks an already recorded part of the trail', () => {
        const { actor, cart, navigation } = movementFixture(
            new Set(),
            'network_player',
            { x: 113, y: 91 }
        )
        step(actor, navigation, 1400, 400)
        expect(actor.position.x).toBeCloseTo(131)
        expect(cart.position.x).toBeCloseTo(115)
        addRoof(navigation)
        expect(cartFits(navigation, cart.position, cart.facing)).toBe(true)

        actor.setMoveInput({ x: -1, y: 0 })
        step(actor, navigation, 1500, 100)
        expect(actor.position.x).toBeCloseTo(126.5)
        expect(cart.position.x).toBeCloseTo(115)
        actor.setMoveInput({ x: 0, y: -1 })
        step(actor, navigation, 2000, 500)
        expect(actor.position.y).toBeLessThan(72)
        expect(cartFits(navigation, cart.position, cart.facing)).toBe(true)
        expect(actor.cart).toBe(cart)
    })
})

it('allows a diagonal sweep grazing a corner and rejects one entering it', () => {
    const { navigation } = movementFixture()
    addRoof(navigation)
    expect(
        cartTranslationFits(
            navigation,
            { x: 119, y: 92 },
            { x: 122, y: 89 },
            'right'
        )
    ).toBe(true)
    expect(
        cartTranslationFits(
            navigation,
            { x: 119, y: 92 },
            { x: 122, y: 90 },
            'right'
        )
    ).toBe(false)
})

it.each([
    [10, 0],
    [34, 9],
])(
    'settles a starting cart gap of %i through ordinary movement',
    (gap, firstRoll) => {
        const { actor, cart, navigation, start } = movementFixture()
        const initial = start.x - gap
        cart.position = { x: initial, y: start.y }
        step(actor, navigation, 1000, 100)
        expect(cart.position.x - initial).toBeCloseTo(firstRoll)
        step(actor, navigation, 2000)
        expect(actor.position.x - cart.position.x).toBeCloseTo(
            CART_HITCH_DISTANCE
        )
    }
)
