import type {
    AdventureResourceNode,
    CartographySurfaceDrawing,
    Vector2,
} from '@my-game-ratata/contracts'

import { seededRoll } from '../../../../scripts/generate-dungeons.mjs'
import { authoredGround, surveyGround } from './cartographyGround'
import type { NavigationService } from './navigation'
import type { TiledMap } from './navigationGrid'

export interface CartographySurveyPoint {
    id: string
    position: Vector2
    recordId?: string
}

export interface SurfaceViewpoint extends CartographySurveyPoint {
    recordId: string
}

interface SurveyLayout {
    revision: number
    cells: Array<number | undefined>
    points: SurfaceViewpoint[]
}

const minimumSeparation = 0.17

export class CartographyViewpoints {
    private readonly authored: Uint8Array
    private readonly layouts = new WeakMap<
        { readonly id: string },
        SurveyLayout
    >()
    private ground?: ReturnType<typeof surveyGround>
    private revision = -1

    public constructor(
        private readonly locationId: string,
        private readonly seed: string,
        private readonly navigation: NavigationService,
        map: TiledMap,
        private readonly drawing: CartographySurfaceDrawing,
        plants: readonly AdventureResourceNode[]
    ) {
        this.authored = authoredGround(navigation, map, drawing, plants)
    }

    public for(actor: { readonly id: string }): readonly SurfaceViewpoint[] {
        const previous = this.layouts.get(actor)
        const revision = this.navigation.terrain.revision
        if (previous?.revision === revision) {
            return previous.points
        }
        if (this.ground === undefined || this.revision !== revision) {
            this.ground = surveyGround(
                this.navigation,
                this.drawing.road,
                this.authored
            )
            this.revision = revision
        }

        const { available, quarters } = this.ground
        if (
            previous?.cells.every(
                (cell) => cell !== undefined && available.has(cell)
            ) === true
        ) {
            previous.revision = revision
            return previous.points
        }
        // Reserve all surviving positions before replacing any lost flag.
        const cells = quarters.map((_, slot) => {
            const cell = previous?.cells[slot]
            return cell !== undefined && available.has(cell) ? cell : undefined
        })
        // Give every cell a stable rank. Opening a door or clearing a distant
        // obstacle must not shift all subsequent indices in the random draw.
        const { width, height } = this.drawing
        const random = seededRoll(
            `cartography:${this.seed}:${this.locationId}:${actor.id}`
        )
        const ranks = new Uint32Array(width * height)
        for (let cell = 0; cell < ranks.length; cell++) {
            ranks[cell] = random(2 ** 32)
        }
        for (const [slot, candidates] of quarters.entries()) {
            cells[slot] ??= this.pick(candidates, cells, ranks)
        }
        for (const [slot, cell] of cells.entries()) {
            if (cell === undefined) {
                cells[slot] = this.pick(available, cells, ranks)
            }
        }

        const points = cells.flatMap((cell, slot) => {
            if (cell === undefined) {
                return []
            }
            const recordId = `${this.locationId}:survey:${actor.id}:${String(slot)}`
            return [
                {
                    recordId,
                    id: `${recordId}:${String(cell)}`,
                    position: this.navigation.tileToWorld({
                        x: cell % width,
                        y: Math.floor(cell / width),
                    }),
                },
            ]
        })
        this.layouts.set(actor, { revision, cells, points })
        return points
    }

    private pick(
        candidates: Iterable<number>,
        chosen: ReadonlyArray<number | undefined>,
        ranks: Uint32Array
    ): number | undefined {
        const { width, height } = this.drawing
        const spacing = Math.min(width, height) * minimumSeparation
        let best: number | undefined
        let highest = -1
        for (const cell of candidates) {
            const rank = ranks[cell] ?? 0
            if (
                rank > highest &&
                chosen.every(
                    (other) =>
                        other === undefined ||
                        Math.hypot(
                            (cell % width) - (other % width),
                            Math.floor(cell / width) - Math.floor(other / width)
                        ) >= spacing
                )
            ) {
                best = cell
                highest = rank
            }
        }
        return best
    }
}
