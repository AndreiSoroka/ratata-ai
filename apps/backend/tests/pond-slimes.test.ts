import assert from 'node:assert/strict'

import {
    CENTER_LOCATION_ID,
    distanceToInteractionAreas,
    type Vector2,
} from '@my-game-ratata/contracts'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { resolveCharacterDamage } from '../src/game/abilityDamage'
import { GameCharacter } from '../src/game/character'
import { CompanionService } from '../src/game/companions'
import { loadNavigationService } from '../src/game/navigation'
import { pondShores, PondSlimes } from '../src/game/pondSlimes'
import type { GameRoom } from '../src/game/room'
import { createSupportNpcs } from '../src/game/supportNpcs'
import { createWildAnimalAt } from '../src/game/wildlifeSpawns'
import { readWorkerActivity } from '../src/game/workerActivityState'
import { type LocationState, WorldLocations } from '../src/game/worldLocations'
import type { WorldObjectDefinition } from '../src/game/worldObjectData'
import { WorldObjects } from '../src/game/worldObjects'
import { createCityTestRoom } from './cityRoomFixture'
import { joinScenarioRoom } from './scenarioRoomHelpers'

const id = 'map-3-2'
const first = 'map-3-2:water:pond:71:8'
const second = 'map-3-2:water:pond:19:43'
const near = (x: number) => ({ x, y: 184 })
let room: GameRoom | undefined

beforeEach(() => {
    vi.stubGlobal('Bun', { env: {} })
    vi.useFakeTimers()
    vi.setSystemTime(10_000)
})
afterEach(() => {
    room?.stop()
    room = undefined
    vi.unstubAllGlobals()
    vi.useRealTimers()
})

function setup() {
    const random = vi.fn(() => 0)
    const clock = { now: Date.now() }
    const game = createCityTestRoom(undefined, {
        pondSlimeRandom: random,
        worldClock: () => clock.now,
    })
    room = game
    const player = joinScenarioRoom(game, 'Смотритель')
    player.actor.locationId = id
    player.actor.position = near(1068)
    const slimes = () =>
        game
            .charactersFor(player.actor)
            .filter((a) => a.archetype === 'slime' && a.faction === 'monsters')
    const step = (ms = 50) => {
        clock.now += ms
        vi.advanceTimersByTime(50)
    }
    const drink = (objectId = first) =>
        player.send({ type: 'world_interact', objectId })
    return { game, player, random, slimes, step, drink, clock }
}

function setupPond(
    location: LocationState,
    ponds: WorldObjectDefinition[],
    spawnPosition: Vector2
) {
    const visitor = new GameCharacter({
        id: 'player',
        nickname: 'Player',
        archetype: 'human',
        controllerKind: 'network_player',
        faction: 'peaceful',
        locationId: location.description.id,
        spawnPosition,
    })
    const characters = new Map([[visitor.id, visitor]])
    const random = vi.fn(() => 0)
    const encounters = new PondSlimes(
        location,
        ponds,
        {
            characters,
            controllers: new Map(),
            companions: new CompanionService(),
            onRegistered: () => undefined,
        },
        random
    )
    return { characters, encounters, random, visitor }
}

it('gives every country map drinking water and each pond a free shore for slimes', () => {
    const world = new WorldLocations(loadNavigationService(CENTER_LOCATION_ID))
    const objects = new WorldObjects()
    for (const location of world.locations.values()) {
        const { description, navigation } = location
        const ponds = objects.ponds(description.id)
        if (description.id !== CENTER_LOCATION_ID) {
            expect(ponds.length, description.id).toBeGreaterThan(0)
        }
        for (const pond of ponds) {
            const shores = pondShores(location, pond)
            expect(shores.length, pond.id).toBeGreaterThan(0)
            for (const shore of shores) {
                expect(
                    navigation.isSolidTile(navigation.worldToTile(shore))
                ).toBe(false)
                expect(
                    distanceToInteractionAreas(
                        shore,
                        pond.interactionAreas ?? []
                    )
                ).toBe(8)
            }
            const { characters, encounters, visitor } = setupPond(
                location,
                ponds,
                shores[0] ?? near(0)
            )
            encounters.drink(visitor, pond.id, 1000)
            const slime = [...characters.values()].find(
                (c) => c.archetype === 'slime'
            )
            assert(slime !== undefined, pond.id)
            expect(shores).toContainEqual(slime.position)
            expect(slime.position).not.toEqual(visitor.position)
            expect(slime.config.combat).toMatchObject({
                minDamage: 12,
                maxDamage: 24,
            })
            expect(slime.progression.slime?.starterStars).toBe(
                description.dangerLevel
            )
        }
    }
})

it('gives Kaplya and human-controlled slimes the same increased base attack', () => {
    const navigation = loadNavigationService(CENTER_LOCATION_ID)
    const kaplya = createSupportNpcs(navigation, new CompanionService(), {
        cityState: () => 'active',
    }).find(({ character }) => character.id === 'npc_magic_slime_1')?.character
    const player = new GameCharacter({
        id: 'player',
        nickname: 'Player',
        archetype: 'slime',
        controllerKind: 'network_player',
        spawnPosition: near(0),
    })
    for (const actor of [kaplya, player]) {
        expect(actor?.config.combat).toMatchObject({
            minDamage: 12,
            maxDamage: 24,
        })
    }
})

it('never relocates a blocked encounter to a different pond or unmarked land', () => {
    const { game, player, drink, random, slimes } = setup()
    const nav = game.navigationFor(player.actor)
    const shores =
        nav.grid.encounters?.slimeHabitats.filter(
            ({ water }) => water.y < 240
        ) ?? []
    expect(shores.length).toBeGreaterThan(0)
    nav.setResourceObstacles(
        shores.map(({ x, y }) => ({
            x: x - 8,
            y: y - 8,
            width: 16,
            height: 16,
        }))
    )
    player.actor.position = near(1088)
    drink()
    expect(random).toHaveBeenCalledTimes(1)
    expect(slimes()).toEqual([])
})

it('ignores hares and wolves crossing the shore before a player approaches', () => {
    const world = new WorldLocations(loadNavigationService(CENTER_LOCATION_ID))
    const location = world.get(id)
    const from = near(1055)
    const to = near(1072)
    const { characters, encounters, random, visitor } = setupPond(
        location,
        new WorldObjects().ponds(id),
        to
    )
    for (const species of ['hare', 'wolf'] as const) {
        const { character } = createWildAnimalAt(
            location.description,
            species,
            1,
            to
        )
        const move = encounters.movementFor(character, 1000)
        move?.({ from, to })
        move?.({ from: to, to: from })
        move?.({ from, to })
        expect(random, species).not.toHaveBeenCalled()
    }
    encounters.movementFor(visitor, 1000)?.({ from, to })
    expect(random).toHaveBeenCalledTimes(1)
    expect(
        [...characters.values()].filter((c) => c.archetype === 'slime')
    ).toHaveLength(1)
})

it('counts only a resolved entrance, consumes failed attempts and rearms strictly beyond 64 pixels', () => {
    const { game, player, random, slimes, step } = setup()
    game.start()
    random.mockReturnValueOnce(0.1).mockReturnValue(0.09999)
    step()
    expect(random).not.toHaveBeenCalled()
    const { actor } = player
    const go = (x: number) => {
        player.send({ type: 'move_to', target: near(x) })
        for (let i = 0; i < 20 && Math.abs(actor.position.x - x) > 0.01; i++) {
            step()
        }
        expect(actor.position.x).toBeCloseTo(x)
    }
    go(1072)
    expect(random).toHaveBeenCalledTimes(1)
    go(1080)
    go(1056)
    go(1073)
    expect(random).toHaveBeenCalledTimes(1)
    expect(slimes()).toEqual([])
    go(1055)
    go(1073)
    expect(random).toHaveBeenCalledTimes(2)
    expect(slimes()).toHaveLength(1)
})

it('rolls separately on a successful sip only, with a 35% threshold and a local danger cap', () => {
    const { player, random, slimes, drink, clock } = setup()
    random.mockReturnValueOnce(0.35).mockReturnValue(0.34999)
    drink()
    expect(random).not.toHaveBeenCalled()
    player.actor.position = near(1112)
    drink()
    expect(random).toHaveBeenCalledTimes(1)
    expect(slimes()).toHaveLength(0)
    drink()
    expect(random).toHaveBeenCalledTimes(1)
    clock.now += 5000
    drink()
    expect(random).toHaveBeenCalledTimes(2)
    expect(slimes()).toHaveLength(1)
    expect(slimes()[0]?.position).not.toEqual(player.actor.position)
    player.actor.position = { x: 296, y: 696 }
    clock.now += 5000
    drink(second)
    expect(slimes()).toHaveLength(1)
    expect(random).toHaveBeenCalledTimes(2)
})

it('keeps a single slime per pond even with a spare slot and binds a travelling slime to its origin', () => {
    const { game, player, random, slimes, clock } = setup()
    const peer = joinScenarioRoom(game, 'Путник')
    const pond = 'map-1-1:water:pond:71:8'
    for (const visitor of [player, peer]) {
        visitor.actor.locationId = 'map-1-1'
        visitor.actor.position = near(1112)
        visitor.send({ type: 'world_interact', objectId: pond })
    }
    expect(random).toHaveBeenCalledTimes(1)
    expect(slimes()).toHaveLength(1)
    const [visitor] = slimes()
    assert(visitor !== undefined)
    visitor.locationId = 'map-1-0'
    clock.now += 5000
    player.send({ type: 'world_interact', objectId: pond })
    expect(slimes()).toHaveLength(0)
    visitor.applyDamage(visitor.hp, clock.now)
    clock.now += 5000
    player.send({ type: 'world_interact', objectId: pond })
    expect(slimes()).toHaveLength(0)
    peer.actor.position = { x: 296, y: 696 }
    peer.send({ type: 'world_interact', objectId: 'map-1-1:water:pond:19:43' })
    expect(random).toHaveBeenCalledTimes(2)
    expect(slimes()).toHaveLength(1)
})

it('resolves simultaneous approaches once and requires fresh activity after exactly ten minutes of safety', () => {
    const { game, player, random, slimes, drink, step, clock } = setup()
    const peer = joinScenarioRoom(game, 'Страж')
    peer.actor.locationId = id
    peer.actor.position = near(1068)
    player.send({ type: 'move_to', target: near(1096) })
    peer.send({ type: 'move_to', target: near(1096) })
    game.start()
    step()
    expect(random).toHaveBeenCalledTimes(1)
    expect(slimes()).toHaveLength(1)
    const [target] = slimes()
    assert(target !== undefined)
    expect(target.respawnPolicy).toBe('none')
    const deathAt = game.gameplayNow()
    const { events } = resolveCharacterDamage({
        actor: player.actor,
        target,
        now: deathAt,
        damageKind: 'physical',
        amount: 10000,
        respawnDelayMs: 15000,
    })
    game.publishEvents(events)
    step()
    expect(game.getCharacter(target.id)).toBeUndefined()
    expect(target.respawnAt).toBe(0)
    const corpses = game
        .snapshot(clock.now, id)
        .chests.filter((chest) => chest.corpse?.characterId === target.id)
    expect(corpses).toHaveLength(1)
    const corpse = corpses[0]
    assert(corpse !== undefined)
    player.actor.position = near(1096)
    player.send({ type: 'open_chest', chestId: corpse.id })
    player.send({ type: 'take_all_chest_items', chestId: corpse.id })
    expect(
        player.actor.inventory.filter((item) => item.itemId === 'slime_heart')
    ).toHaveLength(1)
    step(15_000)
    expect(slimes()).toHaveLength(0)
    step(deathAt + 599_999 - clock.now)
    drink()
    expect(random).toHaveBeenCalledTimes(1)
    step(1)
    expect(slimes()).toHaveLength(0)
    peer.actor.position = near(1096)
    peer.send({ type: 'world_interact', objectId: first })
    expect(random).toHaveBeenCalledTimes(2)
    expect(slimes()).toHaveLength(1)
    expect(slimes()[0]?.id).not.toBe(target.id)
})

it('lets a walking worker attract a slime, then report a visible threat without waiting for a hit', () => {
    const { game, clock, step, slimes } = setup()
    const worker = game.getCharacter('npc_lumberjack_1')
    assert(worker !== undefined)
    game.start()
    step()
    worker.locationId = id
    worker.position = near(1071)
    worker.setPath([near(1096)])
    step()
    expect(slimes()).toHaveLength(1)
    step(450)
    expect(worker.hp).toBe(worker.maxHp)
    expect(readWorkerActivity(worker)).toMatchObject({
        stage: 'reporting',
        danger: { observedAt: clock.now },
    })
})
