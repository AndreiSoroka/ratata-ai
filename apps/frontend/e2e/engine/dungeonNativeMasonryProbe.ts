import { type CharacterSnapshot, type DungeonRevealSnapshot } from '@my-game-ratata/contracts'
import { DefaultLoader, ImageSource, SpriteSheet, vec } from 'excalibur'

import { characterCatalog } from '../../src/game/assets/characterCatalog'
import { CharacterGraphics } from '../../src/game/runtime/characterGraphics'
import { createBundle, positionCharacterBundle } from '../../src/game/runtime/characterViewBundle'
import { MagicViews } from '../../src/game/runtime/magicViews'
import { PrayerAreaViews } from '../../src/game/runtime/prayerAreaViews'
import { SceneActors } from '../../src/game/runtime/sceneActors'
import { createSceneMapActor, SceneMapView } from '../../src/game/runtime/sceneMapActor'
import { loadRenderedTiledMap } from '../../src/game/runtime/tiledMap'
import { characterFixture, worldFixture } from '../../src/game/testing/characterFixture'
import { dungeonFrame } from './dungeonLandingProbe'
import { captureSolidBackedWall } from './dungeonWallJunctionProbe'
import { mountEngine, startEngine, type TestEngine } from './engineSupport'

const tile = 16
const rectangle = 'native-masonry-rectangle.json'
const passage = 'native-masonry-passage.json'
const secret = 'native-masonry-secret.json'
const corners = [
    { name: 'north-west', x: 3, y: 13, floorX: 1, floorY: 1 },
    { name: 'north-east', x: 21, y: 13, floorX: -1, floorY: 1 },
    { name: 'south-west', x: 3, y: 21, floorX: 1, floorY: -1 },
    { name: 'south-east', x: 21, y: 21, floorX: -1, floorY: -1 },
] as const
const mouths = [
    { name: 'lower-left', x: 10, y: 10, floorX: 1, floorY: 1 },
    { name: 'lower-right', x: 13, y: 10, floorX: -1, floorY: 1 },
    { name: 'upper-left', x: 10, y: 7, floorX: 1, floorY: -1 },
    { name: 'upper-right', x: 13, y: 7, floorX: -1, floorY: -1 },
] as const

type WallView = (typeof corners)[number] | (typeof mouths)[number]

function frameCamera(run: TestEngine, x: number, y: number, zoom = 2): void {
    const camera = run.engine.currentScene.camera
    camera.clearAllStrategies()
    camera.pos = vec(x, y)
    camera.zoom = zoom
}

function lightPosition({ x, y, floorX, floorY }: WallView) {
    return { x: x * tile + 8 + tile * floorX, y: y * tile + 8 + tile * floorY }
}

function redRows(
    colorAt: (x: number, y: number) => number[],
    x: number,
    y: number,
    width: number,
    height: number
): number[] {
    return Array.from({ length: height }, (_, row) =>
        Math.max(...Array.from({ length: width }, (_, col) => colorAt(x + col, y + row)[0]!))
    )
}

async function captureJoin(run: TestEngine, view: WallView, isCorner: boolean) {
    const x = view.x * tile
    const y = view.y * tile
    frameCamera(run, x + 8, y + 8, 2.5)
    const { imageUrl, colorAt } = await dungeonFrame(run)
    const railX = x + (view.floorX === 1 ? 11 : 0)
    const faceX = x + (isCorner ? view.floorX * tile : 0)
    return {
        name: view.name,
        imageUrl,
        rail: redRows(colorAt, railX, y, 5, tile),
        cap: redRows(colorAt, faceX, y - 4, tile, 4),
        bricks: redRows(colorAt, faceX + 5, y, 6, tile),
        void: colorAt(x + 8 - 6 * view.floorX, isCorner || view.floorY === 1 ? y - 10 : y + 22)[0]!,
    }
}

function playerSheet(image: ImageSource) {
    const { columns, rows, spriteHeight, spriteWidth } = characterCatalog.player
    return SpriteSheet.fromImageSource({
        grid: { columns, rows, spriteHeight, spriteWidth },
        image,
    })
}

export async function verifyNativeMasonry() {
    const run = mountEngine()
    const playerImage = new ImageSource(characterCatalog.player.src)
    let position = { x: 0, y: 0 }
    const scene = new SceneMapView(run.engine, () => position)
    run.owner.addCleanup(() => scene.dispose())
    try {
        await startEngine(run, new DefaultLoader({ loadables: [playerImage] }))
        const observer = characterFixture('masonry-observer', { lightSource: 'lantern' })
        const cornerShots = await captureJoins(run, scene, rectangle, corners, (view) => {
            position = lightPosition(view)
            scene.updateLighting(
                [{ ...observer, facing: view.floorY === 1 ? 'up' : 'down' }],
                observer.id
            )
        })
        const shoulderShots = await captureJoins(run, scene, passage, mouths, (view) => {
            position = lightPosition(view)
            scene.updateLighting(
                [{ ...observer, facing: view.floorY === 1 ? 'up' : 'down' }],
                observer.id
            )
        })
        const hero = await captureCornerHero(run, scene, observer, playerImage, (next) => {
            position = next
        })
        const wallEnd = await captureSolidBackedWall(run, scene, (next, facing) => {
            position = next
            scene.updateLighting([{ ...observer, facing }], observer.id)
        })
        return { ...run.contextStatus(), cornerShots, shoulderShots, hero, wallEnd }
    } finally {
        await run.owner.cancel()
    }
}

async function captureJoins(
    run: TestEngine,
    scene: SceneMapView,
    asset: typeof rectangle | typeof passage,
    views: readonly WallView[],
    light: (view: WallView) => void
) {
    scene.dispose()
    const map = await loadRenderedTiledMap('/game/map', asset)
    const raw = createSceneMapActor(map)
    run.engine.add(raw)
    const bare = []
    for (const view of views) bare.push(await captureJoin(run, view, asset === rectangle))
    raw.kill()
    scene.setMap(map)
    const lit = []
    for (const view of views) {
        light(view)
        lit.push(await captureJoin(run, view, asset === rectangle))
    }
    return { bare, lit }
}

async function captureCornerHero(
    run: TestEngine,
    scene: SceneMapView,
    observer: CharacterSnapshot,
    image: ImageSource,
    place: (position: CharacterSnapshot['position']) => void
) {
    const map = await loadRenderedTiledMap('/game/map', rectangle)
    scene.setMap(map)
    const position = { x: 333, y: 229 }
    const snapshot = {
        ...observer,
        facing: 'up' as const,
        position,
        movement: { ...observer.movement!, mode: 'walking' as const },
    }
    const bundle = createBundle()
    positionCharacterBundle(bundle, position, snapshot)
    new CharacterGraphics(new Map([['player', playerSheet(image)]])).update(
        bundle.body,
        snapshot,
        0
    )
    run.engine.add(bundle.body)
    place(position)
    scene.updateLighting([snapshot], snapshot.id)
    frameCamera(run, position.x - 12, position.y - 7, 3)
    run.clock.run(3)
    const { imageUrl, colorAt } = await dungeonFrame(run)
    bundle.body.kill()
    const shirt = [331, 333, 335, 336].map((x) => {
        const [red, , blue] = colorAt(x, 231)
        return blue! - red!
    })
    return { imageUrl, cornerRail: redRows(colorAt, 336, 211, 5, 12), shirt }
}

export async function verifyNativeMasonryColumns(reveals: DungeonRevealSnapshot[]) {
    const run = mountEngine()
    const image = new ImageSource(characterCatalog.player.src)
    const chestImage = new ImageSource('/game/map/assets/MysticWoods/objects/chest_01.png')
    const farmImage = new ImageSource('/game/map/assets/KenneyTinyFarm/tilemap_packed.png')
    const fireImage = new ImageSource('/game/assets/world/magic/fire-spells.png')
    try {
        await startEngine(
            run,
            new DefaultLoader({ loadables: [image, chestImage, farmImage, fireImage] })
        )
        const magic = new MagicViews(run.engine, fireImage)
        const scene = new SceneActors(
            run.engine,
            new Map([['player', playerSheet(image)]]),
            new Map(),
            { chestImage, farmImage, plantImage: image },
            magic,
            new PrayerAreaViews(run.engine, new Map())
        )
        run.owner.addCleanup(() => scene.dispose())
        const map = await loadRenderedTiledMap('/game/map', secret)
        const bases = [6 * map.width + 15, 6 * map.width + 19]
        const initiallyHidden = bases.every(
            (cell) => !map.visibility.dungeonColumnFootprints?.has(cell)
        )
        const observer = characterFixture('chest-room-observer', {
            lightSource: 'lantern',
            facing: 'up',
            position: { x: 280, y: 148 },
        })
        const first = await captureSecretColumns(run, scene, map, observer, reveals)
        const reloaded = await captureSecretColumns(
            run,
            scene,
            await loadRenderedTiledMap('/game/map', secret),
            observer,
            reveals
        )
        const footprints = bases.map((cell) => map.visibility.dungeonColumnFootprints?.get(cell))
        const solid = bases.map((cell) => map.visibility.solid[cell])
        const terrain = map.bitmap.getContext('2d')!
        const floor = [15, 19].map((x) => [
            ...terrain.getImageData(x * tile + 1, 6 * tile + 13, 1, 1).data,
        ])
        return {
            ...run.contextStatus(),
            initiallyHidden,
            solid,
            footprints,
            floor,
            first,
            reloaded,
        }
    } finally {
        await run.owner.cancel()
    }
}

async function captureSecretColumns(
    run: TestEngine,
    scene: SceneActors,
    map: Awaited<ReturnType<typeof loadRenderedTiledMap>>,
    observer: CharacterSnapshot,
    dungeonReveals: DungeonRevealSnapshot[]
) {
    scene.addMap(map)
    scene.update(
        {
            ...worldFixture([observer]),
            dungeonReveals,
            chests: [
                {
                    id: 'secret-chest',
                    position: { x: 280, y: 136 },
                    itemCount: 3,
                    state: 'closed',
                },
            ],
        },
        observer.id
    )
    frameCamera(run, 280, 106, 1.5)
    run.clock.run(3)
    const { imageUrl, colorAt } = await dungeonFrame(run)
    return {
        imageUrl,
        heads: [15, 19].map((x) => redRows(colorAt, x * tile + 4, 73, 8, 8)),
        shafts: [15, 19].map((x) => redRows(colorAt, x * tile + 4, 86, 8, 16)),
        pillars: [15, 19].map((x) =>
            Array.from({ length: tile * 48 }, (_, pixel) =>
                colorAt(x * tile + (pixel % tile), 68 + Math.floor(pixel / tile))
            )
        ),
    }
}
