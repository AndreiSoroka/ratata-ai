import { vec } from 'excalibur'

import { SceneMapView } from '../../src/game/runtime/sceneMapActor'
import { loadRenderedTiledMap, type RenderedTiledMap } from '../../src/game/runtime/tiledMap'
import { characterFixture } from '../../src/game/testing/characterFixture'
import { dungeonFrame } from './dungeonLandingProbe'
import { mountEngine, startEngine } from './engineSupport'

export interface StairView {
    asset: string
    entry: 'north' | 'east' | 'south' | 'west'
    direction: 'up' | 'down'
    arrival: { x: number; y: number }
    x: number
    y: number
}

const facing = { north: 'down', east: 'left', south: 'up', west: 'right' } as const

export async function verifyDungeonStairPerspective(views: StairView[]) {
    const run = mountEngine()
    let position = { x: 0, y: 0 }
    const scene = new SceneMapView(run.engine, () => position)
    run.owner.addCleanup(() => scene.dispose())
    try {
        await startEngine(run)
        const observer = characterFixture('stair-observer', { lightSource: 'lantern' })
        const captures = []
        let current: { asset: string; map: RenderedTiledMap } | undefined
        for (const view of views) {
            const { asset, x, y, entry, direction, arrival } = view
            if (current?.asset !== asset) {
                current = { asset, map: await loadRenderedTiledMap('/game/map', asset) }
                scene.setMap(current.map)
            }
            position = arrival
            run.engine.currentScene.camera.pos = vec(x + 16, y + 10)
            run.engine.currentScene.camera.zoom = 2
            scene.updateLighting([{ ...observer, facing: facing[entry] }], observer.id)
            run.clock.step(16)
            const { imageUrl } = await dungeonFrame(run)
            const profile = stairProfile(current.map, view)
            captures.push({ name: `${entry}-${direction}`, imageUrl, ...profile })
        }
        return { ...run.contextStatus(), captures }
    } finally {
        await run.owner.cancel()
    }
}

function stairProfile(map: RenderedTiledMap, view: StairView) {
    const { x, y, entry } = view
    const context = map.bitmap.getContext('2d')
    if (!context) throw new Error('Stair readback context is missing')
    const pixels = new Uint32Array(context.getImageData(x, y - 16, 32, 48).data.buffer)
    if (entry === 'north' || entry === 'south') {
        // Measure the outer edges of the rails away from the four-pixel wall cap.
        const width = (depth: number) => {
            const start = (16 + (entry === 'north' ? depth : 31 - depth)) * 32
            const row = pixels.subarray(start, start + 32)
            const left = row.findIndex((color) => color !== row[0])
            const right = row
                .slice()
                .reverse()
                .findIndex((color) => color !== row[31])
            if (left < 0 || right < 0) throw new Error('Missing vertical stair rails')
            return 32 - left - right
        }
        return { near: width(5), far: width(24) }
    }

    // The top of an ascent projects over the wall. A descent recedes into the dark opening.
    const back = map.dungeonFixtures?.stairBacking
    const wall =
        back?.x === x && back.y === y - 16
            ? new Uint32Array(back.bitmap.getContext('2d')!.getImageData(0, 0, 32, 16).data.buffer)
            : undefined
    const top = (depth: number) => {
        const column = entry === 'west' ? depth : 31 - depth
        for (let row = 0; wall && row < 16; row++) {
            const index = row * 32 + column
            if (pixels[index] !== wall[index]) return row - 16
        }
        const start = 16 * 32 + column
        // A flush tread starts with a highlighted edge. Otherwise the opening is flat above it.
        if (pixels[start] !== pixels[start + 32]) return 0
        for (let row = 2; row < 28; row++) {
            if (pixels[start + row * 32] !== pixels[start]) return row
        }
        throw new Error('Missing lateral stair tread')
    }
    return { near: top(2), far: top(27) }
}
