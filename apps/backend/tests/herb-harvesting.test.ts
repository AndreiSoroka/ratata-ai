import {
    type AdventureResourceNode,
    ARTISAN_STARS,
    CENTER_LOCATION_ID,
    HERB_ITEM_IDS,
    HERB_KINDS,
    type HerbKind,
    INVENTORY_CAPACITY,
    WORLD_LOCATION_DEFINITIONS,
} from '@my-game-ratata/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { AdventureService } from '../src/game/adventure'
import { AdventureResources } from '../src/game/adventureResources'
import { createAdventureState } from '../src/game/adventureState'
import { prepareAdventureBroadcast } from '../src/game/adventureViews'
import { GameCharacter } from '../src/game/character'
import { creditsDefeat } from '../src/game/damageEvents'
import {
    herbHarvestYield,
    herbRank,
    recordHerbHarvest,
} from '../src/game/herbalism'
import { herbKindForRoll } from '../src/game/herbPlacement'
import { advanceHerbPoison, herbContact } from '../src/game/herbPoison'
import { countInventoryItem, createItemInstance } from '../src/game/inventory'
import { NavigationService } from '../src/game/navigation'
import { playerSpawn } from '../src/game/spawns'
import { WorldMaps } from '../src/game/worldMaps'
import { enableHerbalism } from './herbalismTestFixture'
import { joinScenarioRoom, openCityScenarioRoom } from './scenarioRoomHelpers'

const regrowthMs = 20 * 60_000

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

it('filters depleted herbs once and hides species independently of observer order', () => {
    const novice = gatherer('novice')
    const expert = gatherer('expert')
    enableHerbalism(expert)
    const service = new AdventureService({
        resourceNodes: [
            { ...herbPlant('common'), id: 'harvested', remaining: 0 },
            {
                id: 'tree',
                kind: 'wood',
                locationId: CENTER_LOCATION_ID,
                position: { x: 55, y: 80 },
                remaining: 0,
            },
            herbPlant('magical'),
        ],
        worldObjects: [],
    })
    const broadcast = prepareAdventureBroadcast(
        service.resourceSnapshot(CENTER_LOCATION_ID)
    )
    const view = (actor: GameCharacter) =>
        service.snapshot(actor.id, CENTER_LOCATION_ID, actor, 0, broadcast)
            .resourceNodes
    const first = view(novice)
    const trained = view(expert)
    expect(first.map(({ id }) => id)).toEqual(['tree', 'fixture-herb'])
    expect(first[0]).toBe(trained[0])
    expect(first[1]).not.toHaveProperty('herbKind')
    expect(trained[1]?.herbKind).toBe('magical')
    expect(view(novice)).toEqual(first)
    expect(trained[1]?.herbKind).toBe('magical')
})

describe('shared herb gathering', () => {
    it('commits a single harvest and regrows at precisely 20 minutes', () => {
        const plant = herbPlant('magical')
        const resources = new AdventureResources([plant])
        const first = gatherer('first')
        const second = gatherer('second')
        const navigation = openNavigation()
        const now = 500

        resources.gather(
            first,
            createAdventureState(),
            plant.id,
            now,
            navigation
        )
        resources.gather(
            second,
            createAdventureState(),
            plant.id,
            now,
            navigation
        )
        expect(first.inventory).toEqual([
            expect.objectContaining({ itemId: HERB_ITEM_IDS.magical }),
        ])
        expect(second.inventory).toEqual([])
        expect(
            resources.snapshot(CENTER_LOCATION_ID, plant.id)[0]
        ).toMatchObject({
            phase: 'depleted',
            remaining: 0,
            readyAt: now + regrowthMs,
        })
        expect(first.progression.gatheredHerbs.has('magical')).toBe(true)
        expect(second.progression.gatheredHerbs.has('magical')).toBe(false)

        resources.update(now + regrowthMs - 1, () => navigation, [])
        expect(
            resources.snapshot(CENTER_LOCATION_ID, plant.id)[0]?.remaining
        ).toBe(0)
        resources.update(now + regrowthMs, () => navigation, [])
        expect(
            resources.snapshot(CENTER_LOCATION_ID, plant.id)[0]
        ).toMatchObject({
            phase: 'ready',
            remaining: 1,
        })
        resources.gather(
            second,
            createAdventureState(),
            plant.id,
            now + regrowthMs,
            navigation
        )
        expect(
            countInventoryItem(second.inventory, HERB_ITEM_IDS.magical)
        ).toBe(1)
    })

    it('validates scope, sight and the maximum reward before drawing a roll', () => {
        const plant = herbPlant('healing')
        const random = vi.fn(() => 0.99)
        const resources = new AdventureResources([plant], undefined, {
            random,
            drop: () => undefined,
        })
        const actor = gatherer()
        const state = createAdventureState()
        enableHerbalism(actor)
        practice(actor, 'healing', 8)
        for (let index = 0; index < INVENTORY_CAPACITY; index++) {
            actor.inventory.push(createItemInstance('wood'))
        }

        resources.gather(actor, state, plant.id, 1_000, openNavigation())
        expect(random).not.toHaveBeenCalled()
        expect(state.gatherAllowedAt).toBe(0)
        expect(actor.progression.herbPractice.healing).toBe(8)
        expect(resources.snapshot(CENTER_LOCATION_ID, plant.id)[0]).toEqual(
            plant
        )

        actor.inventory.pop()
        const navigation = openNavigation()
        navigation.grid.solid[2 * navigation.grid.width + 2] = true
        actor.position = { x: 56, y: 40 }
        resources.gather(actor, state, plant.id, 1000, navigation)
        expect(random).not.toHaveBeenCalled()
        actor.position = { ...plant.position }
        actor.locationId = 'map-1-2'
        resources.gather(actor, state, plant.id, 1000, openNavigation())
        expect(random).not.toHaveBeenCalled()
        actor.locationId = CENTER_LOCATION_ID

        resources.gather(actor, state, plant.id, 1000, openNavigation())
        expect(random).toHaveBeenCalledTimes(1)
        expect(countInventoryItem(actor.inventory, HERB_ITEM_IDS.healing)).toBe(
            1
        )
        expect(actor.progression.herbPractice.healing).toBe(9)
    })
})

describe('herbalism branch practice', () => {
    it('opens only the practiced branch and puts 15 ordinary herbs in two legal stacks', () => {
        const actor = gatherer()
        const plant = herbPlant('common')
        const resources = new AdventureResources([plant])
        recordHerbHarvest(actor, 'common')
        expect(actor.progression.herbPractice).toEqual({})
        enableHerbalism(actor)
        for (const [index, threshold] of [4, 8, 16, 28].entries()) {
            while (
                (actor.progression.herbPractice.common ?? 0) <
                threshold - 1
            ) {
                recordHerbHarvest(actor, 'common')
            }
            expect(herbRank(actor, 'common')).toBe(index)
            recordHerbHarvest(actor, 'common')
            expect(herbRank(actor, 'common')).toBe(index + 1)
        }
        practice(actor, 'magical', 28)
        expect(herbRank(actor, 'poisonous')).toBe(0)
        expect(herbRank(actor, 'healing')).toBe(0)
        expect(actor.progression.herbPractice.magical).toBeUndefined()
        expect(actor.progression.masteries.artisan.experience).toBe(0n)
        expect(
            actor.progression.constellations.opened.has(ARTISAN_STARS.hand)
        ).toBe(false)

        resources.gather(
            actor,
            createAdventureState(),
            plant.id,
            1000,
            openNavigation()
        )
        expect(actor.inventory.map(({ quantity }) => quantity)).toEqual([9, 6])
    })

    it('resolves healing and poison yields with one roll and exact boundaries', () => {
        expect(
            [0.3999, 0.4, 0.7999, 0.8].map((roll) =>
                herbHarvestYield('healing', 2, () => roll)
            )
        ).toEqual([3, 2, 2, 1])
        expect(herbHarvestYield('healing', 1, () => 0.7999)).toBe(2)
        expect(herbHarvestYield('healing', 1, () => 0.8)).toBe(1)
        expect(herbHarvestYield('poisonous', 4, () => 0.3999)).toBe(3)
        expect(herbHarvestYield('poisonous', 4, () => 0.4)).toBe(2)
    })
})

describe('automatic gathering', () => {
    it('only auto-harvests the common plant on real ordinary movement', () => {
        const room = openCityScenarioRoom()
        try {
            const { actor, send } = joinScenarioRoom(room, 'Grass Walker')
            const plant = room
                .adventureForWorkers()
                .resourceSnapshot(actor.locationId)
                .find(({ herbKind }) => herbKind === 'common')
            if (plant === undefined) {
                throw new Error('No common herb in city')
            }
            enableHerbalism(actor)
            practice(actor, 'common', 28)
            actor.position = { ...plant.position }
            vi.advanceTimersByTime(100)
            expect(
                countInventoryItem(actor.inventory, HERB_ITEM_IDS.common)
            ).toBe(0)
            send({ type: 'move_input', axis: { x: 1, y: 0 } })
            vi.advanceTimersByTime(100)
            expect(
                countInventoryItem(actor.inventory, HERB_ITEM_IDS.common)
            ).toBe(15)
            expect(actor.progression.herbPractice.common).toBe(29)
        } finally {
            room.stop()
        }
    })
})

describe('herb poison', () => {
    it('deals contact, acute and bag poison damage through armor while retaining work', () => {
        const actor = gatherer()
        const chainmail = createItemInstance('chainmail')
        actor.equipment.body = chainmail
        const interrupt = vi.fn()
        actor.interruptWork = interrupt
        const originalHp = actor.hp
        actor.inventory.push(createItemInstance(HERB_ITEM_IDS.poisonous))
        herbContact(actor, 100, 0)
        expect(actor.hp).toBe(originalHp - 3)
        expect(interrupt).toHaveBeenCalledTimes(1)
        expect(actor.snapshot(100).herbPoison).toEqual({
            burden: true,
            expiresAt: 10100,
        })
        expect(actor.snapshot(100, false).herbPoison).toBeUndefined()

        advanceHerbPoison(actor, 1100, 1000)
        expect(actor.hp).toBeCloseTo(originalHp - 4.25)
        expect(interrupt).toHaveBeenCalledTimes(1)
        herbContact(actor, 1100, 0)
        expect(actor.snapshot(1100).herbPoison?.expiresAt).toBe(11100)

        enableHerbalism(actor)
        herbContact(actor, 1200, 0)
        expect(actor.snapshot(1200).herbPoison?.expiresAt).toBe(11100)
        practice(actor, 'poisonous', 8)
        herbContact(actor, 1300, 2)
        expect(actor.snapshot(1300).herbPoison).toEqual({ expiresAt: 11100 })
        const before = actor.hp
        advanceHerbPoison(actor, 12100, 11000)
        expect(actor.hp).toBeCloseTo(before - 10)
        expect(chainmail.durability).toBe(1000)
        expect(actor.snapshot(12100).herbPoison).toBeUndefined()
    })

    it('uses uncredited death for both acute poison and a disconnected Echo carrying herbs', () => {
        const acute = gatherer('acute')
        const burdened = gatherer('burdened')
        herbContact(acute, 100, 0)
        acute.hp = 0.5
        const acuteEvents = advanceHerbPoison(acute, 1100, 1000)
        burdened.connected = false
        burdened.inventory.push(createItemInstance(HERB_ITEM_IDS.poisonous))
        burdened.hp = 0.1
        const burdenEvents = advanceHerbPoison(burdened, 1100, 1000)

        for (const [actor, events] of [
            [acute, acuteEvents],
            [burdened, burdenEvents],
        ] as const) {
            expect(actor.alive).toBe(false)
            expect(actor.respawnAt).toBeGreaterThan(1100)
            expect(events).toEqual([
                expect.objectContaining({ kind: 'death', targetId: actor.id }),
            ])
            expect(events.some(creditsDefeat)).toBe(false)
            expect(advanceHerbPoison(actor, 2100, 1000)).toEqual([])
        }
    })

    it('does not credit recovered herb damage toward Vitality despite existing hostile wounds', () => {
        const actor = gatherer()
        actor.hp -= 2
        actor.progression.constellations.hostileWound = 2
        herbContact(actor, 100, 0)
        actor.applyRegen(1000, false, true, 1100)
        expect(actor.progression.constellations.recoveryPractice).toBe(0)
        expect(actor.progression.constellations.hostileWound).toBe(2)
    })
})

describe('herb placement across the map catalog', () => {
    it('uses the weighted thresholds with poisonous plants excluded in town', () => {
        expect(
            [0, 0.4999, 0.5, 0.6999, 0.7, 0.8999, 0.9].map((roll) =>
                herbKindForRoll(roll, false)
            )
        ).toEqual([
            'common',
            'common',
            'healing',
            'healing',
            'poisonous',
            'poisonous',
            'magical',
        ])
        expect(
            [0.6249, 0.625, 0.8749, 0.875, 0.9999].map((roll) =>
                herbKindForRoll(roll, true)
            )
        ).toEqual(['common', 'healing', 'healing', 'magical', 'magical'])
    })

    it.each(['herbalism-town', 'herbalism-woods'])(
        'includes walkable plants across surface locations only for seed %s',
        (seed) => {
            const world = new WorldMaps({ seed })
            expect(world.dungeons.length).toBeGreaterThan(0)
            const nodes = world.adventureData().resourceNodes ?? []
            const dungeonIds = new Set(world.dungeons.map(({ id }) => id))
            expect(
                nodes.some(
                    (node) =>
                        node.herbKind !== undefined &&
                        dungeonIds.has(node.locationId)
                )
            ).toBe(false)
            for (const { id } of WORLD_LOCATION_DEFINITIONS) {
                const navigation = world.navigation(id)
                const start = playerSpawn(navigation, 1)
                const plants = nodes.filter(
                    (node) =>
                        node.locationId === id && node.herbKind !== undefined
                )
                const city = id === CENTER_LOCATION_ID
                const kinds = new Set(plants.map(({ herbKind }) => herbKind))
                expect(plants).toHaveLength(city ? 9 : 8)
                expect(kinds.has('poisonous')).toBe(!city)
                for (const kind of HERB_KINDS.filter(
                    (kind) =>
                        kind !== 'poisonous' && (city || kind !== 'magical')
                )) {
                    expect(kinds.has(kind)).toBe(true)
                }
                if (!city) {
                    expect(
                        plants.filter(({ herbKind }) => herbKind === 'common')
                    ).toHaveLength(4)
                }
                for (const plant of plants) {
                    expect(
                        navigation.findPathWorld(start, plant.position),
                        id
                    ).not.toEqual([])
                    expect(plant.remaining).toBe(1)
                }
            }
        }
    )
})

function gatherer(id = 'gatherer'): GameCharacter {
    return new GameCharacter({
        id,
        nickname: id,
        archetype: 'human',
        controllerKind: 'network_player',
        locationId: CENTER_LOCATION_ID,
        spawnPosition: { x: 24, y: 40 },
    })
}

function herbPlant(kind: HerbKind): AdventureResourceNode {
    return {
        id: 'fixture-herb',
        kind: 'herbs',
        herbKind: kind,
        locationId: CENTER_LOCATION_ID,
        position: { x: 24, y: 40 },
        phase: 'ready',
        remaining: 1,
    }
}

function openNavigation(): NavigationService {
    return new NavigationService({
        id: CENTER_LOCATION_ID,
        width: 8,
        height: 8,
        tileWidth: 16,
        tileHeight: 16,
        solid: new Array<boolean>(64).fill(false),
        solidLayerNames: [],
    })
}

function practice(actor: GameCharacter, kind: HerbKind, count: number): void {
    for (let index = 0; index < count; index++) {
        recordHerbHarvest(actor, kind)
    }
}
