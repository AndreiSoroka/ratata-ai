import { cityPlots } from '../contracts/src/cityPlots.ts'

/** Placement is data-only; rendering cannot make an invalid footprint fit. */
export const CITY_STYLES = ['grid', 'organic', 'ring']
export const CITY_GENERATION_VERSION = 9
export const CITY_BUILDINGS = cityPlots

const locations = {
    chapel: [16, 16],
    training: [65, 16],
    guild: [51, 16],
    library: [67, 44],
    inn: [16, 44],
    workshop: [29, 44],
    smithy: [55, 44],
    shop: [16, 55],
    herbalist: [28, 55],
    baker: [38, 16],
    cartographer: [51, 55],
    weaver: [62, 55],
}
const templates = Object.entries(locations).map(([key, [x, y]]) => {
    if (key === 'training') return { key, x, y, w: 15, h: 14 }
    const { width: w, height: h } = CITY_BUILDINGS.find(
        (plot) => plot.key === key
    ).blueprint
    return { key, x, y, w, h }
})

export function cityRandom(seed) {
    let state = 2166136261
    for (const c of String(seed))
        state = Math.imul(state ^ c.charCodeAt(0), 16777619) >>> 0
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0
        return state / 4294967296
    }
}
export function intersects(a, b, padding = 0) {
    return (
        a.x - padding < b.x + b.w &&
        a.x + a.w + padding > b.x &&
        a.y - padding < b.y + b.h &&
        a.y + a.h + padding > b.y
    )
}
export function rectangleCells(rectangle) {
    const cells = []
    for (let y = rectangle.y; y < rectangle.y + rectangle.h; y++)
        for (let x = rectangle.x; x < rectangle.x + rectangle.w; x++)
            cells.push([x, y])
    return cells
}
function mirrored(rectangle, flipX, flipY) {
    return {
        ...rectangle,
        x: flipX ? 97 - rectangle.x - rectangle.w : rectangle.x,
        y: flipY ? 81 - rectangle.y - rectangle.h : rectangle.y,
    }
}
function roadRectangles(plaza, style) {
    const result = [
        { x: 0, y: 39, w: 96, h: 3 },
        { x: 47, y: 0, w: 3, h: 80 },
    ]
    if (style === 'ring')
        result.push(
            { x: plaza.x - 3, y: plaza.y - 3, w: plaza.w + 6, h: 3 },
            { x: plaza.x - 3, y: plaza.y + plaza.h, w: plaza.w + 6, h: 3 },
            { x: plaza.x - 3, y: plaza.y, w: 3, h: plaza.h },
            { x: plaza.x + plaza.w, y: plaza.y, w: 3, h: plaza.h }
        )
    return result
}
function permitted(rectangle, occupied, plaza, roads, fortificationReserved) {
    return (
        rectangle.x >= 16 &&
        rectangle.y >= 16 &&
        rectangle.x + rectangle.w <= 81 &&
        rectangle.y + rectangle.h <= 65 &&
        !intersects(rectangle, plaza) &&
        !occupied.some((other) => intersects(rectangle, other, 2)) &&
        !roads.some((road) => intersects(rectangle, road)) &&
        rectangleCells(rectangle).every(
            ([x, y]) => !fortificationReserved[y * 96 + x]
        )
    )
}

/** 32 layout attempts, each at most 128 candidates per authored plot. */
export function planCity(
    seed,
    requestedStyle,
    fortificationReserved,
    options = {}
) {
    const random = cityRandom(`${seed}:city-layout:v${CITY_GENERATION_VERSION}`)
    const styleRoll = random()
    const style =
        requestedStyle ??
        CITY_STYLES[Math.floor(styleRoll * CITY_STYLES.length)]
    if (!CITY_STYLES.includes(style))
        throw new Error(`Unknown city layout style: ${style}`)
    const flipX = random() < 0.5,
        flipY = random() < 0.5
    const plaza = mirrored({ x: 42, y: 35, w: 10, h: 10 }, flipX, flipY)
    const roads = roadRectangles(plaza, style)
    const preferred = templates.map((plot) => mirrored(plot, flipX, flipY))
    const order = [...preferred].sort((a, b) =>
        a.key === 'chapel'
            ? -1
            : b.key === 'chapel'
              ? 1
              : a.key === 'training'
                ? -1
                : b.key === 'training'
                  ? 1
                  : b.w * b.h - a.w * a.h
    )
    for (
        let attempt = 0;
        attempt < (options.forceFallback ? 0 : 32);
        attempt++
    ) {
        const plots = []
        for (const base of order) {
            let selected
            for (let candidate = 0; candidate < 128; candidate++) {
                const radius =
                    style === 'organic' ? 4 : style === 'ring' ? 2 : 1
                const jitter = () =>
                    Math.floor(random() * (radius * 2 + 1)) - radius
                const test = {
                    ...base,
                    x: base.x + jitter(),
                    y: base.y + jitter(),
                }
                if (
                    !permitted(test, plots, plaza, roads, fortificationReserved)
                )
                    continue
                selected = test
                break
            }
            if (!selected) break
            plots.push(selected)
        }
        if (plots.length === preferred.length)
            return {
                style,
                plaza,
                roads,
                plots,
                fallback: false,
                attempts: attempt + 1,
            }
    }
    const plots = []
    for (const rectangle of order) {
        if (!permitted(rectangle, plots, plaza, roads, fortificationReserved))
            throw new Error(
                `Invalid checked ${style} city template: ${rectangle.key}`
            )
        plots.push(rectangle)
    }
    return { style, plaza, roads, plots, fallback: true, attempts: 32 }
}
