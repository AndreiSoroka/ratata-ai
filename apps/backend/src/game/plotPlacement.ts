import {
    CENTER_LOCATION_ID,
    minimumPlotLevel,
    plotError,
    type PlotFeedback,
    WORLD_LOCATION_DEFINITIONS,
} from '@my-game-ratata/contracts'

import type { AdventureService } from './adventure'
import type { GameCharacter } from './character'
import { practiceFor } from './constructionPractice'
import type { Site } from './constructionSite'
import { findMarker, preservesAccess } from './plotAccess'
import { type Area, blockedGround } from './plotGround'
import type { WorldLocations } from './worldLocations'

export type Outcome = Omit<PlotFeedback, 'requestId'>
export const failed = (message: string): Outcome => ({ ok: false, message })
export const accepted = (message: string): Outcome => ({ ok: true, message })

const blockerMessages = {
    road: 'Участок заходит на дорогу.',
    plot: 'Участок пересекает соседний участок.',
    marker: 'На этом месте стоит табличка соседнего участка.',
    tree: 'Дерево занимает место запланированной детали.',
    stump: 'Пень занимает место запланированной детали.',
    obstacle: 'На участке есть препятствие.',
} as const

export class PlotPlacementRules {
    public constructor(
        private readonly world: WorldLocations,
        private readonly adventure: AdventureService,
        private readonly sites: Map<string, Site>
    ) {}
    public check(
        planner: GameCharacter,
        area: Area,
        now: number,
        editing?: Site
    ): Outcome {
        const { locationId, blueprint } = area
        if (
            locationId !== planner.locationId ||
            locationId === CENTER_LOCATION_ID ||
            !WORLD_LOCATION_DEFINITIONS.some((d) => d.id === locationId)
        ) {
            return failed('Здесь нельзя строить.')
        }
        const invalid = plotError(blueprint)
        if (invalid !== undefined) {
            return failed(invalid)
        }
        if (
            editing === undefined &&
            minimumPlotLevel(blueprint) > practiceFor(planner).plannerLevel
        ) {
            return failed('Нужен более высокий уровень планировщика.')
        }
        const others = [...this.sites.values()].filter(
            (s) => s !== editing && s.plot.locationId === locationId
        )
        const ctx = {
            location: this.world.get(locationId),
            area,
            adventure: this.adventure,
            now,
            others,
            editing,
        }
        const { blocked, blocker, fixed, interactions } = blockedGround(ctx)
        if (blocked.length > 0) {
            return {
                ...failed(blockerMessages[blocker]),
                blocked,
            }
        }
        const marker = editing?.plot.marker ?? findMarker(ctx, planner, fixed)
        if (marker === undefined) {
            return failed('Подойдите к границе участка.')
        }
        if (!preservesAccess(ctx, marker, interactions)) {
            return failed('Оставьте свободные проходы.')
        }
        return { ...accepted('Место подходит.'), marker }
    }
}
