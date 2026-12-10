import type { Vector2 } from '@my-game-ratata/contracts'

import { seededRoll } from '../../../../scripts/generate-dungeons.mjs'
import { containsBuildingPoint } from './mapBuildings'
import type { NavigationService } from './navigation'

export interface CartographySurveyPoint {
    id: string
    position: Vector2
}

const steps: readonly Vector2[] = [
    { x: 0, y: -1 },
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    { x: -1, y: 0 },
]

export function cartographyViewpoints(
    locationId: string,
    navigation: NavigationService,
    seed: string
): CartographySurveyPoint[] {
    const { width, height } = navigation.grid
    const random = seededRoll(`cartography:${seed}:${locationId}`)
    const walkable = surfaceReachableTiles(navigation)
    const landmarks = (navigation.grid.landmarks ?? [])
        .filter(({ kind }) => !kind.startsWith('ash_'))
        .map(({ position }) => position)
    const result: CartographySurveyPoint[] = []
    for (let quadrant = 0; quadrant < 4; quadrant++) {
        const centerX = width * ((quadrant % 2) * 0.5 + 0.19 + random(11) / 100)
        const centerY =
            height * (Math.floor(quadrant / 2) * 0.5 + 0.19 + random(11) / 100)
        const tile = closestViewpoint(
            navigation,
            walkable,
            {
                x: centerX,
                y: centerY,
            },
            result,
            landmarks
        )
        if (tile !== undefined) {
            result.push({
                id: `${locationId}:survey:${String(quadrant + 1)}`,
                position: navigation.tileToWorld(tile),
            })
        }
    }
    return result
}

function surfaceReachableTiles(navigation: NavigationService): Vector2[] {
    const { width, height } = navigation.grid
    const start = navigation.findWalkableTileNear({ x: width / 2, y: 0 })
    if (start === undefined) {
        return []
    }
    const queue = [start]
    const visited = new Uint8Array(width * height)
    visited[start.y * width + start.x] = 1
    for (const { x, y } of queue) {
        for (const step of steps) {
            const neighbor = { x: x + step.x, y: y + step.y }
            const next = neighbor.y * width + neighbor.x
            if (visited[next] !== 0 || navigation.isSolidTile(neighbor)) {
                continue
            }
            visited[next] = 1
            queue.push(neighbor)
        }
    }
    return queue
}

function closestViewpoint(
    navigation: NavigationService,
    walkable: readonly Vector2[],
    center: Vector2,
    chosen: readonly CartographySurveyPoint[],
    landmarks: readonly Vector2[]
): Vector2 | undefined {
    const {
        width,
        height,
        tileWidth,
        tileHeight,
        buildings = [],
    } = navigation.grid
    const spacing = Math.min(width, height) * 0.17
    let best: Vector2 | undefined
    let bestScore = Infinity
    for (const tile of walkable) {
        const { x, y } = tile
        if (x < 3 || y < 3 || x >= width - 3 || y >= height - 3) {
            continue
        }
        const position = navigation.tileToWorld(tile)
        if (
            chosen.some(
                (point) =>
                    Math.hypot(
                        (point.position.x - position.x) / tileWidth,
                        (point.position.y - position.y) / tileHeight
                    ) < spacing
            ) ||
            buildings.some(({ bounds }) =>
                containsBuildingPoint(bounds, position)
            )
        ) {
            continue
        }
        const open = steps.filter(
            (step) => !navigation.isSolidTile({ x: x + step.x, y: y + step.y })
        ).length
        if (open < 3) {
            continue
        }
        const nearLandmark = landmarks.some(
            (landmark) =>
                Math.hypot(landmark.x - position.x, landmark.y - position.y) <=
                    tileWidth * 6 &&
                navigation.hasLineOfSight(position, landmark)
        )
        const score =
            Math.hypot(x - center.x, y - center.y) +
            (4 - open) * 4 -
            (nearLandmark ? 3 : 0)
        if (score < bestScore) {
            bestScore = score
            best = tile
        }
    }
    return best
}
