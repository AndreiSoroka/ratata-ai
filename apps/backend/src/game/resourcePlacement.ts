import type {
    AdventureResourceNode,
    Vector2,
    WorldObjectBounds,
} from '@my-game-ratata/contracts'
import { interactionApproachPoints } from '@my-game-ratata/contracts'

import { overlaps } from '../../../../contracts/src/mapTilePlacement'
import type { GameCharacter } from './character'
import type { NavigationService } from './navigation'

export { overlaps } from '../../../../contracts/src/mapTilePlacement'

export function syncResourceObstacles(
    locationId: string,
    navigation: NavigationService,
    nodes: readonly AdventureResourceNode[]
): void {
    const obstacles: WorldObjectBounds[] = []
    const planted: WorldObjectBounds[] = []
    for (const node of nodes) {
        if (
            node.locationId !== locationId ||
            node.source === undefined ||
            (node.propId !== undefined &&
                navigation.grid.baseSolid === undefined)
        ) {
            continue
        }
        if (node.collisionBounds !== undefined) {
            obstacles.push(node.collisionBounds)
        }
        if (
            node.source === 'tree' &&
            node.propId === undefined &&
            node.phase !== 'removed'
        ) {
            // Planted trees have no authored depth prop. Reserve their full
            // three-by-four canopy for placement, keeping movement at the trunk.
            const { tileWidth, tileHeight } = navigation.grid
            planted.push({
                x: node.position.x - 1.5 * tileWidth,
                y: node.position.y - 3.5 * tileHeight,
                width: 3 * tileWidth,
                height: 4 * tileHeight,
            })
        }
    }
    navigation.terrain.replace('planted-trees', ...planted)
    navigation.setResourceObstacles(obstacles)
}

export function containsPoint(
    bounds: WorldObjectBounds,
    point: Vector2
): boolean {
    return (
        point.x >= bounds.x &&
        point.x < bounds.x + bounds.width &&
        point.y >= bounds.y &&
        point.y < bounds.y + bounds.height
    )
}

export function occupied(
    bounds: WorldObjectBounds,
    characters: Iterable<GameCharacter>,
    locationId: string
): boolean {
    for (const actor of characters) {
        if (
            actor.locationId === locationId &&
            actor.alive &&
            containsPoint(
                {
                    x: bounds.x - 4,
                    y: bounds.y - 4,
                    width: bounds.width + 8,
                    height: bounds.height + 8,
                },
                actor.position
            )
        ) {
            return true
        }
    }
    return false
}

export function canPlantAt(
    navigation: NavigationService,
    bounds: WorldObjectBounds,
    actor: GameCharacter,
    nodes: readonly AdventureResourceNode[],
    characters: Iterable<GameCharacter>,
    replacing?: AdventureResourceNode
): boolean {
    const { width, height, tileWidth, tileHeight } = navigation.grid
    if (
        bounds.x < tileWidth * 4 ||
        bounds.y < tileHeight * 4 ||
        bounds.x + bounds.width > (width - 4) * tileWidth ||
        bounds.y + bounds.height > (height - 4) * tileHeight ||
        occupied(bounds, characters, actor.locationId)
    ) {
        return false
    }
    if (
        nodes.some(
            (node) =>
                node !== replacing &&
                node.phase !== 'removed' &&
                node.locationId === actor.locationId &&
                node.matureBounds !== undefined &&
                overlaps(bounds, node.matureBounds)
        )
    ) {
        return false
    }
    const cells = navigation.cellsInBounds(bounds)
    const oldCells = new Set(
        replacing?.collisionBounds === undefined
            ? []
            : navigation.cellsInBounds(replacing.collisionBounds)
    )
    if (
        cells.some(
            (index) =>
                (replacing === undefined &&
                    navigation.grid.plantable?.[index] !== true) ||
                (navigation.grid.solid[index] === true && !oldCells.has(index))
        )
    ) {
        return false
    }
    const reserved = nodes
        .filter(
            (node) =>
                node.locationId === actor.locationId && node.phase === 'growing'
        )
        .flatMap((node) =>
            node.matureBounds === undefined
                ? []
                : navigation.cellsInBounds(node.matureBounds)
        )
    return preservesAccess(navigation, actor.position, cells, reserved)
}

/** Rare planting operation: reject a future trunk that splits existing walkable land. */
function preservesAccess(
    navigation: NavigationService,
    origin: Vector2,
    blocked: number[],
    reserved: number[]
): boolean {
    const start = navigation.worldToTile(origin)
    const first = start.y * navigation.grid.width + start.x
    const before = flood(navigation, first, new Set(reserved))
    const added = new Set([...reserved, ...blocked])
    const outside = [...before].find(
        (cell) => !added.has(cell) && navigation.grid.solid[cell] !== true
    )
    if (outside === undefined) {
        return false
    }
    const after = flood(navigation, outside, added)
    for (const cell of before) {
        if (!added.has(cell) && !after.has(cell)) {
            return false
        }
    }
    return true
}

function flood(
    navigation: NavigationService,
    start: number,
    added: Set<number>
): Set<number> {
    const { width, height, solid } = navigation.grid
    const seen = new Set<number>([start])
    const queue = [start]
    for (const cell of queue) {
        const x = cell % width,
            y = Math.floor(cell / width)
        for (const next of [
            x > 0 ? cell - 1 : -1,
            x + 1 < width ? cell + 1 : -1,
            y > 0 ? cell - width : -1,
            y + 1 < height ? cell + width : -1,
        ]) {
            if (
                next < 0 ||
                seen.has(next) ||
                solid[next] === true ||
                added.has(next)
            ) {
                continue
            }
            seen.add(next)
            queue.push(next)
        }
    }
    return seen
}

export function resourceReachable(
    actor: Pick<GameCharacter, 'position'>,
    bounds: WorldObjectBounds,
    navigation: NavigationService
): boolean {
    const { x, y, width, height } = bounds
    const horizontal = Math.max(x, Math.min(x + width, actor.position.x))
    const vertical = Math.max(y, Math.min(y + height, actor.position.y))
    return [
        { x: horizontal, y: y - 1 },
        { x: horizontal, y: y + height + 1 },
        { x: x - 1, y: vertical },
        { x: x + width + 1, y: vertical },
    ].some(
        (point) =>
            Math.hypot(
                actor.position.x - point.x,
                actor.position.y - point.y
            ) <= 48 && navigation.hasLineOfSight(actor.position, point)
    )
}

/** Same exterior geometry for every controller; only reachable, visible paths qualify. */
export function resourceApproach(
    actor: Pick<GameCharacter, 'position'>,
    bounds: WorldObjectBounds,
    navigation: NavigationService,
    visibilityRange = Infinity
): Vector2 | undefined {
    const visible =
        visibilityRange === Infinity ||
        interactionApproachPoints(actor.position, [bounds]).some(
            (point) =>
                Math.hypot(
                    point.x - actor.position.x,
                    point.y - actor.position.y
                ) <= visibilityRange &&
                navigation.hasLineOfSight(actor.position, point)
        )
    if (!visible) {
        return undefined
    }
    return interactionApproachPoints(actor.position, [bounds], 12).find(
        (point) =>
            !navigation.isSolidTile(navigation.worldToTile(point)) &&
            (Math.hypot(
                point.x - actor.position.x,
                point.y - actor.position.y
            ) < 1 ||
                navigation.findPathWorld(actor.position, point).length > 0) &&
            resourceReachable({ position: point }, bounds, navigation)
    )
}
