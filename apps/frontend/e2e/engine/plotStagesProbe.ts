import { compilePlot, type PlotSnapshot } from '@my-game-ratata/contracts'
import { vec } from 'excalibur'

import { PlotViews } from '../../src/game/runtime/plotViews'
import { loadRenderedTiledMap } from '../../src/game/runtime/tiledMap'
import { dungeonFrame } from './dungeonLandingProbe'
import { mountEngine, startEngine } from './engineSupport'

const site: PlotSnapshot = {
    id: 'home',
    locationId: 'map-0-0',
    x: 2,
    y: 1,
    revision: 1,
    marker: { x: 24, y: 72 },
    blueprint: {
        version: 1,
        name: 'Home',
        width: 6,
        height: 6,
        house: { x: 0, y: 0, width: 5, height: 5, doorX: 2, red: true, stone: false },
        pieces: [
            { id: 'wall', kind: 'partition', x: 1, y: 2 },
            { id: 'bench', kind: 'bench', x: 1, y: 1 },
        ],
    },
    built: [],
    stock: {},
    remaining: {},
    canWork: true,
    canEdit: true,
    paused: false,
    complete: false,
    level: 0,
    plannerName: 'Builder',
}

/** Exercise real scene reconciliation and the distributed surface atlas in WebGL. */
export async function verifyPlotStages() {
    const run = mountEngine()
    const views = new PlotViews(run.engine)
    run.owner.addCleanup(() => views.dispose())
    try {
        const map = await loadRenderedTiledMap('/game/map', site.locationId + '.json')
        await startEngine(run)
        views.setMap({ ...map, buildings: [] })
        run.engine.currentScene.camera.pos = vec(80, 60)
        const plan = compilePlot(site.blueprint)
        const roof = plan.findIndex(({ kind }) => kind === 'roof')
        const frames = []
        for (const [name, count, inside] of [
            ['marked', 0, false],
            ['base', 1, false],
            ['floor', 2, false],
            ['walls', roof, false],
            ['covered', roof + 1, false],
            ['furnished', plan.length, false],
            ['inside', plan.length, true],
        ] as const) {
            const plot = { ...site, built: plan.slice(0, count), complete: count === plan.length }
            views.update(inside ? { x: 72, y: 72 } : { x: 8, y: 108 }, [plot])
            const { imageUrl, colorAt } = await dungeonFrame(run)
            const tile = (x: number, y: number) =>
                Array.from({ length: 196 }, (_, i) =>
                    colorAt(x * 16 + 1 + (i % 14), y * 16 + 1 + Math.floor(i / 14)).join(',')
                ).join(' ')
            frames.push({
                name,
                imageUrl,
                wall: tile(2, 1),
                bench: tile(3, 2),
                partition: tile(3, 3),
                covered: views.buildings.coverStates().at(0)?.visible,
            })
        }
        return { ...run.contextStatus(), frames }
    } finally {
        await run.owner.cancel()
    }
}
