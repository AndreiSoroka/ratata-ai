import {
    CENTER_LOCATION_ID,
    FARM_LOCATION_ID,
    FARM_SUPPLY_CHESTS,
    FINAL_DEATH_SKELETON_DELAY_MS,
    GRAVE_SPAWN_INTERVAL_MS,
} from '@my-game-ratata/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { resolveCharacterDamage } from '../src/game/abilityDamage'
import { GameCharacter } from '../src/game/character'
import { CompanionService } from '../src/game/companions'
import { NavigationService } from '../src/game/navigation'
import { GameRoom } from '../src/game/room'
import {
    type CharacterRegistrationEnvironment,
    registerRoomCharacter,
} from '../src/game/roomCharacterRegistration'
import { wildlifeBehavior } from '../src/game/wildlifeBehavior'
import { WildlifePopulations } from '../src/game/wildlifePopulations'
import {
    initialWolves,
    WILDLIFE_POLICY,
    type WildSpecies,
} from '../src/game/wildlifeSpawns'
import { WORKER_REQUEST_RADIUS } from '../src/game/workerRequestData'
import { WorldLocations } from '../src/game/worldLocations'
import { WorldMaps } from '../src/game/worldMaps'
import { joinChestRoom } from './chestTestHelpers'
import { required } from './containerTestHelpers'

const minute = 60_000
beforeEach(() => {
    vi.stubGlobal('Bun', { env: {} })
    vi.useFakeTimers()
})
afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

function habitat(id = 'map-3-2', roll = 0.5) {
    const world = new WorldLocations(
        new NavigationService({
            height: 32,
            id: 'clearing',
            solid: Array<boolean>(32 * 32).fill(false),
            solidLayerNames: [],
            tileHeight: 16,
            tileWidth: 16,
            width: 32,
        })
    )
    const location = world.get(id)
    world.locations.clear()
    world.locations.set(id, location)
    const { navigation, description } = location
    const registry: CharacterRegistrationEnvironment = {
        characters: new Map(),
        controllers: new Map(),
        companions: new CompanionService(),
    }
    for (const animal of initialWolves(navigation, description)) {
        registerRoomCharacter(animal, registry)
    }
    const random = vi.fn(() => roll)
    const population = new WildlifePopulations(world, registry, 0, random)
    const living = (species: WildSpecies) =>
        [...registry.characters.values()].filter(
            (actor) => actor.alive && actor.archetype === species
        )
    const join = (name: string) => {
        const hero = new GameCharacter({
            id: name,
            nickname: name,
            locationId: id,
            archetype: 'human',
            controllerKind: 'network_player',
            faction: 'peaceful',
            spawnPosition: { x: 40, y: 40 },
        })
        registry.characters.set(name, hero)
        return hero
    }
    return { population, registry, random, navigation, living, join }
}

it('waits for a clearing instead of repopulating the farm approach', () => {
    const { living, navigation, population } = habitat(FARM_LOCATION_ID)
    const { solid, width, tileWidth, tileHeight } = navigation.grid
    const limit =
        Math.min(...FARM_SUPPLY_CHESTS.map(({ position }) => position.y)) -
        WORKER_REQUEST_RADIUS -
        wildlifeBehavior.huntTiles * tileWidth
    expect(living('wolf')).toHaveLength(2)
    // Only the approach and the first row at the sight boundary remain free.
    solid.fill(true, 0, Math.floor(limit / tileHeight) * width)
    population.advance(WILDLIFE_POLICY.wolf.growthMs)
    expect(living('wolf')).toHaveLength(2)
    expect(living('hare')).toHaveLength(5)
    solid.fill(false)
    population.advance(WILDLIFE_POLICY.wolf.growthMs + WILDLIFE_POLICY.retryMs)
    expect(living('wolf')).toHaveLength(3)
    for (const wolf of living('wolf')) {
        expect(wolf.spawnPosition.y).toBeLessThan(limit)
    }
})

it('replaces one hunted hare once, even after a second hit on the same body', () => {
    const { population, living, join } = habitat()
    const { growthMs, capacity } = WILDLIFE_POLICY.hare
    population.advance(growthMs)
    population.advance(2 * growthMs)
    expect(living('hare')).toHaveLength(capacity)
    const target = required(living('hare')[0])
    const actor = join('Hunter')
    actor.position = { ...target.position }
    const hit = {
        actor,
        target,
        amount: target.maxHp,
        damageKind: 'physical' as const,
        now: 2 * growthMs + 1,
        respawnDelayMs: 0,
    }
    expect(resolveCharacterDamage(hit).hpDamage).toBe(target.maxHp)
    expect(resolveCharacterDamage(hit).events).toEqual([])
    actor.locationId = CENTER_LOCATION_ID
    population.advance(hit.now + growthMs - 1)
    expect(living('hare')).toHaveLength(capacity - 1)
    population.advance(hit.now + growthMs)
    expect(living('hare')).toHaveLength(capacity)
    population.advance(hit.now + 2 * growthMs)
    expect(living('hare')).toHaveLength(capacity)
    expect(target.alive).toBe(false)
})

describe('wildlife populations by home map', () => {
    it.each([
        ['map-3-2', 2],
        ['map-0-0', 3],
    ] as const)(
        'grows independently up to local capacity in %s',
        (id, count) => {
            const { population, living, registry, random } = habitat(id)
            expect(living('wolf')).toHaveLength(count)
            expect(living('hare')).toHaveLength(4)
            population.advance(4 * minute - 1)
            expect(living('hare')).toHaveLength(4)
            population.advance(4 * minute)
            expect(living('hare')).toHaveLength(5)
            population.advance(8 * minute)
            expect(living('hare')).toHaveLength(6)
            population.advance(10 * minute - 1)
            expect(living('wolf')).toHaveLength(count)
            population.advance(10 * minute)
            expect(living('wolf')).toHaveLength(count + 1)
            population.advance(200 * minute)
            expect(registry.characters.size).toBe(count + 7)
            expect(registry.controllers.size).toBe(registry.characters.size)
            expect(random).not.toHaveBeenCalled()
        }
    )

    it('waits for the last connected player, never banks multiple arrivals and retries blocked terrain', () => {
        const { population, living, navigation, join } = habitat()
        const first = join('first')
        const second = join('second')
        const now = 120 * minute
        population.advance(now)
        first.locationId = CENTER_LOCATION_ID
        population.advance(now + 50)
        expect(living('wolf')).toHaveLength(2)
        expect(living('hare')).toHaveLength(4)
        second.connected = false
        navigation.grid.solid.fill(true)
        population.advance(now + 100)
        expect(living('wolf')).toHaveLength(2)
        expect(living('hare')).toHaveLength(4)
        navigation.grid.solid.fill(false)
        population.advance(now + 1100)
        population.advance(now + 1100)
        expect(living('wolf')).toHaveLength(3)
        expect(living('hare')).toHaveLength(5)
        const arrival = living('wolf').at(-1)
        expect(arrival?.lifeStartedAt).toBe(now + 1100)
        expect(arrival?.satietyReserveMs).toBe(60 * minute)
        population.advance(now + 1100 + 4 * minute)
        expect(living('hare')).toHaveLength(6)
    })

    it('resets the schedule on death away from home, not on crossing the edge', () => {
        const { population, living, random } = habitat()
        const traveler = living('wolf')[0]
        if (traveler === undefined) {
            throw new Error('Missing starting wolf')
        }
        traveler.locationId = 'map-3-1'
        population.advance(10 * minute)
        population.advance(20 * minute)
        expect(living('wolf')).toHaveLength(3)
        traveler.applyDamage(traveler.maxHp, 21 * minute)
        population.advance(31 * minute - 1)
        expect(living('wolf')).toHaveLength(2)
        population.advance(31 * minute)
        expect(living('wolf')).toHaveLength(3)
        expect(
            living('wolf').every(
                (wolf) =>
                    wolf.locationId === 'map-3-2' && wolf.id !== traveler.id
            )
        ).toBe(true)
        expect(random).not.toHaveBeenCalled()
    })

    it.each([
        ['wolf', 0, 30],
        ['wolf', 0.5, 60],
        ['wolf', 0.999999999, 90],
        ['hare', 0, 15],
        ['hare', 0.5, 22.5],
        ['hare', 0.999999999, 30],
    ] as const)(
        'repopulates %s after extinction, roll %s waits %s minutes per solitary arrival',
        (species, roll, delay) => {
            const { population, living, random } = habitat('map-3-2', roll)
            const original = living(species)
            for (const actor of original) {
                actor.applyDamage(actor.maxHp, 0)
            }
            expect(random).toHaveBeenCalledTimes(2)
            const wait = minute * delay
            population.advance(wait - 1)
            expect(living(species)).toHaveLength(0)
            population.advance(wait)
            expect(living(species)).toHaveLength(1)
            population.advance(2 * wait - 1)
            expect(living(species)).toHaveLength(1)
            population.advance(2 * wait)
            expect(living(species)).toHaveLength(2)
            expect(random).toHaveBeenCalledTimes(3)
            population.advance(
                2 * wait + (species === 'wolf' ? 10 : 4) * minute
            )
            expect(living(species)).toHaveLength(3)
            expect(original.every((actor) => !actor.alive)).toBe(true)
        }
    )
})

it('keeps old graves and wildlife separate at startup and after repopulation deadlines', () => {
    let now = 1_000
    const maps = new WorldMaps({ seed: 'fortifications-browser-2026' })
    const room = new GameRoom(maps.navigation(CENTER_LOCATION_ID), {
        worldMaps: maps,
        worldClock: () => now,
        emptyWorldMode: 'always',
    })
    const locals = (id: string) =>
        [...room.characterIds()]
            .map(room.getCharacter)
            .filter((actor) => actor !== undefined)
            .filter((actor) => actor.locationId === id)
    const wolfMaps: string[] = []
    try {
        for (const { id, dangerLevel } of maps.surfaceLocations) {
            const { grid } = maps.navigation(id)
            const residents = locals(id)
            const hasUndead =
                grid.encounters?.ashRefuge !== undefined ||
                grid.dungeonPassages?.some(
                    (exit) => exit.direction === 'down'
                ) === true
            const wolves = residents.filter((a) => a.archetype === 'wolf')
            const hares = residents.filter((a) => a.archetype === 'hare')
            const guards = residents.filter((a) => a.tags.has('grave.guardian'))
            const graveCount = dangerLevel > 0 && hasUndead ? 1 : 0
            expect(grid.encounters?.graves, id).toHaveLength(graveCount)
            expect(guards, id).toHaveLength(graveCount)
            expect(guards.every((a) => a.archetype === 'skeleton')).toBe(true)
            expect(
                residents.some((a) => a.archetype === 'skeleton'),
                id
            ).toBe(graveCount > 0)
            if (dangerLevel > 0 && !hasUndead) {
                wolfMaps.push(id)
                expect([2, 3], id).toContain(wolves.length)
                expect(hares, id).toHaveLength(WILDLIFE_POLICY.hare.initial)
            } else {
                expect(wolves, id).toHaveLength(0)
                expect(hares, id).toHaveLength(0)
            }
            for (const animal of [...wolves, ...hares]) {
                expect(maps.navigation(id).surfaceAt(animal.position)).toBe(
                    'grass'
                )
                expect(animal.respawnPolicy).toBe('none')
                expect(animal.revivable).toBe(false)
            }
        }
        expect(wolfMaps).toContain('map-2-3')
        expect(wolfMaps).not.toContain('map-2-1')
        expect(maps.dungeons.length).toBeGreaterThan(0)
        for (const { id } of maps.dungeons) {
            expect(
                locals(id).some(
                    (a) => a.archetype === 'wolf' || a.archetype === 'hare'
                )
            ).toBe(false)
        }
        room.start()
        for (const delay of [
            GRAVE_SPAWN_INTERVAL_MS,
            WILDLIFE_POLICY.wolf.arrivalMaxMs,
        ]) {
            now += delay
            vi.advanceTimersByTime(50)
            for (const { id } of maps.surfaceLocations) {
                if (wolfMaps.includes(id)) {
                    expect(
                        locals(id).some((a) => a.archetype === 'skeleton'),
                        id
                    ).toBe(false)
                } else {
                    expect(
                        locals(id).some(
                            (a) =>
                                a.archetype === 'wolf' || a.archetype === 'hare'
                        ),
                        id
                    ).toBe(false)
                }
            }
        }
    } finally {
        room.stop()
    }
}, 60_000)

it('a final death raises a grave guardian on a wolf map while wildlife keeps growing', () => {
    let now = 1_000
    const room = new GameRoom(undefined, {
        worldClock: () => now,
        emptyWorldMode: 'always',
    })
    const id = 'map-2-3'
    const locals = () => room.snapshot(now, id).characters
    try {
        const { actor, socket } = joinChestRoom(room, 'Traveler')
        actor.locationId = id
        const navigation = room.navigationFor(actor)
        actor.position = navigation.tileToWorld({ x: 55, y: 35 })
        expect(room.snapshot(now, id).graves).toEqual([])
        actor.applyDamage(actor.hp, now)
        room.handleMessage(socket, '{"type":"abandon_life"}')
        expect(room.snapshot(now, id).graves).toMatchObject([
            { id: `final:${actor.id}`, phase: 'active' },
        ])
        room.start()
        now += FINAL_DEATH_SKELETON_DELAY_MS
        vi.advanceTimersByTime(50)
        expect(locals().filter((a) => a.archetype === 'skeleton')).toHaveLength(
            1
        )
        now += WILDLIFE_POLICY.hare.growthMs
        vi.advanceTimersByTime(50)
        expect(locals().filter((a) => a.archetype === 'hare')).toHaveLength(
            WILDLIFE_POLICY.hare.initial + 1
        )
    } finally {
        room.stop()
    }
})
