import type { CharacterFacing, Vector2 } from '@my-game-ratata/contracts'
import { vec } from 'excalibur'

import { createSceneMapActor, SceneMapView } from '../../src/game/runtime/sceneMapActor'
import { loadRenderedTiledMap, type RenderedTiledMap } from '../../src/game/runtime/tiledMap'
import { characterFixture } from '../../src/game/testing/characterFixture'
import { dungeonFrame } from './dungeonLandingProbe'
import { mountEngine, startEngine, type TestEngine } from './engineSupport'

export interface WallJunctionView {
    asset: string
    column: number
    row: number
    side: 'east' | 'west'
    continues: boolean
    approachX?: number
}

export async function verifyDungeonWallJunctions(views: WallJunctionView[]) {
    const run = mountEngine()
    let position = { x: 0, y: 0 }
    const scene = new SceneMapView(run.engine, () => position)
    run.owner.addCleanup(() => scene.dispose())
    try {
        await startEngine(run)
        const observer = characterFixture('dungeon-junction-observer', {
            facing: 'down',
            lightSource: 'lantern',
        })
        const captures = []
        let currentMap: { asset: string; map: RenderedTiledMap } | undefined
        for (const { asset, column, row, side, continues, approachX } of views) {
            if (asset !== currentMap?.asset) {
                const map = await loadRenderedTiledMap('/game/map', asset)
                scene.setMap(map)
                currentMap = { asset, map }
            }
            const x = column * currentMap.map.tileWidth
            const y = row * currentMap.map.tileHeight
            run.engine.currentScene.camera.pos = vec(x + 8, y)
            run.engine.currentScene.camera.zoom = 2
            position = { x: x + (approachX ?? (side === 'east' ? 23 : -7)), y: y - 18 }
            scene.updateLighting([observer], observer.id)
            run.clock.step(16)
            const { imageUrl, colorAt } = await dungeonFrame(run)
            const sample = (dx: number, dy: number) => colorAt(x + dx, y + dy)[0]!
            const wall = side === 'east' ? 2 : 13
            const edge = currentMap.map.tileWidth - 1 - wall
            captures.push({
                name: `${continues ? 'continuing-rail' : 'wall-end'}-${side}-${row}`,
                imageUrl,
                cap: sample(wall, 4),
                masonry: sample(wall, 12),
                rails: approachX === undefined ? [sample(edge, 14)] : [],
                rearCap: continues ? [] : [sample(side === 'east' ? 19 : -4, 15), sample(edge, 20)],
                void: continues ? [] : [sample(wall, 20), sample(wall, 26)],
            })
        }
        return { ...run.contextStatus(), captures }
    } finally {
        await run.owner.cancel()
    }
}

export async function verifyDungeonMasonryEdges() {
    const run = mountEngine()
    let position = { x: 534, y: 792 }
    const scene = new SceneMapView(run.engine, () => position)
    run.owner.addCleanup(() => scene.dispose())
    try {
        const map = await loadRenderedTiledMap('/game/map', 'debug-masonry-edges.json')
        await startEngine(run)
        const camera = run.engine.currentScene.camera
        camera.zoom = 2
        camera.pos = vec(503, 788)
        const observer = characterFixture('masonry-edge-observer', {
            facing: 'left',
            lightSource: 'lantern',
        })
        scene.setMap({ ...map, dungeonLights: undefined })
        const wallRaw = await captureShadowWallEdge(run)
        scene.setMap(map)
        scene.updateLighting([observer], observer.id)
        const wallLit = await captureShadowWallEdge(run)
        camera.pos = vec(536, 734)
        position = { x: 556, y: 729 }
        const exitLit = await captureExitRail(run)
        scene.setMap({ ...map, dungeonLights: undefined })
        const exitRaw = await captureExitRail(run)
        return { ...run.contextStatus(), wallRaw, wallLit, exitRaw, exitLit }
    } finally {
        await run.owner.cancel()
    }
}

async function captureShadowWallEdge(run: TestEngine) {
    run.clock.step(16)
    const { imageUrl, colorAt } = await dungeonFrame(run)
    const columnPeak = (x: number) =>
        Math.max(...[788, 792, 796, 797].map((y) => colorAt(x, y)[0]!))
    return {
        imageUrl,
        edge: [507, 508, 509, 510, 511].map(columnPeak),
        edgeMortar: [787, 791, 795, 799].map((y) => colorAt(510, y)[0]!),
        adjacentBrick: [503, 504, 505, 506].map(columnPeak),
        visibleRail: colorAt(509, 767)[0]!,
        shadowedFloor: colorAt(465, 809)[0]!,
    }
}

async function captureExitRail(run: TestEngine) {
    run.clock.step(16)
    const { imageUrl, colorAt } = await dungeonFrame(run)
    return {
        imageUrl,
        rail: [721, 725, 729].map((y) => colorAt(541, y)[0]!),
        void: colorAt(514, 728)[0]!,
    }
}

export async function captureSolidBackedWall(
    run: TestEngine,
    scene: SceneMapView,
    light: (point: Vector2, facing: CharacterFacing) => void
) {
    scene.dispose()
    const map = await loadRenderedTiledMap('/game/map', 'native-masonry-solid-wall.json')
    const raw = createSceneMapActor(map)
    run.engine.add(raw)
    const camera = run.engine.currentScene.camera
    camera.clearAllStrategies()
    camera.pos = vec(144, 160)
    camera.zoom = 1.5

    const bare = await captureWallEnd(run)
    raw.kill()
    scene.setMap(map)
    light({ x: 144, y: 198 }, 'up')
    const south = await captureWallEnd(run)
    light({ x: 102, y: 148 }, 'right')
    const west = await captureWallEnd(run)
    light({ x: 186, y: 148 }, 'left')
    const east = await captureWallEnd(run)
    return { bare, south, west, east }
}

async function captureWallEnd(run: TestEngine) {
    const { imageUrl, colorAt } = await dungeonFrame(run)
    return {
        imageUrl,
        void: colorAt(144, 147)[0]!,
        shoulders: [112, 171].map((x) => {
            const sample = (start: number) => (y: number) =>
                Math.max(...[0, 1, 2, 3, 4].map((offset) => colorAt(start + offset, y)[0]!))
            const brightness = sample(x)
            // Measure the concealed surface behind the five-pixel reflected edge.
            const inside = sample(x < 144 ? x + 6 : x - 6)
            return {
                cap: Math.max(...[156, 157, 158, 159].map(brightness)),
                railAbove: Math.min(...[145, 149, 155].map(brightness)),
                courses: [160, 164, 168, 172].map(brightness),
                innerCourses: [160, 164, 168, 172].map(inside),
                mortar: [163, 167, 171, 175].map(brightness),
            }
        }),
    }
}
