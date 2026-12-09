export const MAX_SATIETY = 100
export const SATIETY_DURATION_MS = 20 * 60_000
export const BAKED_SATIETY_DURATION_MS = 3 * 60_000
export const WATER_SATIETY = 3
export const ASTRAL_SATIETY_STAR = 'prayer_grave.astral_satiety'

export interface CharacterFoodEffectsSnapshot {
    herbPoison?: { expiresAt?: number; burden?: true }
    pondPoisonUntil?: number
    /** Fresh pastry's hunger protection and its availability are owner-only. */
    bakedSatietyUntil?: number
    canGainBakedSatiety?: true
}
