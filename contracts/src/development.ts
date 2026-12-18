export const constellationIds = [
    'blade',
    'magic',
    'prayer',
    'arrow',
    'life',
    'shadow',
    'theft',
    'prayer_road',
    'prayer_lantern',
    'prayer_grave',
    'undead',
    'fat_zombie',
    'artisan',
    'slime',
    'cartography',
] as const
export type ConstellationId = (typeof constellationIds)[number]

export const ARTISAN_STARS = {
    root: 'artisan.root',
    hand: 'artisan.lumberjack_hand',
    economy: 'artisan.lumberjack_economy',
    oneStrike: 'artisan.lumberjack_one_strike',
    endurance: 'artisan.lumberjack_endurance',
} as const

export const ARTISAN_LUMBER_RULES = {
    baseStrikes: 3,
    handStrikes: 2,
    masterStrikes: 1,
    energyMultiplier: 0.7,
    energyBonus: 20,
} as const

export const ARTISAN_MINING_STARS = {
    hand: 'artisan.miner_hand',
    economy: 'artisan.miner_economy',
    twoStrikes: 'artisan.miner_two_strikes',
    endurance: 'artisan.miner_endurance',
    oreSight: 'artisan.miner_ore_sight',
} as const

export const ARTISAN_MINING_FINAL_STARS = [
    ARTISAN_MINING_STARS.endurance,
    ARTISAN_MINING_STARS.oreSight,
] as const

export const ARTISAN_MINING_RULES = {
    baseStrikes: 4,
    handStrikes: 3,
    masterStrikes: 2,
    energyMultiplier: 0.7,
    energyBonus: 20,
    oreChanceBonus: 0.1,
    finalChoiceLevel: 4,
} as const

export const ARTISAN_BRANCH_STARS = {
    wood: [
        ARTISAN_STARS.hand,
        ARTISAN_STARS.economy,
        ARTISAN_STARS.oneStrike,
        ARTISAN_STARS.endurance,
    ],
    stone: [
        ARTISAN_MINING_STARS.hand,
        ARTISAN_MINING_STARS.economy,
        ARTISAN_MINING_STARS.twoStrikes,
        ...ARTISAN_MINING_FINAL_STARS,
    ],
} as const
export type ArtisanBranch = keyof typeof ARTISAN_BRANCH_STARS
export const ARTISAN_BRANCH_NAMES = {
    wood: 'Лесоруб',
    stone: 'Каменщик',
} as const

export function artisanBranchForStar(id: string): ArtisanBranch | undefined {
    return ARTISAN_BRANCH_STARS.wood.some((star) => star === id)
        ? 'wood'
        : ARTISAN_BRANCH_STARS.stone.some((star) => star === id)
          ? 'stone'
          : undefined
}

/** A numeric observation, never a disguised authoritative value. Upper range bounds are exclusive. */
export type ObservedValue =
    | { kind: 'exact'; value: number }
    | { kind: 'range'; lower: number; upper: number }

export interface ObservedResource {
    current: ObservedValue
    max: ObservedValue
    hasCapacity: boolean
}

export interface ObservedAttack {
    id: string
    name: string
    damage: { min: ObservedValue; max: ObservedValue }
    cooldownMs: ObservedValue
    critChance: ObservedValue
}

/** Private to the authorized observer of this identity. */
export interface CharacterSheetSnapshot {
    health: ObservedResource
    mana: ObservedResource
    energy: ObservedResource
    /** Current map cells per second, using the authoritative tile width. */
    moveSpeed: ObservedValue
    dodgeChance: ObservedValue
    attacks: ObservedAttack[]
}

export interface ConstellationPathSnapshot {
    id: ConstellationId
    name?: string
    description?: string
    color: string
    unlocked: boolean
}

export interface ConstellationNodeSnapshot {
    id: string
    constellationId: ConstellationId
    x: number
    y: number
    kind?: 'root' | 'passive' | 'ability' | 'joint'
    unlocked: boolean
    /** A closed star whose required mastery level has not been reached. */
    levelLocked?: true
    /** Closed neighboring stars have neither a name nor an effect description. */
    name?: string
    nameMessage?: import('./locales').LocalizedMessage
    description?: string
    descriptionMessage?: import('./locales').LocalizedMessage
    effectType?: 'active' | 'passive'
    effects?: string[]
    effectMessages?: Array<import('./locales').LocalizedMessage | null>
    /** Owner-visible progress toward a nearby Slime star. */
    slimeProgress?: SlimeStarProgress
    /** Disclose the joint level requirement even while the name and effect are hidden. */
    stealthProfile?: import('./stealthTheftBonuses').StealthActionProfile
    parents: string[]
}

export type SlimeStarProgress =
    | { kind: 'mastery'; current: number; required: number }
    | {
          kind: 'herb'
          herb: Exclude<import('./herbs').HerbKind, 'common'>
          current: number
          required: number
      }

export interface ConstellationRegion {
    x: number
    y: number
    width: number
    height: number
}

export interface ConstellationLayoutSnapshot {
    /** Opaque node identity used for the owner’s initial viewport; it grants no unlock. */
    centerNodeId?: string
    bounds: ConstellationRegion
    regions: Partial<Record<ConstellationId, ConstellationRegion>>
    minimumNodeSpacing: number
}

export interface ConstellationSnapshot {
    version: 1
    layout?: ConstellationLayoutSnapshot
    paths: ConstellationPathSnapshot[]
    nodes: ConstellationNodeSnapshot[]
    /** via contains intermediate vertices; endpoints are the corresponding node positions. */
    edges: Array<{
        from: string
        to: string
        via?: Array<{ x: number; y: number }>
        /** Additional mandatory prerequisite; crossings are visual only, never alternative conditions. */
        crossLink?: boolean
    }>
}
