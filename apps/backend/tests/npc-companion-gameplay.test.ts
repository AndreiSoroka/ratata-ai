import {
    ABILITY_DEFINITIONS,
    CENTER_LOCATION_ID,
    type HeroClass,
    INVENTORY_CAPACITY,
    worldLocationNeighbor,
} from '@my-game-ratata/contracts'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { parseNpcAiConfig } from '../src/ai/config'
import type { GameCharacter } from '../src/game/character'
import { portalReach } from '../src/game/cityPortals'
import { kaplyaSafetyActive } from '../src/game/companionSafety'
import { hasStar } from '../src/game/constellations'
import { equipmentChangeFor } from '../src/game/equipmentChange'
import { createItemInstance } from '../src/game/inventory'
import { distance } from '../src/game/math'
import { NavigationService } from '../src/game/navigation'
import { RewardReservations } from '../src/game/rewardReservations'
import type { GameRoom } from '../src/game/room'
import { WorldMaps } from '../src/game/worldMaps'
import { outsideUnchosenPassages } from '../src/game/worldPassages'
import { existingNpc, waitForNpcAi } from './npcAiRoomHelpers'
import { joinScenarioRoom } from './scenarioRoomHelpers'
import { createSlimeTestRoom } from './slimeRoomFixture'
import { drawBow, prepareDuel } from './veteranCombatFixture'

const rooms: GameRoom[] = []
beforeEach(() => {
    vi.stubGlobal('Bun', { env: {} })
    vi.useFakeTimers()
    vi.setSystemTime(1_000)
    vi.spyOn(Math, 'random').mockReturnValue(0)
})
afterEach(() => {
    rooms.splice(0).forEach((room) => room.stop())
    vi.restoreAllMocks()
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

function fixture(id: string, heroClass?: HeroClass, worldMaps?: WorldMaps) {
    const navigation =
        worldMaps?.navigation(CENTER_LOCATION_ID) ??
        new NavigationService({
            height: 20,
            id: 'companion-test',
            solid: Array<boolean>(400).fill(false),
            solidLayerNames: [],
            tileHeight: 16,
            tileWidth: 16,
            width: 20,
        })
    const east = worldLocationNeighbor(CENTER_LOCATION_ID, 'east')
    if (east === undefined) {
        throw new Error('The city needs an eastern route')
    }
    const room = createSlimeTestRoom(east.id, navigation, {
        ...(worldMaps === undefined ? {} : { worldMaps }),
        ai: {
            config: parseNpcAiConfig(
                {
                    proactive: false,
                    npcs: [{ actorId: id, role: 'companion' }],
                },
                true
            ),
            provider: {
                decide: (context) => {
                    const follows = context.events.some(
                        (event) =>
                            event.kind === 'message' &&
                            event.text.startsWith('Пойдём')
                    )
                    const accepts =
                        follows &&
                        context.commandCapabilities?.orders.follow?.allowed ===
                            true
                    return Promise.resolve({
                        decision: null,
                        speech: accepts ? 'Пойду с тобой.' : 'Здравствуй.',
                        taskAcceptance: accepts ? 'accept' : 'none',
                        companionOrder: accepts ? 'follow' : null,
                        waitMs: 0,
                        memory: '',
                        done: true,
                    })
                },
            },
        },
    })
    rooms.push(room)
    const player = joinScenarioRoom(room, 'Спутник', heroClass)
    const npc = existingNpc(room, id)
    return { player, npc, room, east }
}

async function requestFollow(
    player: ReturnType<typeof joinScenarioRoom>,
    npc: GameCharacter
) {
    player.send({
        type: 'companion_request',
        targetId: npc.id,
        request: 'follow',
    })
    await waitForNpcAi(
        () => npc.soul.companion?.leaderId === player.actor.id,
        1_000
    )
}

it('lets Leia cast the Road prayer while following a depleted ally', async () => {
    const { player, npc, room } = fixture('npc_princess_1')
    npc.position = { x: 96, y: 96 }
    player.actor.position = { x: 132, y: 96 }
    room.start()
    player.send({ type: 'interact', targetId: npc.id })
    await vi.advanceTimersByTimeAsync(150)
    player.send({ type: 'dialogue_choice', choiceId: 'close' })
    await requestFollow(player, npc)
    expect(hasStar(npc, 'life.root')).toBe(true)
    expect(hasStar(npc, 'prayer_road.walk')).toBe(true)
    expect(npc.progression.masteries.prayer_road.level).toBe(1)
    player.actor.energy = 12
    const position = { ...npc.position }
    await waitForNpcAi(
        () => npc.abilities.casting?.abilityId === 'pray_road',
        1_000
    )
    expect(npc.abilities.casting).toMatchObject({
        walkWhileCasting: true,
        targetId: player.actor.id,
    })
    player.send({ type: 'move_input', axis: { x: 0.4, y: 0 } })
    await vi.advanceTimersByTimeAsync(100)
    player.send({ type: 'move_input', axis: { x: 0, y: 0 } })
    expect(npc.position).not.toEqual(position)
    expect(npc.abilities.casting?.abilityId).toBe('pray_road')
    expect(npc.abilities.known.has('pray')).toBe(false)
})

function stairPortalPositions(navigation: NavigationService) {
    const stair = navigation.grid.dungeonPassages?.find(
        ({ direction }) => direction === 'down'
    )
    if (stair === undefined) {
        throw new Error('Missing staircase at the portal')
    }
    const contact = navigation.findWalkableTileNear(
        navigation.worldToTile(stair.position),
        (tile) => {
            const point = navigation.tileToWorld(tile)
            const range = distance(point, stair.position)
            return (
                range >= 40 &&
                range <= 47 &&
                outsideUnchosenPassages(navigation, tile) &&
                navigation.hasLineOfSight(point, stair.position)
            )
        }
    )
    if (contact === undefined) {
        throw new Error('Missing walkable staircase approach')
    }
    // Keep room for the first following step while staying within dialogue reach.
    const tileCenter = navigation.tileToWorld(contact)
    const scale = 47 / distance(tileCenter, stair.position)
    return {
        mage: stair.position,
        leia: {
            x: stair.position.x + (tileCenter.x - stair.position.x) * scale,
            y: stair.position.y + (tileCenter.y - stair.position.y) * scale,
        },
    }
}

async function leiaPortalFixture(where: 'field' | 'staircase' = 'field') {
    const maps =
        where === 'staircase'
            ? new WorldMaps({ seed: 'dungeon-832' })
            : undefined
    const { player, npc, room } = fixture('npc_princess_1', 'arcanist', maps)
    const from =
        where === 'staircase'
            ? 'dungeon-small'
            : worldLocationNeighbor(CENTER_LOCATION_ID, 'west')?.id
    if (from === undefined) {
        throw new Error('The city needs a western route')
    }

    // Set up an already-trained mage and Leia outside the city before starting the room.
    player.actor.abilities.known.add('city_portal')
    player.actor.locationId = from
    npc.locationId = from
    const positions =
        where === 'staircase'
            ? stairPortalPositions(room.navigationFor(npc))
            : { mage: { x: 152, y: 152 }, leia: { x: 105, y: 152 } }
    player.actor.position = { ...positions.mage }
    npc.position = positions.leia
    for (const enemy of room.charactersFor(npc)) {
        if (enemy.faction === 'monsters') {
            enemy.tags.add('offline')
        }
    }
    room.start()
    player.send({ type: 'use_ability', abilityId: 'city_portal' })
    await vi.advanceTimersByTimeAsync(ABILITY_DEFINITIONS.city_portal.windupMs)
    const source = room.snapshot(room.gameplayNow(), from).portals?.[0]
    const city = room.snapshot(room.gameplayNow(), CENTER_LOCATION_ID)
        .portals?.[0]
    if (source === undefined || city === undefined) {
        throw new Error('The mage did not open a two-way portal')
    }

    player.send({ type: 'interact', targetId: npc.id })
    await vi.advanceTimersByTimeAsync(150)
    player.send({ type: 'dialogue_choice', choiceId: 'close' })
    await requestFollow(player, npc)
    return { player, npc, room, source, city }
}

it('lets Leia approach the same portal and follow the mage through both ends', async () => {
    const { player, npc, room, source, city } = await leiaPortalFixture()
    expect(distance(npc.position, source.position)).toBeGreaterThan(
        portalReach(room.navigationFor(npc))
    )

    player.send({ type: 'use_portal', endpointId: source.id })
    expect(player.actor.locationId).toBe(CENTER_LOCATION_ID)
    expect(npc.locationId).toBe(source.locationId)
    await waitForNpcAi(() => npc.locationId === CENTER_LOCATION_ID, 1_000)
    expect(distance(npc.position, city.position)).toBeLessThan(16)

    player.send({ type: 'use_portal', endpointId: city.id })
    expect(player.actor.locationId).toBe(source.locationId)
    await waitForNpcAi(() => npc.locationId === source.locationId, 1_000)
    expect(distance(npc.position, source.position)).toBeLessThan(16)
    expect(npc.soul.companion).toMatchObject({
        leaderId: player.actor.id,
        order: 'follow',
    })
})

it('falls back to the road when the mage’s portal expires before Leia can enter', async () => {
    const { player, npc, room, source, city } = await leiaPortalFixture()
    vi.setSystemTime(Date.now() + source.expiresAt - room.gameplayNow() - 1)
    player.send({ type: 'use_portal', endpointId: source.id })
    expect(player.actor.locationId).toBe(CENTER_LOCATION_ID)
    expect(npc.locationId).toBe(source.locationId)

    await vi.advanceTimersByTimeAsync(100)
    expect(
        room.snapshot(room.gameplayNow(), source.locationId).portals
    ).toBeUndefined()
    expect(npc.locationId).toBe(source.locationId)

    await waitForNpcAi(() => npc.locationId === CENTER_LOCATION_ID, 5_000)
    expect(distance(npc.position, city.position)).toBeGreaterThan(16)
    expect(npc.soul.companion).toMatchObject({
        leaderId: player.actor.id,
        order: 'follow',
    })
})

it('lets Leia approach a portal from safe ground when it overlaps a dungeon staircase', async () => {
    const { player, npc, room, source, city } =
        await leiaPortalFixture('staircase')
    const navigation = room.navigationFor(npc)
    expect(
        outsideUnchosenPassages(
            navigation,
            navigation.worldToTile(source.position)
        )
    ).toBe(false)
    expect(distance(npc.position, source.position)).toBeGreaterThan(
        portalReach(navigation)
    )

    player.send({ type: 'use_portal', endpointId: source.id })
    expect(player.actor.locationId).toBe(CENTER_LOCATION_ID)
    expect(npc.locationId).toBe(source.locationId)
    await waitForNpcAi(() => npc.locationId === CENTER_LOCATION_ID, 1_000)
    expect(distance(npc.position, city.position)).toBeLessThan(16)
})

it('sends Kaplya through an ordinary border and back home once the leader dies', async () => {
    const { player, npc, room, east } = fixture('npc_magic_slime_1')
    for (const entry of room.snapshot(room.gameplayNow(), east.id).characters) {
        if (entry.faction === 'monsters') {
            existingNpc(room, entry.id).tags.add('offline')
        }
    }
    npc.position = { x: 232, y: 168 }
    player.actor.position = { x: 250, y: 168 }
    room.start()
    await requestFollow(player, npc)
    player.send({ type: 'move_input', axis: { x: 1, y: 0 } })
    await waitForNpcAi(() => player.actor.locationId === east.id, 3_000)
    player.send({ type: 'move_input', axis: { x: 0, y: 0 } })
    await waitForNpcAi(() => npc.locationId === east.id, 5_000)
    player.actor.applyDamage(player.actor.hp, room.gameplayNow())
    await vi.advanceTimersByTimeAsync(100)
    expect(npc.soul.companion?.leaderId).toBeNull()
    expect(npc.locationId).toBe(east.id)
    await waitForNpcAi(() => npc.locationId === CENTER_LOCATION_ID, 6_000)
    await waitForNpcAi(() => !kaplyaSafetyActive(npc), 12_000)
    expect(npc.locationId).toBe(CENTER_LOCATION_ID)
    expect(npc.soul.companion?.leaderId).toBeNull()
})

it('lets visible danger interrupt Kaplya’s route and increases separation from it', async () => {
    const { npc, room, east } = fixture('npc_magic_slime_1')
    const enemyId = room
        .snapshot(room.gameplayNow(), east.id)
        .characters.find((actor) => actor.creatureType === 'ooze')?.id
    const enemy = existingNpc(room, enemyId ?? '')
    npc.position = { x: 112, y: 96 }
    enemy.position = { x: 160, y: 96 }
    enemy.locationId = CENTER_LOCATION_ID
    enemy.tags.add('offline')
    enemy.stunUntil = room.gameplayNow() + 10_000
    room.start()
    expect(
        room.decideForAgent(npc.id, {
            type: 'move_to',
            target: { x: 200, y: 96 },
        }).accepted
    ).toBe(true)
    enemy.tags.delete('offline')
    const before = distance(npc.position, enemy.position)
    await vi.advanceTimersByTimeAsync(500)
    expect(kaplyaSafetyActive(npc)).toBe(true)
    expect(distance(npc.position, enemy.position)).toBeGreaterThan(before)
    expect(npc.pendingAttack).toBeUndefined()
})

function branDuel(kind: 'slime' | 'skeleton', gap: number) {
    const { player, npc, room, east } = fixture('npc_veteran_1')
    npc.locationId = east.id
    player.actor.position = { x: 32, y: 32 }
    player.actor.locationId = east.id
    return { player, npc, room, ...prepareDuel(room, npc, kind, gap) }
}

it.each([false, true])(
    'keeps the sword when another enemy can strike past the nearest stunned target (guard: %s)',
    async (onGuard) => {
        const duel = branDuel('slime', 16)
        const { npc, room, target, skeleton: other } = duel
        const start = npc.position.x
        if (onGuard) {
            duel.guard(duel.player.actor)
        }
        target.stunUntil = room.gameplayNow() + 10_000
        other.tags.delete('offline')
        other.position = { x: npc.position.x - 18, y: npc.position.y }
        room.start()
        await vi.advanceTimersByTimeAsync(100)
        expect(equipmentChangeFor(npc)).toBeUndefined()
        expect(npc.combat.sequence).toBe(1)
        if (onGuard) {
            expect(npc.position.x).toBeLessThan(start)
        }
    }
)

it.each([18, 80])(
    'keeps fighting an active skeleton approaching from %i pixels',
    async (gap) => {
        vi.mocked(Math.random).mockReturnValue(0.6)
        const { npc, room, target } = branDuel('skeleton', gap)
        target.equipment.weapon = createItemInstance('simple_sword')
        room.start()
        await vi.advanceTimersByTimeAsync(100)
        expect(equipmentChangeFor(npc)?.itemId).toBe(
            gap === 18 ? undefined : 'simple_bow'
        )
        await vi.advanceTimersByTimeAsync(3500)
        expect(npc.combat.hpDamageSequence).toBeGreaterThan(0)
        expect(npc.equipment.weapon?.itemId).toBe('old_sword')
        expect(target.hp).toBeLessThan(100)
        expect(npc.combat.sequence).toBeGreaterThan(1)
    }
)

it('lets Bran step into sword reach on guard and return to his post when the skeleton backs away', async () => {
    vi.mocked(Math.random).mockReturnValue(0.6)
    const { player, npc, room, target, guard } = branDuel('skeleton', 54)
    target.equipment.weapon = createItemInstance('simple_sword')
    const post = { ...npc.position }
    guard(player.actor)
    room.start()
    await waitForNpcAi(() => target.combat.hpDamageSequence >= 2, 3000)
    expect(npc.combat.hpDamageSequence).toBeGreaterThan(0)
    expect(npc.equipment.weapon?.itemId).toBe('old_sword')
    expect(target.hp).toBeLessThan(100)
    expect(npc.combat.sequence).toBeGreaterThan(1)
    expect(distance(npc.position, post)).toBeGreaterThan(0)
    expect(distance(npc.position, post)).toBeLessThanOrEqual(
        room.navigationFor(npc).grid.tileWidth
    )

    target.position = { x: post.x + 54, y: post.y }
    target.stunUntil = room.gameplayNow() + 3000
    await vi.advanceTimersByTimeAsync(1000)
    expect(npc.soul.companion?.order).toBe('guard')
    expect(npc.position).toEqual(post)
    expect(npc.hasPath()).toBe(false)
})

it('keeps fighting when Bran runs out of energy while holding a bow under attack', async () => {
    vi.mocked(Math.random).mockReturnValue(0.6)
    const { npc, room, target } = branDuel('skeleton', 18)
    target.equipment.weapon = createItemInstance('simple_sword')
    drawBow(npc)
    npc.energy = 10
    room.start()
    await vi.advanceTimersByTimeAsync(300)
    expect(npc.combat.sequence).toBe(1)
    expect(npc.energy).toBeLessThan(10)
    const start = { ...npc.position }
    await vi.advanceTimersByTimeAsync(1800)
    expect(npc.position).not.toEqual(start)
    await waitForNpcAi(() => npc.combat.sequence > 1, 5_000)
    expect(npc.equipment.weapon).toBeUndefined()
    expect(npc.locationId).toBe(target.locationId)
})

it.each([false, true])(
    'attacks after an interrupted sword swap with an empty bow (full bag: %s)',
    async (full) => {
        vi.mocked(Math.random).mockReturnValue(0.6)
        const { npc, room, target } = branDuel('skeleton', 48)
        const arrows = drawBow(npc)
        npc.inventory.splice(npc.inventory.indexOf(arrows), 1)
        while (full && npc.inventory.length < INVENTORY_CAPACITY) {
            npc.inventory.push(createItemInstance('boots'))
        }
        room.start()
        await vi.advanceTimersByTimeAsync(100)
        expect(equipmentChangeFor(npc)?.itemId).toBe('old_sword')
        await waitForNpcAi(() => npc.combat.hpDamageSequence > 0, 2_000)
        if (full) {
            // An ally creates time for the longer swap without freeing any bag slots.
            target.stunUntil = room.gameplayNow() + 8_000
        }
        await waitForNpcAi(() => target.combat.hpDamageSequence > 0, 6_000)
        expect(npc.locationId).toBe(target.locationId)
        expect(npc.equipment.weapon?.itemId).toBe(
            full ? 'old_sword' : undefined
        )
    }
)

it('switches to melee when a distant shot is too expensive', async () => {
    const { npc, room, target } = branDuel('slime', 48)
    target.stunUntil = room.gameplayNow() + 10_000
    drawBow(npc)
    npc.energy = 0
    room.start()
    await vi.advanceTimersByTimeAsync(3100)
    expect(npc.equipment.weapon?.itemId).toBe('old_sword')
    expect(target.hp).toBeLessThan(100)
})

it('chooses a free stack after the last wooden arrow, respecting recovery and reserves', async () => {
    const { npc, room, target } = branDuel('slime', 48)
    target.stunUntil = room.gameplayNow() + 10_000
    const wood = drawBow(npc)
    wood.quantity = 1
    const pledged = createItemInstance('iron_arrow', 10)
    const free = createItemInstance('iron_arrow', 10)
    npc.inventory.push(pledged, free)
    expect(
        new RewardReservations().reserve(
            'pledge',
            { inventory: npc.inventory, wallet: { gold: 0 } },
            0,
            [{ instanceId: pledged.instanceId, quantity: 10 }]
        )
    ).toBe(true)
    const command = vi.spyOn(room, 'requestInventoryAction')
    room.start()
    await waitForNpcAi(() => npc.combat.selectedArrow === 'wooden_arrow', 500)
    expect(command).not.toHaveBeenCalled()
    await waitForNpcAi(() => npc.combat.selectedArrow === 'iron_arrow', 1500)
    expect(command).toHaveBeenCalledWith(
        npc,
        {
            type: 'inventory_action',
            action: 'select_ammo',
            itemInstanceId: free.instanceId,
        },
        expect.any(Number)
    )
    await waitForNpcAi(() => free.quantity === 9, 500)
    expect(pledged.quantity).toBe(10)
    expect(npc.equipment.weapon?.itemId).toBe('simple_bow')
})

it('makes a real ranged attack with Bran and a real melee attack once the enemy closes', async () => {
    const { player, npc, room, target } = branDuel('slime', 80)
    target.stunUntil = room.gameplayNow() + 10_000
    expect(hasStar(npc, 'blade.root')).toBe(true)
    expect(hasStar(npc, 'arrow.root')).toBe(true)
    room.start()
    await waitForNpcAi(() => npc.pendingAttack?.abilityId === 'shot', 4_000)
    expect(npc.equipment.weapon?.itemId).toBe('simple_bow')
    await waitForNpcAi(() => target.hp < 100, 1_000)
    expect(
        npc.inventory.find((item) => item.itemId === 'wooden_arrow')?.quantity
    ).toBe(29)
    target.tags.add('offline')
    await vi.advanceTimersByTimeAsync(1_500)
    target.tags.delete('offline')
    target.position = { x: npc.position.x + 8, y: npc.position.y }
    await waitForNpcAi(
        () =>
            player.sent.some(
                (message) =>
                    message.type === 'event' &&
                    message.event.kind === 'attack' &&
                    message.event.actorId === npc.id &&
                    message.event.abilityId === undefined
            ),
        4_000
    )
    expect(npc.equipment.weapon?.itemId).toBe('old_sword')
})
