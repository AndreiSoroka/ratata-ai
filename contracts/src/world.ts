import type { MapSummary } from './index'
import type { LocalizedMessage } from './locales'
import { type MapTextPair, worldDungeonNames } from './worldMapLabels.ts'

export const GRID_SIZE = 5
export const CENTER_LOCATION_ID = 'map-2-2'
export const QUEST_BOARD_OBJECT_ID = 'novogorod:quest-board'
export const WESTERN_RUINS_LOCATION_ID = 'map-0-2'
export const REGION_NAME = 'Земли Новогорода'
export type WorldBiome = 'city' | 'outskirts' | 'wilds' | 'dungeon'
export type DungeonSize = 'small' | 'medium' | 'large'
export type WorldDirection = 'north' | 'east' | 'south' | 'west'
export const WORLD_DIRECTIONS: Readonly<
    Record<WorldDirection, { x: number; y: number }>
> = {
    north: { x: 0, y: -1 },
    east: { x: 1, y: 0 },
    south: { x: 0, y: 1 },
    west: { x: -1, y: 0 },
}

export interface WorldLocationDefinition {
    municipalQuestGold?: number
    id: string
    name: string
    nameMessage?: LocalizedMessage
    column: number
    row: number
    dangerLevel: number
    biome: WorldBiome
}

export interface WorldLocation extends WorldLocationDefinition {
    columns: number
    rows: number
    regionName: string
    map: MapSummary
    surfaceLocationId?: string
    dungeonSize?: DungeonSize
    dungeonId?: string
    floor?: number
    floorCount?: number
}

const locationNames: ReadonlyArray<readonly MapTextPair[]> = [
    [
        ['Волчьи выси', 'Wolf Heights'],
        ['Мёртвый бор', 'Dead Pinewood'],
        ['Северная застава', 'Northern Outpost'],
        ['Костяной овраг', 'Bone Ravine'],
        ['Сумрачные утёсы', 'Gloom Cliffs'],
    ],
    [
        ['Гнилые топи', 'Rotting Fens'],
        ['Старый лес', 'Old Forest'],
        ['Северные предместья', 'Northern Outskirts'],
        ['Забытые курганы', 'Forgotten Barrows'],
        ['Каменный разлом', 'Stone Rift'],
    ],
    [
        ['Западные руины', 'Western Ruins'],
        ['Западные поля', 'Western Fields'],
        ['Новогород', 'Novogorod'],
        ['Восточные сады', 'Eastern Gardens'],
        ['Восточный тракт', 'Eastern Road'],
    ],
    [
        ['Чёрная трясина', 'Black Mire'],
        ['Пастушьи холмы', 'Shepherd Hills'],
        ['Южные хутора', 'Southern Homesteads'],
        ['Тихие пруды', 'Still Ponds'],
        ['Заброшенный форт', 'Abandoned Fort'],
    ],
    [
        ['Край изгнанников', 'Exiles’ Reach'],
        ['Пепельная пустошь', 'Ashen Wastes'],
        ['Южная застава', 'Southern Outpost'],
        ['Дальний карьер', 'Distant Quarry'],
        ['Проклятая чаща', 'Cursed Thicket'],
    ],
]

export const WORLD_LOCATION_ENGLISH_NAMES: Readonly<Record<string, string>> =
    Object.fromEntries<string>([
        ...locationNames.flatMap((names, row) =>
            names.map(
                ([, english], column) =>
                    [worldLocationId(column, row), english] as const
            )
        ),
        ...Object.entries(worldDungeonNames).map(
            ([id, [, english]]) => [id, english] as const
        ),
    ])

export function worldLocationEnglishName(id: string, fallback = id): string {
    const nameId = id.replace(/^(dungeon-.+)-floor-\d+$/u, '$1')
    return WORLD_LOCATION_ENGLISH_NAMES[nameId] ?? fallback
}

export const WORLD_LOCATION_DEFINITIONS: readonly WorldLocationDefinition[] =
    locationNames.flatMap((names, row) =>
        names.map(([name], column) => {
            const dangerLevel = Math.abs(column - 2) + Math.abs(row - 2)
            return {
                id: worldLocationId(column, row),
                name,
                column,
                row,
                dangerLevel,
                ...(dangerLevel === 0 ? { municipalQuestGold: 300 } : {}),
                biome:
                    dangerLevel === 0
                        ? 'city'
                        : dangerLevel === 1
                          ? 'outskirts'
                          : 'wilds',
            }
        })
    )

export function worldLocationId(column: number, row: number): string {
    return `map-${String(column)}-${String(row)}`
}

/** An exterior iron mine is placed two surface locations from the city. */
export function ironMineLocation(seed: string): string {
    let hash = 2166136261
    for (const character of `iron-mine:${seed}`) {
        hash = Math.imul(hash ^ character.charCodeAt(0), 16777619) >>> 0
    }
    const directions = Object.keys(WORLD_DIRECTIONS) as WorldDirection[]
    const direction = directions[hash % directions.length] ?? 'north'
    const neighbor = worldLocationNeighbor(CENTER_LOCATION_ID, direction)
    const mine =
        neighbor === undefined
            ? undefined
            : worldLocationNeighbor(neighbor.id, direction)
    if (mine === undefined) {
        throw new Error('Iron mine location lies outside the world region')
    }
    return mine.id
}

export function getWorldLocationDefinition(
    id: string
): WorldLocationDefinition | undefined {
    return WORLD_LOCATION_DEFINITIONS.find((location) => location.id === id)
}

export function worldLocationNeighbor(
    id: string,
    direction: WorldDirection
): WorldLocationDefinition | undefined {
    const current = getWorldLocationDefinition(id)
    const offset = WORLD_DIRECTIONS[direction]
    return current === undefined
        ? undefined
        : WORLD_LOCATION_DEFINITIONS.find(
              (location) =>
                  location.column === current.column + offset.x &&
                  location.row === current.row + offset.y
          )
}

export interface EncounterDifficulty {
    enemyCount: number
}

export const ENCOUNTER_DIFFICULTIES: readonly EncounterDifficulty[] = [
    { enemyCount: 0 },
    { enemyCount: 3 },
    { enemyCount: 4 },
    { enemyCount: 5 },
    { enemyCount: 6 },
]

export const WILDERNESS_AGGRO_POLICY = {
    sightRadius: 112,
    alertRadius: 160,
    alertCooldownMs: 1_000,
    alertDurationMs: 4_000,
    pursuitRadius: 240,
    spawnLeashRadius: 320,
} as const

export const POND_SLIME_POLICY = {
    approachRadius: 48,
    resetRadius: 64,
    approachChance: 0.1,
    drinkChance: 0.35,
    restMs: 10 * 60_000,
} as const

export function encounterDifficulty(dangerLevel: number): EncounterDifficulty {
    return (
        ENCOUNTER_DIFFICULTIES[dangerLevel] ?? {
            enemyCount: 0,
        }
    )
}
