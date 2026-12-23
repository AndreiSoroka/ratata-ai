import assert from 'node:assert/strict'

import { cartApproachPoint, type Vector2 } from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { GameCharacter } from '../src/game/character'
import { createItemInstance } from '../src/game/inventory'
import { resolveFacing } from '../src/game/math'
import { advanceCharacter } from '../src/game/movement'
import type { NavigationService } from '../src/game/navigation'
import type { WorldCart } from '../src/game/worldCart'
import { WorldMaps } from '../src/game/worldMaps'
import { waterComponents } from './waterComponents'

function tile(cell: number, width: number) {
    return { x: cell % width, y: Math.floor(cell / width) }
}

function cross(
    navigation: NavigationService,
    from: number,
    to: number,
    deck: ReadonlySet<number>,
    towing: boolean
) {
    const { width, id } = navigation.grid
    const cellAt = (position: Vector2) => {
        const { x, y } = navigation.worldToTile(position)
        return y * width + x
    }
    const start = tile(from, width)
    const end = tile(to, width)
    const direction = {
        x: Math.sign(end.x - start.x),
        y: Math.sign(end.y - start.y),
    }
    const character = new GameCharacter({
        id: 'traveller',
        nickname: 'Traveller',
        archetype: 'human',
        controllerKind: 'network_player',
        locationId: id,
        spawnPosition: navigation.tileToWorld(start),
    })
    const facing = resolveFacing(direction, 'right')
    const cargo = createItemInstance('brushwood')
    const cart: WorldCart = {
        id: 'bridge-cart',
        kind: 'cart',
        facing,
        locationId: id,
        position: cartApproachPoint(character.position, facing, 'rear'),
        carrierId: character.id,
        attachmentRevision: 1,
        opened: false,
        contents: [cargo],
    }
    if (towing) {
        character.cart = cart
    }
    character.setMoveInput(direction)
    const traveller = towing ? cart : character
    const crossed = new Set<number>()
    for (
        let now = 50;
        now <= 15_000 && cellAt(traveller.position) !== to;
        now += 50
    ) {
        advanceCharacter({ character, navigation, now, deltaMs: 50 })
        const cell = cellAt(traveller.position)
        if (deck.has(cell)) {
            crossed.add(cell)
        }
    }
    expect(cellAt(traveller.position), id).toBe(to)
    expect(crossed.size, id).toBe(deck.size / 3)
    if (towing) {
        expect(character.cart).toBe(cart)
        expect(cart.contents[0]).toBe(cargo)
    }
}

it('crosses every generated bridge in both directions on foot and towing cargo', () => {
    const maps = new WorldMaps({ seed: 'river-crossings' })
    let bridges = 0
    for (const { id } of maps.surfaceLocations) {
        const navigation = maps.navigation(id)
        const { width, roads, tileWidth, tileHeight } = navigation.grid
        const surface = maps.cartographySurface(id)
        assert(surface !== undefined && roads !== undefined)
        const cells = surface.drawing.water.filter((cell) => roads.has(cell))
        for (const deck of waterComponents(width, cells)) {
            // The middle lane connects dry roads either west–east or north–south.
            const corner = Math.min(...deck)
            const horizontal = roads.has(corner + width - 1)
            const along = horizontal ? 1 : width
            const across = horizontal ? width : 1
            const length = deck.size / 3
            const from = corner + across - along
            const to = from + (length + 1) * along
            expect(roads.has(from) && roads.has(to), id).toBe(true)
            expect(deck.has(from) || deck.has(to), id).toBe(false)
            for (const towing of [false, true]) {
                cross(navigation, from, to, deck, towing)
                cross(navigation, to, from, deck, towing)
            }
            // Neither side of the deck leads onto open water.
            const middle = from + Math.ceil(length / 2) * along
            for (const sign of [-1, 1]) {
                const edge = middle + sign * across
                expect(deck.has(edge), id).toBe(true)
                expect(surface.drawing.water, id).toContain(
                    edge + sign * across
                )
                const start = tile(edge, width)
                const stop = navigation.moveWithCollision(
                    navigation.tileToWorld(start),
                    {
                        x: horizontal ? 0 : sign * tileWidth,
                        y: horizontal ? sign * tileHeight : 0,
                    }
                )
                expect(navigation.worldToTile(stop), id).toEqual(start)
            }
            bridges++
        }
    }
    expect(bridges).toBeGreaterThanOrEqual(2)
})
