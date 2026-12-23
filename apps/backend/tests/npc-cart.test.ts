import {
    CENTER_LOCATION_ID,
    MARKET_CART_ID,
    worldLocationNeighbor,
} from '@my-game-ratata/contracts'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { parseNpcAiConfig } from '../src/ai/config'
import { NpcAiDiagnostics } from '../src/ai/diagnostics'
import { NavigationService } from '../src/game/navigation'
import { GameRoom } from '../src/game/room'
import type { WorldLocations } from '../src/game/worldLocations'
import { required } from './containerTestHelpers'
import { controlledNpcProvider, npcReply } from './npcAiRuntimeFixture'
import { joinScenarioRoom } from './scenarioRoomHelpers'

const cartStart = { x: 200, y: 400 }
const destination = { x: 390, y: 400 }
const fixtures: Array<{ room: GameRoom; diagnostics: NpcAiDiagnostics }> = []

beforeEach(() => {
    vi.stubGlobal('Bun', { env: {} })
    vi.useFakeTimers()
    vi.setSystemTime(1000)
})
afterEach(async () => {
    for (const fixture of fixtures.splice(0)) {
        fixture.room.stop()
        await fixture.diagnostics.flush()
    }
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

function setup(actorId = 'npc_princess_1', height = 64) {
    const provider = controlledNpcProvider()
    const diagnostics = new NpcAiDiagnostics({ sink: () => Promise.resolve() })
    const width = 48
    const navigation = new NavigationService({
        id: 'cart-npc-fixture',
        width,
        height,
        tileWidth: 16,
        tileHeight: 16,
        solid: Array<boolean>(width * height).fill(false),
        solidLayerNames: [],
        buildings: [
            {
                id: 'delivery-barn',
                name: 'Грузовой двор',
                entry: destination,
                interior: { x: 400, y: 380 },
                bounds: { x: 380, y: 365, width: 40, height: 35 },
            },
        ],
    })
    const config = parseNpcAiConfig(
        {
            defaults: { timeoutMs: 10_000 },
            npcs: [{ actorId, role: 'companion' }],
        },
        true
    )
    const room = new GameRoom(navigation, {
        ai: { config, provider, diagnostics, clock: Date.now },
    })
    const { world } = room as unknown as { world: WorldLocations }
    world.get().inventory.carts.register({
        id: MARKET_CART_ID,
        locationId: CENTER_LOCATION_ID,
        facing: 'right',
        position: { ...cartStart },
        opened: false,
        kind: 'cart',
        contents: [],
        carrierId: undefined,
        attachmentRevision: 0,
    })
    const player = joinScenarioRoom(room, 'Cart requester')
    const npc = required(room.getCharacter(actorId))
    npc.position = { x: 217, y: 423 }
    player.actor.position = { x: 245, y: 421 }
    room.start()
    fixtures.push({ room, diagnostics })
    const cargo = () =>
        required(
            room
                .scenarioEnvironment(npc)
                .chests.find(({ id }) => id === MARKET_CART_ID)
        )
    return {
        npc,
        player,
        provider,
        cargo,
        room,
        connect(id: string, row: number, column?: number) {
            const { grid } = world.get(id).navigation
            const roads = new Set<number>()
            for (let cell = 0; cell < grid.width * grid.height; cell++) {
                const x = cell % grid.width
                const y = Math.floor(cell / grid.width)
                if (
                    Math.abs(y - row) <= 1 ||
                    (column !== undefined && Math.abs(x - column) <= 1)
                ) {
                    roads.add(cell)
                }
            }
            grid.roads = roads
        },
        async request(text: string, turn = 1) {
            player.send({ type: 'chat', targetId: npc.id, text })
            await until(() => provider.turns.length >= turn)
            return required(provider.turns[turn - 1])
        },
    }
}

async function until(predicate: () => boolean) {
    for (let elapsed = 0; elapsed < 11_000 && !predicate(); elapsed += 100) {
        await vi.advanceTimersByTimeAsync(100)
    }
    expect(predicate()).toBe(true)
}

it('drives a cart to a known destination after explicit consent', async () => {
    const f = setup()
    const turn = await f.request('Принцесса, отвези тележку на Грузовой двор.')
    expect(turn.context.observation.targets).toContainEqual(
        expect.objectContaining({
            id: MARKET_CART_ID,
            kind: 'cart',
        })
    )
    turn.resolve(
        npcReply(
            {
                type: 'tow_cart',
                cartId: MARKET_CART_ID,
                mode: 'deliver',
                destinationKey: `building:${CENTER_LOCATION_ID}:delivery-barn`,
            },
            { taskAcceptance: 'accept', speech: 'Довезу тележку.' }
        )
    )
    await until(() => f.cargo().carrierId === f.npc.id)
    await until(
        () =>
            f.cargo().carrierId === undefined &&
            f.cargo().position.x > destination.x - 25
    )
})

it('delivers through the middle of an offset road when approaching along the border', async () => {
    const f = setup()
    const west = required(worldLocationNeighbor(CENTER_LOCATION_ID, 'west'))
    f.connect(CENTER_LOCATION_ID, 34)
    f.connect(west.id, 34)
    const turn = await f.request('Принцесса, отвези тележку на Западные поля.')
    turn.resolve(
        npcReply(
            {
                type: 'tow_cart',
                cartId: MARKET_CART_ID,
                mode: 'deliver',
                destinationKey: `location:${west.id}`,
            },
            { taskAcceptance: 'accept', speech: 'Довезу тележку.' }
        )
    )
    await until(() => f.npc.locationId === west.id)
    await until(() => f.cargo().carrierId === undefined)
    expect(f.cargo().position.y).toBe(34.5 * f.room.navigation.grid.tileHeight)
})

it('delivers to the southern neighbor via two other maps when the direct road is absent', async () => {
    const f = setup('npc_princess_1', 32)
    const west = required(worldLocationNeighbor(CENTER_LOCATION_ID, 'west'))
    const south = required(worldLocationNeighbor(CENTER_LOCATION_ID, 'south'))
    const southwest = required(worldLocationNeighbor(west.id, 'south'))
    f.connect(CENTER_LOCATION_ID, 28)
    f.connect(west.id, 28, 44)
    f.connect(southwest.id, 4, 44)
    f.connect(south.id, 4)
    const turn = await f.request('Принцесса, отвези тележку на юг.')
    turn.resolve(
        npcReply(
            {
                type: 'tow_cart',
                cartId: MARKET_CART_ID,
                mode: 'deliver',
                destinationKey: `location:${south.id}`,
            },
            { taskAcceptance: 'accept', speech: 'Поеду в объезд.' }
        )
    )
    for (const id of [west.id, southwest.id]) {
        await until(() => f.npc.locationId === id)
        expect(f.cargo().carrierId).toBe(f.npc.id)
    }
    await until(() => f.npc.locationId === south.id)
    await until(() => f.cargo().carrierId === undefined)
    expect(f.cargo().position.y).toBe(4.5 * f.room.navigation.grid.tileHeight)
})

it('follows its requester and parks after an addressed stop request', async () => {
    const f = setup()
    const turn = await f.request('Принцесса, возьми тележку и вези за мной.')
    turn.resolve(
        npcReply(
            {
                type: 'tow_cart',
                cartId: MARKET_CART_ID,
                mode: 'follow',
                destinationKey: null,
            },
            { taskAcceptance: 'accept', speech: 'Повезу за тобой.' }
        )
    )
    await until(() => f.cargo().carrierId === f.npc.id)
    f.player.send({ type: 'move_to', target: { x: 325, y: 421 } })
    await until(() => f.cargo().position.x > 260)
    const stop = await f.request('Принцесса, оставь тележку здесь.', 2)
    stop.resolve(
        npcReply(
            {
                type: 'tow_cart',
                cartId: MARKET_CART_ID,
                mode: 'stop',
                destinationKey: null,
            },
            { taskAcceptance: 'replace', speech: 'Оставлю её здесь.' }
        )
    )
    await until(() => f.cargo().carrierId === undefined)
})

it.each(['decline', 'slime'] as const)(
    'keeps the cart parked on %s',
    async (reason) => {
        const f = setup(
            reason === 'slime' ? 'npc_magic_slime_1' : 'npc_princess_1'
        )
        const turn = await f.request('Пожалуйста, вези тележку за мной.')
        turn.resolve(
            reason === 'slime'
                ? npcReply(
                      {
                          type: 'tow_cart',
                          cartId: MARKET_CART_ID,
                          mode: 'follow',
                          destinationKey: null,
                      },
                      { taskAcceptance: 'accept', speech: 'Повезу.' }
                  )
                : npcReply(null, {
                      taskAcceptance: 'decline',
                      speech: 'Я предпочту остаться.',
                  })
        )
        await vi.advanceTimersByTimeAsync(2500)
        expect(f.cargo()).toMatchObject({ position: cartStart })
        expect(f.cargo().carrierId).toBeUndefined()
    }
)
