export interface DebugDungeonCollapseFixture {
    position: { x: number; y: number }
    destination: { x: number; y: number }
    minimumWeightKg: number
}

export const dungeonCrackedFloorGid: number
export const dungeonHoleGid: number
export const alternateStairGid: number
export const alternateAscentGid: number

export interface DungeonCollapsePlacement extends DebugDungeonCollapseFixture {
    id: string
    locationId: string
    cell: number
    destinationLocationId: string
    holeGid: number
    surfaceGid: number
}

export function generateDungeonCollapses(
    floors: readonly { id: string; map: unknown }[],
    seed: string | number,
    debugFixtures?: Readonly<Record<string, DebugDungeonCollapseFixture>>
): DungeonCollapsePlacement[]

export function addAlternateDungeonStairs(
    floors: readonly { id: string; map: unknown }[],
    seed: string | number,
    collapses: readonly DungeonCollapsePlacement[]
): void

export function addDungeonShortcutStairs(
    floors: readonly { id: string; map: unknown }[],
    seed: string | number,
    collapses: readonly DungeonCollapsePlacement[]
): void

export function addDebugAlternateDungeonStairs(
    floors: readonly { id: string; map: unknown }[],
    collapses: readonly DungeonCollapsePlacement[]
): void
