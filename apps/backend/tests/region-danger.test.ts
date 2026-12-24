import {
    CENTER_LOCATION_ID,
    encounterDifficulty,
    GRID_SIZE,
    REGION_NAME,
    WORLD_LOCATION_DEFINITIONS,
} from '@my-game-ratata/contracts'
import { describe, expect, it } from 'vitest'

import { createAdventureResourceNodes } from '../src/game/adventureResources'
import { GameCharacter } from '../src/game/character'
import { CHARACTER_CONFIG } from '../src/game/characterConfig'
import { NavigationService } from '../src/game/navigation'
import { slimeBonuses } from '../src/game/slimeProgression'
import { createSkeleton, createSlime } from '../src/game/spawns'
import { WorldLocations } from '../src/game/worldLocations'
import {
    applyEncounterDifficulty,
    createLocationEnemies,
} from '../src/game/worldSpawns'
import { withDungeonEntrance } from './wildernessFixture'

function openMap(id = 'region-test'): NavigationService {
    return new NavigationService({
        id,
        width: 96,
        height: 80,
        tileWidth: 16,
        tileHeight: 16,
        solid: new Array<boolean>(96 * 80).fill(false),
        solidLayerNames: [],
    })
}

describe('Novogorod region definition and danger', () => {
    it('has one safe center, twenty-four outer locations and material sources everywhere', () => {
        const world = new WorldLocations(openMap())
        expect(world.locations.size).toBe(GRID_SIZE * GRID_SIZE)
        expect(world.get().description).toMatchObject({
            id: CENTER_LOCATION_ID,
            name: 'Новогород',
            regionName: REGION_NAME,
            dangerLevel: 0,
            biome: 'city',
        })
        expect(
            WORLD_LOCATION_DEFINITIONS.filter(
                (location) => location.dangerLevel === 0
            )
        ).toHaveLength(1)
        const nodes = createAdventureResourceNodes()
        expect(nodes).toHaveLength(GRID_SIZE * GRID_SIZE * 9 + 1)
        for (const location of WORLD_LOCATION_DEFINITIONS) {
            expect(location.dangerLevel).toBe(
                Math.abs(location.column - 2) + Math.abs(location.row - 2)
            )
            const local = nodes.filter(
                (node) => node.locationId === location.id
            )
            expect(local.filter((node) => node.kind === 'fiber')).toHaveLength(
                1
            )
            expect(local.filter((node) => node.kind === 'herbs')).toHaveLength(
                location.id === CENTER_LOCATION_ID ? 9 : 8
            )
            if (location.dangerLevel === 0) {
                expect(createLocationEnemies(openMap(), location)).toEqual([])
            }
        }
    })
})

describe('wilderness encounter tiers and travel', () => {
    it('increases population and preopens slime combat stars with distance', () => {
        let previousCount = 0
        const starterSkeletonStats =
            createSkeleton(openMap()).character.snapshot(0).stats
        for (const dangerLevel of [1, 2, 3, 4]) {
            const location = WORLD_LOCATION_DEFINITIONS.find(
                (candidate) => candidate.dangerLevel === dangerLevel
            )
            if (location === undefined) {
                throw new Error('Missing danger band')
            }
            const monsters = createLocationEnemies(
                withDungeonEntrance(openMap(location.id)),
                location
            )
            const skeletons = monsters.filter(
                ({ character }) => character.archetype === 'skeleton'
            )
            const { character: slime } = createSlime(openMap(location.id))
            applyEncounterDifficulty(slime, location)
            const slimeStats = slime.snapshot(0).stats
            const total = encounterDifficulty(dangerLevel).enemyCount
            expect(total).toBeGreaterThan(previousCount)
            expect(skeletons.length).toBe(Math.ceil(total / 2))
            expect(monsters).toEqual(skeletons)
            expect(skeletons.length).toBeGreaterThan(0)
            for (const { character } of skeletons) {
                expect(character.maxHp).toBe(50)
                expect(character.hp).toBe(50)
                expect(character.snapshot(0).stats).toEqual(
                    starterSkeletonStats
                )
            }
            expect(slime.maxHp).toBe(50)
            expect(slime.hp).toBe(50)
            expect(slime.progression.masteries.slime.level).toBe(0)
            expect(slime.progression.slime?.starterStars).toBe(dangerLevel)
            expect(slimeBonuses(slime)).toMatchObject({
                damageMultiplier: dangerLevel === 4 ? 1.5 : 1.2,
                slowFraction: dangerLevel >= 2 ? 0.1 : 0,
                recoveryPerSecond: dangerLevel >= 3 ? 0.2 : 0,
                maxHpMultiplier: 1,
                magicResistance: 0,
                poisonDamage: 0,
            })
            expect(slimeStats.minDamage).toBe(dangerLevel === 4 ? 18 : 14)
            previousCount = total
        }
        expect(CHARACTER_CONFIG.skeleton.combat.maxHp).toBe(10)
        expect(
            CHARACTER_CONFIG.skeleton.combat.damageMultiplier
        ).toBeUndefined()
    })

    it('retains spawn origin and starter stats when a skeleton respawns after traveling', () => {
        const location = WORLD_LOCATION_DEFINITIONS[0]
        if (location === undefined) {
            throw new Error('Missing location')
        }
        const character = createLocationEnemies(
            withDungeonEntrance(openMap(location.id)),
            location
        )[0]?.character
        if (character === undefined) {
            throw new Error('Missing skeleton')
        }
        const maxHp = character.maxHp
        const damage = character.snapshot(0).stats.minDamage
        character.locationId = 'map-1-0'
        character.position = { x: 40, y: 40 }
        character.applyDamage(character.hp, 1_000)
        character.queueRespawn(1_000, 15_000)
        character.tickTimedState(16_000)
        expect(character.alive).toBe(true)
        expect(character.locationId).toBe(location.id)
        expect(character.position).toEqual(character.spawnPosition)
        expect(character.hp).toBe(maxHp)
        expect(character.snapshot(16_000).stats.minDamage).toBe(damage)
    })

    it('guards city entrances by faction while letting a peaceful creature enter normally', () => {
        const world = new WorldLocations(openMap())
        const monster = new GameCharacter({
            archetype: 'slime',
            controllerKind: 'mob1',
            faction: 'monsters',
            id: 'monster',
            nickname: 'Monster',
            locationId: 'map-1-2',
            spawnPosition: { x: 1528, y: 648 },
        })
        const before = { ...monster.position }
        expect(world.travel(monster, { x: 1, y: 0 })).toEqual({
            text: 'Стража Новогорода не пропускает враждебных существ.',
            textMessage: { key: 'authored.world.cityEntryDenied' },
        })
        expect(monster.locationId).toBe('map-1-2')
        expect(monster.position).toEqual(before)
        expect(world.travel(monster, { x: 1, y: 0 })).toBeUndefined()
        const friendly = new GameCharacter({
            archetype: 'slime',
            controllerKind: 'scripted',
            faction: 'peaceful',
            id: 'friend',
            nickname: 'Friend',
            locationId: 'map-1-2',
            spawnPosition: before,
        })
        world.travel(friendly, { x: 1, y: 0 })
        expect(friendly.locationId).toBe(CENTER_LOCATION_ID)
    })
})
