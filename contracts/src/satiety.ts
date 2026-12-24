import type { CharacterArchetype } from './creatures'

export const MAX_SATIETY = 100
export const REVIVAL_SATIETY = 5
export const HUNGRY_SATIETY = 25
export const SATIETY_DURATION_MS = 20 * 60_000
export const WOLF_SATIETY_DURATION_MS = 3 * SATIETY_DURATION_MS
export function satietyDuration(archetype: CharacterArchetype): number {
    return archetype === 'wolf' ? WOLF_SATIETY_DURATION_MS : SATIETY_DURATION_MS
}

export const BAKED_SATIETY_DURATION_MS = 3 * 60_000
export const WATER_SATIETY = 3
export const WATER_FULLNESS_RULES = {
    drinkCount: 3,
    windowMs: 60_000,
    durationMs: 30_000,
    movementMultiplier: 0.8,
} as const
export const ASTRAL_SATIETY_STAR = 'prayer_grave.astral_satiety'

export interface CharacterFoodEffectsSnapshot {
    herbPoison?: { expiresAt?: number; burden?: true }
    pondPoisonUntil?: number
    /** Water fullness expires on the server clock. Only the owner sees it. */
    waterFullnessUntil?: number
    /** Fresh pastry's hunger protection and its availability are owner-only. */
    bakedSatietyUntil?: number
    canGainBakedSatiety?: true
}
