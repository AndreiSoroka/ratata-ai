import {
    compilePlot,
    type PlotBlueprint,
    type PlotPiece,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { occupied } from './constructionApproach'
import { refreshSite, type Site } from './constructionSite'
import { accepted, failed, type PlotPlacementRules } from './plotPlacement'
import type { PlotWorld } from './plotWorld'
import type { LocationState } from './worldLocations'

interface Revision {
    site: Site
    actor: GameCharacter
    blueprint: PlotBlueprint
    now: number
    rules: PlotPlacementRules
    fixtures: PlotWorld
    location: LocationState
    characters: ReadonlyMap<string, GameCharacter>
    stop: () => void
}
function exterior(plan: PlotBlueprint) {
    return JSON.stringify([
        plan.width,
        plan.height,
        plan.house,
        plan.pieces
            .filter((p) => p.kind === 'window')
            .sort((a, b) => a.id.localeCompare(b.id)),
    ])
}
function changes(ctx: Revision) {
    const {
        site: { plot },
        blueprint,
        fixtures,
        location,
        characters,
        now,
    } = ctx
    const next = new Map(compilePlot(blueprint).map((p) => [p.id, p]))
    const remove: PlotPiece[] = []
    const move: Array<{ before: PlotPiece; after: PlotPiece }> = []
    for (const before of plot.built) {
        const after = next.get(before.id)
        if (after === undefined) {
            if (!fixtures.canRemove(plot, before)) {
                return undefined
            }
            remove.push(before)
        } else if (before.kind !== after.kind) {
            return undefined
        } else if (
            before.x !== after.x ||
            before.y !== after.y ||
            before.text !== after.text
        ) {
            if (
                !fixtures.canMove(plot, before, after) ||
                occupied(plot, after, location, characters.values(), now)
            ) {
                return undefined
            }
            move.push({ before, after })
        }
    }
    return { remove, move, next }
}
export function revise(ctx: Revision) {
    const { site, blueprint, fixtures, now, actor } = ctx
    const { plot } = site
    if (exterior(blueprint) !== exterior(plot.blueprint)) {
        return failed('Размеры участка и внешний контур дома закреплены.')
    }
    const check = ctx.rules.check(actor, { ...plot, blueprint }, now, site)
    if (!check.ok) {
        return check
    }
    const diff = changes(ctx)
    if (diff === undefined) {
        return failed('Сначала освободите объекты.')
    }
    ctx.stop()
    for (const piece of diff.remove) {
        fixtures.remove(plot, piece)
    }
    fixtures.moveAll(plot, diff.move)
    plot.built = plot.built.flatMap((p) => diff.next.get(p.id) ?? [])
    plot.blueprint = blueprint
    plot.paused = false
    plot.revision++
    refreshSite(site)
    return accepted('Проект обновлён.')
}
