import type { Vector2 } from './index'
export * from './plotBlueprint.ts'
export * from './plotText.ts'
export * from './plotValidation.ts'

export const plotAreas = [36, 64, 100, 144, 225, 300] as const
export const planningThresholds = [1, 3, 6, 10, 15] as const
export const buildingThresholds = [4, 12, 30, 60] as const
export const plotMaterials = [
    'wood',
    'stone',
    'scrap',
    'fiber',
    'brushwood',
] as const
export type PlotCost = Partial<Record<(typeof plotMaterials)[number], number>>

function part(
    name: string,
    en: string,
    cost: PlotCost,
    solid = true,
    width = 1,
    height = 1,
    level = 0
) {
    return { name, en, cost, solid, width, height, level }
}

export const plotCatalog = {
    foundation: part('Основание', 'Foundation', { stone: 2 }, false),
    floor: part('Пол', 'Floor', {}, false),
    wall: part('Стена', 'Wall', { wood: 1 }),
    entrance: part('Вход', 'Entrance', { wood: 1 }, false),
    roof: part('Крыша', 'Roof', { brushwood: 4 }, false),
    partition: part('Перегородка', 'Partition', { wood: 1 }),
    door: part('Дверь', 'Door', { wood: 1 }, false),
    passage: part('Проём', 'Passage', {}, false),
    window: part('Окно', 'Window', { wood: 1 }),
    lock: part('Замок', 'Lock', { scrap: 1 }, false, 1, 1, 1),
    bed: part('Кровать', 'Bed', { wood: 2, fiber: 1 }, true, 1, 2),
    shelf: part('Шкаф', 'Cabinet', { wood: 2 }, true, 1, 2, 1),
    table: part('Стол', 'Table', { wood: 2 }, true, 3),
    bench: part('Лавка', 'Bench', { wood: 1 }, true, 2),
    chest: part('Сундук', 'Chest', { wood: 2 }),
    dresser: part('Комод', 'Dresser', { wood: 2, scrap: 1 }, true, 1, 1, 1),
    barrel: part('Бочка', 'Barrel', { wood: 2 }),
    crate: part('Ящик', 'Crate', { wood: 1 }),
    tub: part('Кадка', 'Tub', { wood: 1 }),
    jar: part('Кувшин', 'Jar', { stone: 1 }),
    sign: part('Табличка', 'Sign', { wood: 1 }),
    fence: part('Ограда', 'Fence', { wood: 1 }),
    headstone: part('Надгробие', 'Headstone', { stone: 2 }),
    path: part('Дорожка', 'Path', { stone: 1 }, false),
    farm: part('Грядка', 'Garden bed', { wood: 1 }, false, 3, 3),
    oven: part('Хлебная печь', 'Oven', { stone: 5, wood: 2 }, true, 2, 1, 2),
    furnace: part(
        'Кузнечный горн',
        'Furnace',
        { stone: 6, scrap: 1 },
        true,
        2,
        1,
        2
    ),
}
export type PlotPieceKind = keyof typeof plotCatalog
export interface PlotPiece extends Vector2 {
    id: string
    kind: PlotPieceKind
    text?: string
    stone?: boolean
}
export interface PlotHouse extends Vector2 {
    width: number
    height: number
    doorX: number
    stone: boolean
    red: boolean
}
export interface PlotBlueprint {
    version: 1
    name: string
    width: number
    height: number
    house?: PlotHouse
    pieces: PlotPiece[]
}
export function minimumPlotLevel(plan: PlotBlueprint): number {
    const area = plan.width * plan.height
    const level = plotAreas.findIndex((limit) => limit >= area)
    return Math.max(
        level === -1 ? plotAreas.length : level,
        plan.house?.stone === true ? 3 : 0
    )
}
export interface PlotSnapshot extends Vector2 {
    id: string
    locationId: string
    revision: number
    blueprint: PlotBlueprint
    built: PlotPiece[]
    marker: Vector2
    canEdit: boolean
    canWork: boolean
    stock: PlotCost
    remaining: PlotCost
    complete: boolean
    paused: boolean
    plannerName: string
    level: number
}
export type PlotWorkBlock =
    | { reason: 'materials'; piece: PlotPieceKind; missing: PlotCost }
    | { reason: 'occupied' | 'approach'; piece: PlotPieceKind }
    | { reason: 'plannerLevel'; piece: PlotPieceKind; requiredLevel: number }

export interface PlotFeedback {
    requestId: string
    ok: boolean
    message: string
    workBlock?: PlotWorkBlock
    blocked?: Vector2[]
    marker?: Vector2
}
export interface PlotProposal extends Vector2 {
    id: string
    plannerName: string
    blueprint: PlotBlueprint
    expiresAt: number
}
export interface ConstructionSnapshot {
    plannerLevel: number
    builderLevel: number
    planning: number
    building: number
    working?: string
    proposal?: PlotProposal
    feedback?: PlotFeedback
}

interface SiteCommand {
    requestId: string
    plotId: string
    revision: number
}
export interface PlotPlacement extends Vector2 {
    requestId: string
    type: 'plot_preview' | 'plot_place'
    locationId: string
    blueprint: PlotBlueprint
    targetId?: string
}
export type PlotCommand =
    | PlotPlacement
    | {
          requestId: string
          type: 'plot_answer'
          proposalId: string
          accept: boolean
      }
    | (SiteCommand & { type: 'plot_revise'; blueprint: PlotBlueprint })
    | (SiteCommand & {
          type:
              | 'plot_supply'
              | 'plot_work'
              | 'plot_cancel'
              | 'plot_stop'
              | 'plot_refund'
      })

export function isPlotCommand(message: {
    type: string
}): message is PlotCommand {
    return message.type.startsWith('plot_')
}
