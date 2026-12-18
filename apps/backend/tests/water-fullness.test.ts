import {
    CENTER_LOCATION_ID,
    SATIETY_DURATION_MS,
    WATER_SATIETY,
} from '@my-game-ratata/contracts'
import { expect, it, vi } from 'vitest'

import { AdventureService } from '../src/game/adventure'
import { GameCharacter } from '../src/game/character'
import { satietyPoints } from '../src/game/characterHunger'
import { restoreCharacter } from '../src/game/characterRecovery'
import {
    observeCharacterCombat,
    observeCombatEvents,
} from '../src/game/combatObservation'
import { advanceCharacter } from '../src/game/movement'
import { handleMovementCommand } from '../src/game/movementActions'
import { NavigationService } from '../src/game/navigation'
import type { WorldObjectDefinition } from '../src/game/worldObjectData'

const byWater = { x: 72, y: 88 }
const sources = {
    clean: CENTER_LOCATION_ID,
    spring: 'dungeon-test-spring',
    pond: 'map-2-3',
} as const
type Source = keyof typeof sources

function character(id: string): GameCharacter {
    return new GameCharacter({
        id,
        nickname: id,
        archetype: 'human',
        controllerKind: 'network_player',
        spawnPosition: byWater,
        spawnedAt: 1_000,
    })
}

function fixture(waterRandom: () => number = () => 1) {
    const actor = character('drinker')
    const navigation = new NavigationService({
        id: 'water-test',
        width: 24,
        height: 24,
        tileWidth: 16,
        tileHeight: 16,
        solidLayerNames: [],
        solid: Array<boolean>(576).fill(false),
    })
    const worldObjects = (Object.keys(sources) as Source[]).map(
        (source): WorldObjectDefinition => ({
            id: source,
            locationId: sources[source],
            kind: 'water',
            name: 'Вода',
            text: '',
            bounds: { x: 64, y: 64, width: 16, height: 16 },
            waterSource: source,
        })
    )
    const service = new AdventureService({ worldObjects, waterRandom })
    const drink = (now: number, source: Source = 'clean') => {
        actor.locationId = sources[source]
        return service.handle(
            actor,
            { type: 'world_interact', objectId: source },
            [actor],
            navigation,
            now
        )
    }
    const notice = () =>
        service.snapshot(actor.id, actor.locationId, actor).noticeMessage
    return { actor, navigation, drink, notice }
}

it('counts accepted full-resource drinks across sources and locations through the exact minute boundary', () => {
    const roll = vi.fn(() => 0)
    const { actor, drink, navigation, notice } = fixture(roll)
    expect(drink(1_000, 'clean')).toMatchObject([{ kind: 'water_drink' }])
    expect(notice()).toMatchObject({ key: 'authored.world.drinkFull' })
    expect(drink(31_000, 'spring')).toMatchObject([{ kind: 'water_drink' }])
    expect(actor.snapshot(31_000)).not.toHaveProperty('waterFullnessUntil')

    actor.energy = 20
    actor.satietyReserveMs = SATIETY_DURATION_MS / 2
    const events = drink(61_000, 'pond')
    expect(events).toMatchObject([
        {
            kind: 'water_drink',
            textMessage: { key: 'authored.world.drinkRestore' },
        },
    ])
    expect(events[0]?.textMessage).not.toHaveProperty('following')
    expect(actor.energy).toBe(60)
    expect(satietyPoints(actor)).toBe(50 + WATER_SATIETY)
    expect(roll).toHaveBeenCalledTimes(1)
    expect(notice()).toMatchObject({
        following: [
            { key: 'authored.world.drinkPoison' },
            { key: 'authored.world.drinkOverfilled' },
        ],
    })

    const snapshot = actor.snapshot(61_000)
    expect(snapshot).toMatchObject({
        waterFullnessUntil: 91_000,
        pondPoisonUntil: 361_000,
    })
    const bystander = character('bystander')
    bystander.locationId = actor.locationId
    const view = {
        observer: bystander,
        navigation,
        now: 61_000,
        getCharacter: (id: string) => (id === actor.id ? actor : bystander),
    }
    expect(actor.snapshot(61_000, false)).not.toHaveProperty(
        'waterFullnessUntil'
    )
    expect(observeCharacterCombat(snapshot, actor, view)).not.toHaveProperty(
        'waterFullnessUntil'
    )
    expect(observeCombatEvents(events, view)).toMatchObject([
        {
            kind: 'water_drink',
            textMessage: { key: 'authored.world.drinkObserved' },
        },
    ])
})

it('ignores rejected attempts and drops a successful drink after the minute boundary', () => {
    const roll = vi.fn(() => 1)
    const { actor, drink, notice } = fixture(roll)
    drink(1_000)
    expect(drink(5_999, 'pond')).toEqual([])
    expect(notice()).toMatchObject({ key: 'authored.world.drinkWait' })
    actor.position = { x: 300, y: 300 }
    expect(drink(6_000, 'pond')).toEqual([])
    expect(notice()).toMatchObject({ key: 'authored.world.outOfReach' })
    expect(roll).not.toHaveBeenCalled()
    actor.position = { ...byWater }
    expect(drink(6_000, 'spring')).toMatchObject([{ kind: 'water_drink' }])
    expect(drink(61_001, 'pond')).toMatchObject([{ kind: 'water_drink' }])
    expect(actor.snapshot(61_001)).not.toHaveProperty('waterFullnessUntil')
    expect(drink(66_001)).toMatchObject([{ kind: 'water_drink' }])
    expect(actor.snapshot(66_001)).not.toHaveProperty('waterFullnessUntil')
    drink(71_001)
    expect(actor.snapshot(71_001).waterFullnessUntil).toBe(101_001)
})

it('blocks repeat drinking until the exact deadline without extending the effect or restoring resources', () => {
    const roll = vi.fn(() => 1)
    const { actor, drink, notice } = fixture(roll)
    for (const at of [1_000, 6_000, 11_000]) {
        drink(at)
    }
    actor.energy = 0
    actor.satietyReserveMs = SATIETY_DURATION_MS / 2
    expect(drink(40_999, 'pond')).toEqual([])
    expect(notice()).toMatchObject({ key: 'authored.world.drinkStillFull' })
    expect(roll).not.toHaveBeenCalled()
    expect(actor.energy).toBe(0)
    expect(satietyPoints(actor)).toBe(50)
    expect(actor.snapshot(40_999).waterFullnessUntil).toBe(41_000)
    expect(actor.snapshot(41_000)).not.toHaveProperty('waterFullnessUntil')
    expect(drink(41_000)).toMatchObject([{ kind: 'water_drink' }])
    expect(drink(46_000)).toMatchObject([{ kind: 'water_drink' }])
    expect(actor.snapshot(46_000)).not.toHaveProperty('waterFullnessUntil')
    drink(51_000)
    expect(actor.snapshot(51_000).waterFullnessUntil).toBe(81_000)
})

it.each([2, 3])(
    'starts a new water history after death following %i drinks',
    (count) => {
        const { actor, drink } = fixture()
        for (let index = 0; index < count; index += 1) {
            drink(1_000 + 5_000 * index)
        }
        actor.applyDamage(actor.hp, 12_000)
        expect(drink(12_001)).toEqual([])
        expect(actor.snapshot(12_001)).not.toHaveProperty('waterFullnessUntil')
        restoreCharacter(actor, 13_000, false)
        expect(actor.snapshot(13_000)).not.toHaveProperty('waterFullnessUntil')
        expect(drink(16_000)).toMatchObject([{ kind: 'water_drink' }])
        expect(drink(21_000)).toMatchObject([{ kind: 'water_drink' }])
        expect(actor.snapshot(21_000)).not.toHaveProperty('waterFullnessUntil')
    }
)

it.each(['walking', 'path', 'sneaking', 'dash'] as const)(
    'slows %s movement by 20 percent until the server deadline',
    (mode) => {
        const { actor, drink, navigation } = fixture()
        for (const at of [1_000, 6_000, 11_000]) {
            drink(at)
        }
        const displacement = (now: number) => {
            actor.position = { ...byWater }
            if (mode === 'path') {
                actor.setPath([{ x: 150, y: byWater.y }])
            } else {
                actor.setMoveInput({ x: 1, y: 0 })
            }
            if (mode === 'sneaking') {
                handleMovementCommand(
                    actor,
                    { type: 'movement_mode', mode },
                    now - 50,
                    { navigation, characters: [actor] }
                )
            }
            if (mode === 'dash') {
                expect(
                    handleMovementCommand(actor, { type: 'dash' }, now - 50)
                ).toHaveLength(1)
            }
            advanceCharacter({ character: actor, navigation, now, deltaMs: 50 })
            return actor.position.x - byWater.x
        }
        const slowed = displacement(38_500)
        const normal = displacement(41_000)
        expect(normal).toBeGreaterThan(0)
        expect(slowed).toBeCloseTo(normal * 0.8)
    }
)
