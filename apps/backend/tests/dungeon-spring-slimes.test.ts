import assert from 'node:assert/strict'

import {
    CENTER_LOCATION_ID,
    wallFixtureApproach,
} from '@my-game-ratata/contracts'
import { afterEach, expect, it, vi } from 'vitest'

import { resolveCharacterDamage } from '../src/game/abilityDamage'
import type { GameCharacter } from '../src/game/character'
import { CompanionService } from '../src/game/companions'
import type { CharacterController } from '../src/game/controllers'
import { registerDungeonSpringSlimes } from '../src/game/dungeonSpringSlimes'
import { distance } from '../src/game/math'
import { GameRoom } from '../src/game/room'
import { createSlimeAt } from '../src/game/spawns'
import { WorldLocations } from '../src/game/worldLocations'
import { WorldMaps } from '../src/game/worldMaps'
import { isInsideDungeonPassage } from '../src/game/worldPassages'
import { joinChestRoom } from './chestTestHelpers'

const now = 10_000
const respawnMs = 600_000
const shallow = 'dungeon-debug-shallow'

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

it('allocates stable spring identities only on mixed floors and keeps their drinking and passage tiles free', () => {
    const maps = new WorldMaps({ seed: 'dungeon-832' })
    const world = new WorldLocations(
        maps.navigation(CENTER_LOCATION_ID),
        undefined,
        maps
    )
    const characters = new Map<string, GameCharacter>()
    const registration = {
        characters,
        controllers: new Map<string, CharacterController>(),
        companions: new CompanionService(),
    }
    registerDungeonSpringSlimes(world, maps, registration)
    const spawned = [...characters.values()]
    registerDungeonSpringSlimes(world, maps, registration)
    expect([...characters.values()]).toEqual(spawned)
    const deep = 'dungeon-medium-1'
    const floors = maps.dungeons.filter(({ dungeonId }) => dungeonId === deep)
    expect(
        floors.flatMap(
            ({ id }) => world.get(id).navigation.grid.dungeonSprings ?? []
        )
    ).toHaveLength(4)
    expect(spawned.length).toBeGreaterThan(0)
    for (const { dungeonId } of maps.dungeons) {
        expect(
            spawned.filter(
                ({ dungeonSpringHome }) =>
                    dungeonSpringHome?.dungeonId === dungeonId
            ).length
        ).toBeLessThanOrEqual(3)
    }

    for (const actor of spawned) {
        expect(actor.config.combat).toMatchObject({
            minDamage: 12,
            maxDamage: 24,
        })
        const { dungeonSpringHome: home, locationId, position } = actor
        assert(home !== undefined)
        const { navigation, inventory } = world.get(locationId)
        const { dungeonSprings, dungeonPassages, dungeonHazardCells, width } =
            navigation.grid
        const spring = dungeonSprings?.find(({ id }) => id === home.sourceId)
        assert(spring !== undefined)
        const tile = navigation.worldToTile(position)
        expect(actor).toMatchObject({
            archetype: 'slime',
            controllerKind: 'mob1',
            faction: 'monsters',
            alive: true,
        })
        expect(navigation.isSolidTile(tile)).toBe(false)
        expect(maps.dungeonEncounters.profile(locationId)).toBe('mixed')
        expect(dungeonHazardCells?.has(tile.y * width + tile.x)).not.toBe(true)
        expect(
            distance(position, wallFixtureApproach(spring.bounds))
        ).toBeGreaterThanOrEqual(48)
        expect(
            dungeonPassages?.some((passage) =>
                isInsideDungeonPassage(position, passage)
            )
        ).toBe(false)
        for (const chest of inventory.snapshotChests(0)) {
            expect(chest.position).not.toEqual(position)
        }
    }
})

it('keeps the debug slime defeated for ten minutes and respawns the same identity once at its spring', () => {
    vi.useFakeTimers()
    vi.setSystemTime(now)
    vi.stubGlobal('Bun', { env: {} })
    const clock = { now }
    const maps = new WorldMaps({ seed: 'spring-respawn', profile: 'debug' })
    const room = new GameRoom(maps.navigation(CENTER_LOCATION_ID), {
        worldMaps: maps,
        worldClock: () => clock.now,
    })
    try {
        const { actor: player, sent } = joinChestRoom(room, 'Spring tester')
        player.locationId = shallow
        player.position = { x: 104, y: 296 }
        const characters = () => room.snapshot(clock.now, shallow).characters
        const slime = characters().find(
            ({ archetype }) => archetype === 'slime'
        )
        assert(slime !== undefined)
        const actor = room.getCharacter(slime.id)
        assert(actor !== undefined)
        expect(actor.position).toEqual({ x: 312, y: 296 })
        const start = room.gameplayNow()
        const events = resolveCharacterDamage({
            actor: player,
            target: actor,
            amount: 10_000,
            now: start,
            damageKind: 'physical',
            respawnDelayMs: 15_000,
        }).events
        expect(events.filter(({ kind }) => kind === 'death')).toHaveLength(1)
        room.publishEvents(events)
        expect(actor).toMatchObject({
            alive: false,
            respawnAt: start + respawnMs,
            reviveUntil: 0,
        })

        room.start()
        clock.now = now + respawnMs - 1
        vi.advanceTimersByTime(50)
        expect(actor.alive).toBe(false)
        clock.now = now + respawnMs
        vi.advanceTimersByTime(50)
        expect(room.getCharacter(actor.id)).toBe(actor)
        expect(actor).toMatchObject({
            alive: true,
            locationId: shallow,
            position: actor.spawnPosition,
        })
        expect(
            characters().filter(
                ({ archetype, alive }) => archetype === 'slime' && alive
            )
        ).toHaveLength(1)
        vi.advanceTimersByTime(100)
        expect(
            sent.filter(
                (m) =>
                    m.type === 'event' &&
                    m.event.kind === 'respawn' &&
                    m.event.actorId === actor.id
            )
        ).toHaveLength(1)
    } finally {
        room.stop()
    }
})

it('keeps a dedicated debug combat slime on its standard respawn schedule', () => {
    const maps = new WorldMaps({ profile: 'debug', seed: 'surface-slime' })
    const navigation = maps.navigation(CENTER_LOCATION_ID)
    const { character: slime } = createSlimeAt(
        navigation,
        { x: 40, y: 40 },
        '_debug_combat'
    )
    slime.applyDamage(10_000, now)
    slime.queueRespawn(now, 15_000)
    expect(slime.respawnAt).toBe(now + 15_000)
    slime.tickTimedState(now + 14_999)
    expect(slime.alive).toBe(false)
    slime.tickTimedState(now + 15_000)
    expect(slime.alive).toBe(true)
})
