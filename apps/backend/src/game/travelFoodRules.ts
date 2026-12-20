/** Distances are in map tiles. Durations use the simulation clock. */
export const travelFoodRules = {
    detourBelow: 5,
    stopAt: 15,
    startWithinTiles: 3,
    abandonBeyondTiles: 10,
    pathTiles: 6,
    tripMs: 4_000,
    afterDamageMs: 5_000,
    searchMs: 500,
    nearbySearchMs: 1_000,
} as const
