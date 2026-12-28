import {
    compilePlot,
    plotCatalog,
    type PlotCost,
    plotCost,
    plotMaterials,
    type PlotPiece,
    plotPieceCost,
    type PlotSnapshot,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { practiceFor } from './constructionPractice'
import {
    countInventoryItem,
    type InventoryItemInstance,
    transferInventoryQuantity,
} from './inventory'
import { canConsumeInventoryItems } from './inventoryStacks'
import { hasDeed } from './plotItems'
import { availableInventoryQuantity } from './rewardReservations'

export interface Site {
    plot: PlotSnapshot
    plannerId: string
    inventory: InventoryItemInstance[]
    receipts: Set<string>
    pending: PlotPiece[]
}

export interface PlotBroadcast {
    plots?: PlotSnapshot[]
}

/** Reuse the public part of local plots only during this synchronous broadcast. */
export function plotsForObserver(
    sites: Iterable<Site>,
    actor: GameCharacter,
    broadcast?: PlotBroadcast
): PlotSnapshot[] {
    const plots = broadcast?.plots ?? []
    if (broadcast?.plots === undefined) {
        for (const { plot } of sites) {
            if (plot.locationId === actor.locationId) {
                plots.push({ ...plot, canEdit: false })
            }
        }
        if (broadcast !== undefined) {
            broadcast.plots = plots
        }
    }
    if (
        plots.length === 0 ||
        !actor.inventory.some((item) => item.itemId === 'plot_deed')
    ) {
        return plots
    }
    return plots.map((plot) =>
        hasDeed(actor, plot.id) ? { ...plot, canEdit: true } : plot
    )
}

export function subtract(required: PlotCost, paid: PlotCost): PlotCost {
    const result: PlotCost = {}
    for (const key of plotMaterials) {
        const n = (required[key] ?? 0) - (paid[key] ?? 0)
        if (n > 0) {
            result[key] = n
        }
    }
    return result
}

export function refreshSite(site: Site, planner?: GameCharacter) {
    const { plot, inventory } = site
    if (planner !== undefined) {
        plot.level = practiceFor(planner).plannerLevel
    }
    const installed = new Set(plot.built.map((p) => p.id))
    site.pending = compilePlot(plot.blueprint).filter(
        (p) => !installed.has(p.id)
    )
    plot.complete = site.pending.length === 0
    plot.stock = {}
    for (const material of plotMaterials) {
        const count = countInventoryItem(inventory, material)
        if (count > 0) {
            plot.stock[material] = count
        }
    }
    plot.remaining = plot.paused
        ? {}
        : subtract(plotCost(site.pending), plot.stock)
    plot.canWork = !plot.paused && workableParts(site).length > 0
}

/** Build the envelope in order. Optional locked details do not stall the yard. */
export function currentStageParts(site: Site) {
    const { pending, plot } = site
    if (plot.paused) {
        return []
    }
    const first = pending[0]
    if (first === undefined) {
        return []
    }
    const structural = [
        'foundation',
        'floor',
        'wall',
        'window',
        'entrance',
        'roof',
    ]
    return structural.includes(first.kind)
        ? pending.filter((p) => p.kind === first.kind)
        : pending
}

function workableParts(site: Site) {
    const { plot, inventory } = site
    return currentStageParts(site).filter(
        (p) =>
            plotCatalog[p.kind].level <= plot.level &&
            canConsumeInventoryItems(inventory, plotPieceCost(p))
    )
}

export function deliver(site: Site, actor: GameCharacter, refund: boolean) {
    const { plot, inventory } = site
    const needed = plot.paused ? {} : plotCost(site.pending)
    const amounts = refund ? subtract(plot.stock, needed) : plot.remaining
    const source = refund ? inventory : actor.inventory
    const destination = refund ? actor.inventory : inventory
    const moved = transfer(
        source,
        destination,
        amounts,
        refund ? undefined : 4096
    )
    if (moved) {
        refreshSite(site)
    }
    return moved
}
function transfer(
    source: InventoryItemInstance[],
    destination: InventoryItemInstance[],
    amounts: PlotCost,
    capacity: number | undefined
) {
    let moved = false
    for (const material of plotMaterials) {
        let remaining = amounts[material] ?? 0
        for (const item of [...source]) {
            if (item.itemId !== material || remaining === 0) {
                continue
            }
            const quantity = Math.min(
                remaining,
                availableInventoryQuantity(source, item.instanceId)
            )
            if (
                quantity > 0 &&
                transferInventoryQuantity(
                    source,
                    destination,
                    item.instanceId,
                    quantity,
                    capacity
                ) !== undefined
            ) {
                remaining -= quantity
                moved = true
            }
        }
    }

    return moved
}

export function refreshRelated(
    site: Site,
    planner: GameCharacter | undefined,
    sites: Iterable<Site>
) {
    refreshSite(site, planner)
    if (site.plot.level > 0) {
        for (const other of sites) {
            if (
                site.plannerId === other.plannerId &&
                other.plot.level !== site.plot.level
            ) {
                refreshSite(other, planner)
            }
        }
    }
}
