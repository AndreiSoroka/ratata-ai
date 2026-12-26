import {
    type CharacterSnapshot,
    PORTABLE_LIGHT_RADIUS,
    type Vector2,
    type ViewportBounds,
} from '@my-game-ratata/contracts'
import { Canvas, type Engine, type PostDrawEvent } from 'excalibur'

import {
    dungeonCapLightPath,
    dungeonLightPath,
    type DungeonOcclusion,
    dungeonOcclusion,
} from './dungeonShadow'
import type { DungeonLight } from './mapDungeonLights'
import { dungeonOverhangArea, dungeonWallEdgeArea } from './mapDungeonMasonry'
import type { MapVisibility } from './mapVisibility'

const maxMaskSize = 480
const maxCarriedLights = 24
const footingRadius = 24
const masonryReflectionRadius = 56
const portalRadius = 34
const portableOffsetRatio = 0.25
const shade = 'rgba(4, 3, 8, 0.985)'
export const dungeonDarknessDepth = 20_000

const forward: Record<CharacterSnapshot['facing'], Vector2> = {
    up: { x: 0, y: -1 },
    down: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
    right: { x: 1, y: 0 },
}

interface LightMask extends DungeonLight {
    occlusion?: DungeonOcclusion
    strength: number
    cool?: boolean
    gradientCenter?: Vector2
}

interface DungeonFrame {
    bounds: ViewportBounds
    observer: Vector2 | undefined
    lights: LightMask[]
}

/** Shade the world and its markers below the nearby sign hint. */
export class SceneDungeonLighting {
    private visibility: MapVisibility | undefined
    private wallLights: LightMask[] = []
    private carriedLights: Pick<CharacterSnapshot, 'id' | 'lightSource' | 'facing'>[] = []
    private playerId: string | undefined
    private mask: Canvas | undefined
    private frame: DungeonFrame | undefined
    private signature: string | undefined

    public constructor(
        private readonly engine: Engine,
        private readonly positionOf: (id: string) => Vector2 | undefined,
        private readonly portalPositions: () => Vector2[] = () => []
    ) {}

    public setMap(lights: readonly DungeonLight[] | undefined, visibility: MapVisibility): void {
        this.dispose()
        if (!lights) return

        this.visibility = visibility
        this.wallLights = lights.map((light) => ({
            ...light,
            strength: 0.98,
        }))
        this.refreshOcclusion()
        this.mask = new Canvas({ width: 1, height: 1, cache: true, draw: this.rasterize })
        this.engine.on('postdraw', this.draw)
    }

    public refreshOcclusion(): void {
        if (!this.visibility) return
        for (const light of this.wallLights)
            light.occlusion = dungeonOcclusion(this.visibility, light, light.radius)
        this.signature = undefined
    }

    public removeWallLights(taken: ReadonlySet<string>): void {
        const remaining = this.wallLights.filter(({ torchId }) => !torchId || !taken.has(torchId))
        if (remaining.length === this.wallLights.length) return
        this.wallLights = remaining
        this.signature = undefined
    }

    public sync(characters: readonly CharacterSnapshot[], playerId: string | undefined): void {
        if (!this.visibility) return
        this.playerId = playerId
        this.carriedLights = characters.filter(({ alive, lightSource }) => alive && lightSource)
    }

    public get observerPosition(): Vector2 | undefined {
        return this.playerId ? this.positionOf(this.playerId) : undefined
    }

    public dispose(): void {
        if (this.visibility) this.engine.off('postdraw', this.draw)
        this.visibility = this.mask = this.frame = this.signature = this.playerId = undefined
        this.wallLights = this.carriedLights = []
    }

    private readonly draw = ({ ctx }: PostDrawEvent): void => {
        const mask = this.mask
        if (!mask) return
        const bounds = this.engine.screen.getWorldBounds()
        const { width, height } = this.engine.screen.resolution
        if (width <= 0 || height <= 0 || bounds.width <= 0 || bounds.height <= 0) return
        this.updateMask(mask, bounds)

        ctx.save()
        ctx.z = dungeonDarknessDepth
        ctx.scale(width / mask.width, height / mask.height)
        mask.draw(ctx, 0, 0)
        ctx.restore()
    }

    private updateMask(
        mask: Canvas,
        bounds: ViewportBounds & { width: number; height: number }
    ): void {
        const observer = this.observerPosition
        const carried = this.visibleCarriedLights(bounds, observer)
        const portals = this.portalPositions()
            .map((position) => ({ ...position, radius: portalRadius, strength: 0.92, cool: true }))
            .filter((light) => intersectsView(light, bounds))
        const scale = Math.min(1, maxMaskSize / Math.max(bounds.width, bounds.height))
        const maskWidth = Math.ceil(bounds.width * scale)
        const maskHeight = Math.ceil(bounds.height * scale)
        const signature = JSON.stringify([
            maskWidth,
            maskHeight,
            bounds.left,
            bounds.top,
            bounds.right,
            bounds.bottom,
            observer,
            carried,
            portals,
        ])
        if (signature === this.signature) return

        this.signature = signature
        if (mask.width !== maskWidth) mask.width = maskWidth
        if (mask.height !== maskHeight) mask.height = maskHeight
        this.frame = {
            bounds,
            observer,
            lights: [
                ...this.wallLights.filter((light) => intersectsView(light, bounds)),
                ...carried,
                ...portals,
            ],
        }
        mask.flagDirty()
    }

    private visibleCarriedLights(
        bounds: ViewportBounds,
        observer: Vector2 | undefined
    ): LightMask[] {
        const carried: LightMask[] = []
        for (const { id, lightSource, facing } of this.carriedLights) {
            const position = this.positionOf(id)
            if (!position || !lightSource) continue
            const radius = PORTABLE_LIGHT_RADIUS[lightSource]
            const offset = radius * portableOffsetRatio
            const direction = forward[facing]
            const light = {
                ...position,
                radius,
                gradientCenter: {
                    x: position.x + direction.x * offset,
                    y: position.y + direction.y * offset,
                },
                strength: 0.98,
            }
            if (intersectsView(light, bounds)) carried.push(light)
        }
        // Limit the work using the closest lights first and always keep the observer's own light.
        if (observer && carried.length > maxCarriedLights)
            carried.sort((a, b) => distanceSquared(a, observer) - distanceSquared(b, observer))
        return carried.slice(0, maxCarriedLights)
    }

    private readonly rasterize = (context: CanvasRenderingContext2D): void => {
        const { frame, mask, visibility } = this
        if (!frame || !mask || !visibility) return
        const { bounds, observer, lights } = frame
        context.fillStyle = shade
        context.fillRect(0, 0, mask.width, mask.height)
        if (!observer) return

        const width = bounds.right - bounds.left
        const height = bounds.bottom - bounds.top
        context.scale(mask.width / width, mask.height / height)
        context.translate(-bounds.left, -bounds.top)
        const viewRadius = Math.hypot(
            Math.max(Math.abs(observer.x - bounds.left), Math.abs(observer.x - bounds.right)),
            Math.max(Math.abs(observer.y - bounds.top), Math.abs(observer.y - bounds.bottom))
        )
        const view = dungeonOcclusion(visibility, observer, viewRadius, bounds)
        const lighting = lights.map((light) => ({
            ...light,
            // Shift the halo, but still trace every shadow ray from the carrier.
            occlusion:
                light.occlusion ??
                dungeonOcclusion(
                    visibility,
                    light,
                    light.radius * (light.gradientCenter ? 1 + portableOffsetRatio : 1)
                ),
        }))
        const overhang = dungeonOverhangArea(visibility, bounds)
        context.save()
        if (overhang) {
            const outsideCaps = new Path2D()
            outsideCaps.rect(bounds.left, bounds.top, width, height)
            outsideCaps.addPath(overhang)
            context.clip(outsideCaps, 'evenodd')
        }
        const wallEdge = dungeonWallEdgeArea(visibility, view)
        if (wallEdge) {
            context.globalCompositeOperation = 'destination-out'
            revealLight(
                context,
                { ...observer, radius: masonryReflectionRadius, strength: 0.8 },
                wallEdge
            )
        }
        revealDungeonLayer(context, view, observer, lighting, dungeonLightPath)
        context.restore()

        if (!overhang) return
        context.save()
        context.clip(overhang)
        revealDungeonLayer(context, view, observer, lighting, dungeonCapLightPath)
        context.restore()
    }
}

function revealDungeonLayer(
    context: CanvasRenderingContext2D,
    view: DungeonOcclusion,
    observer: Vector2,
    lights: readonly (LightMask & { occlusion: DungeonOcclusion })[],
    lightPath: typeof dungeonLightPath
): void {
    context.clip(lightPath(view))
    context.globalCompositeOperation = 'destination-out'
    // A faint pool of reflected light lets the player see the ground underfoot.
    revealLight(context, { ...observer, radius: footingRadius, strength: 0.28 })
    for (const light of lights) revealLight(context, light, lightPath(light.occlusion, view))
}

function intersectsView(light: LightMask, bounds: ViewportBounds): boolean {
    const { x, y } = light.gradientCenter ?? light
    const { radius } = light
    return (
        x + radius >= bounds.left &&
        x - radius <= bounds.right &&
        y + radius >= bounds.top &&
        y - radius <= bounds.bottom
    )
}

function distanceSquared(a: Vector2, b: Vector2): number {
    return (a.x - b.x) ** 2 + (a.y - b.y) ** 2
}

function revealLight(context: CanvasRenderingContext2D, light: LightMask, path?: Path2D): void {
    const { x, y } = light.gradientCenter ?? light
    const { radius, strength } = light
    const halo = context.createRadialGradient(x, y, 0, x, y, radius)
    halo.addColorStop(0, `rgba(0, 0, 0, ${strength})`)
    halo.addColorStop(0.28, `rgba(0, 0, 0, ${strength * 0.93})`)
    halo.addColorStop(0.7, `rgba(0, 0, 0, ${strength * 0.34})`)
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)')
    context.save()
    if (path) context.clip(path)
    context.fillStyle = halo
    context.fillRect(x - radius, y - radius, radius * 2, radius * 2)
    if (light.cool) {
        const glow = context.createRadialGradient(x, y, 0, x, y, radius)
        glow.addColorStop(0, 'rgba(106, 160, 255, 0.30)')
        glow.addColorStop(1, 'rgba(106, 160, 255, 0)')
        context.globalCompositeOperation = 'source-over'
        context.fillStyle = glow
        context.fillRect(x - radius, y - radius, radius * 2, radius * 2)
    }
    context.restore()
}
