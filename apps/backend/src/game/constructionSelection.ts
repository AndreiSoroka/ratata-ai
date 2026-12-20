import {
    ITEM_DEFINITIONS,
    plotCatalog,
    type PlotCost,
    plotMaterials,
    type PlotPiece,
    plotPieceCost,
    type PlotWorkBlock,
    plotWorkBlockText,
    type Vector2,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { occupied, workPath } from './constructionApproach'
import { currentStageParts, type Site, subtract } from './constructionSite'
import { canConsumeInventoryItems } from './inventoryStacks'
import { failed } from './plotPlacement'
import { availableItemQuantity } from './rewardReservations'
import type { LocationState } from './worldLocations'

interface SelectionContext {
    actor: GameCharacter
    site: Site
    now: number
    location: LocationState
    actors: ReadonlyMap<string, GameCharacter>
}

interface Claim {
    site: Site
    piece: PlotPiece
}

type Block = PlotWorkBlock | { reason: 'busy' } | { reason: 'unavailable' }

// Prefer a piece with its materials ready, then one that can be supplied now.
const blockPriority: Record<Block['reason'], number> = {
    occupied: 0,
    approach: 0,
    materials: 1,
    busy: 2,
    plannerLevel: 3,
    unavailable: 4,
}

export function selectConstructionPart(
    ctx: SelectionContext,
    jobs: Iterable<Claim>
) {
    const { claimed, free } = availableStock(ctx.site, jobs)
    let bestBlock: Block = { reason: 'unavailable' }
    for (const piece of currentStageParts(ctx.site)) {
        const result = evaluatePiece(ctx, piece, free, claimed.has(piece.id))
        if ('path' in result) {
            return result
        }
        if (blockPriority[result.reason] < blockPriority[bestBlock.reason]) {
            bestBlock = result
        }
    }
    if (bestBlock.reason === 'busy') {
        return failed('Все доступные детали уже строят.')
    }
    if (bestBlock.reason === 'unavailable') {
        return failed('Сейчас это недоступно.')
    }
    return {
        ...failed(
            plotWorkBlockText(
                bestBlock,
                'ru',
                (id) => ITEM_DEFINITIONS[id].name
            )
        ),
        workBlock: bestBlock,
    }
}

function availableStock(site: Site, jobs: Iterable<Claim>) {
    const claimed = new Set<string>()
    const free: PlotCost = {}
    for (const material of plotMaterials) {
        free[material] = availableItemQuantity(site.inventory, material)
    }
    for (const job of jobs) {
        if (job.site !== site) {
            continue
        }
        claimed.add(job.piece.id)
        const cost = plotPieceCost(job.piece)
        for (const material of plotMaterials) {
            free[material] = Math.max(
                0,
                (free[material] ?? 0) - (cost[material] ?? 0)
            )
        }
    }
    return { claimed, free }
}

function evaluatePiece(
    ctx: SelectionContext,
    piece: PlotPiece,
    free: PlotCost,
    claimed: boolean
): Block | { path: Vector2[]; piece: PlotPiece } {
    if (claimed) {
        return { reason: 'busy' }
    }
    const { actor, actors, location, now, site } = ctx
    const { plot, inventory } = site
    const requiredLevel = plotCatalog[piece.kind].level
    if (requiredLevel > plot.level) {
        return { reason: 'plannerLevel', piece: piece.kind, requiredLevel }
    }
    const cost = plotPieceCost(piece)
    const missing = subtract(cost, free)
    if (Object.keys(missing).length > 0) {
        return { reason: 'materials', piece: piece.kind, missing }
    }
    if (!canConsumeInventoryItems(inventory, cost)) {
        return { reason: 'unavailable' }
    }
    if (occupied(plot, piece, location, actors.values(), now, actor)) {
        return { reason: 'occupied', piece: piece.kind }
    }
    const path = workPath(location.navigation, actor, plot, piece)
    return path === undefined
        ? { reason: 'approach', piece: piece.kind }
        : { path, piece }
}
