import { barnPlot } from '../contracts/src/cityPlots.ts'
import { ABANDONED_FARM_PLOTS, FARM_PLOTS } from '../contracts/src/farms.ts'
import { soilGid } from './generate-ground.mjs'
import { addInteriorBuilding, doorInteraction } from './generate-interiors.mjs'
import {
    mapMessageText,
    mapObjectContent,
    mapTextProperties,
    signContent,
} from './generate-sign-text.mjs'

const farm = 768
const town = 512

export function addFarmSettlement(ctx, location) {
    const { width, height, at, terrain, plants, objects, solid } = ctx
    const plots = FARM_PLOTS.filter((plot) => plot.locationId === location.id)
    if (!plots.length)
        throw new Error(`No shared farm plots for ${location.id}`)
    // A reclaimed clearing west of the encounters, connected to the east-west road.
    clearFarmGround(ctx, 19, 43, 38, 53)
    // Skirt the beds so their soil is never marked as a cart road.
    for (let y = 40; y <= 43; y += 1) paveFarmPath(ctx, 30, y)
    for (let x = 30; x <= 38; x += 1) paveFarmPath(ctx, x, 43)
    for (let y = 43; y <= 51; y += 1) paveFarmPath(ctx, 38, y)
    for (let y = 48; y <= 53; y += 1) paveFarmPath(ctx, 30, y)
    for (let x = 24; x <= 37; x += 1) paveFarmPath(ctx, x, 51)
    const covers = Array(width * height).fill(0)
    const barn = addInteriorBuilding(
        { ...ctx, covers },
        {
            ...barnPlot,
            id: 100,
            x: 21,
            y: 44,
        }
    )
    paintBarnCover(ctx, covers, 21, 44)
    paveFarmPath(ctx, 24, 51)
    for (const plot of plots) {
        const [x, y] = paintFarmBed(ctx, plot)
        paveFarmPath(ctx, x, y + 2)
        paveFarmPath(ctx, x, y + 3)
        paveFarmPath(ctx, x, y + 4)
    }
    // Hay, produce crates, a water trough and a few decorative wheat rows.
    for (const [x, y, tile] of [
        [20, 44, 96],
        [20, 45, 97],
        [28, 49, 71],
        [37, 49, 85],
        [28, 52, 110],
        [29, 52, 111],
    ]) {
        objects[at(x, y)] = farm + tile
        solid[at(x, y)] = 1
    }
    for (let x = 21; x <= 27; x += 1) {
        terrain[at(x, 53)] = soilGid + 1
        plants[at(x, 53)] = farm + 66
    }
    for (const x of [20, 21, 22, 26, 27, 31, 32, 34, 35, 37]) {
        objects[at(x, 52)] = town + 81
        solid[at(x, 52)] = 1
    }
    return {
        covers,
        buildings: [barn.object],
        interactions: [
            doorInteraction(
                39000,
                location.id,
                'farm-barn',
                barnPlot.nameKey,
                barn.threshold,
                'open'
            ),
        ],
        landmarks: [farmLandmark('farm', 30, 42)],
        plots: farmPlotObjects(plots),
    }
}

export function addAbandonedFarmSettlement(ctx, location) {
    const { width, height, at, plants, objects, solid } = ctx
    clearFarmGround(ctx, 37, 47, 45, 57)
    // The frontage meets the central road. It leaves the pond to the west intact.
    for (let x = 37; x <= 47; x += 1) paveFarmPath(ctx, x, 54)
    for (const plot of ABANDONED_FARM_PLOTS) paintFarmBed(ctx, plot)

    const covers = Array(width * height).fill(0)
    const nameKey = mapObjectContent('abandonedFarmBarn.name').nameKey
    const barn = addInteriorBuilding(
        { ...ctx, covers },
        {
            ...barnPlot,
            key: 'abandoned-farm',
            kind: 'abandoned_farm',
            nameKey,
            blueprint: { ...barnPlot.blueprint, pieces: [] },
            decorations: [],
            id: 100,
            x: 37,
            y: 47,
        }
    )
    paintBarnCover(ctx, covers, 37, 47)
    for (const [x, y] of [
        [41, 48],
        [42, 48],
        [42, 49],
    ])
        covers[at(x, y)] = 0
    for (const [x, y, tile] of [
        [44, 49, 25],
        [45, 51, 26],
        [44, 52, 17],
    ])
        plants[at(x, y)] = tile
    for (const [x, y] of [
        [44, 47],
        [45, 47],
        [45, 48],
    ]) {
        objects[at(x, y)] = town + 81
        solid[at(x, y)] = 1
    }
    return {
        covers,
        buildings: [barn.object],
        interactions: [
            doorInteraction(
                39000,
                location.id,
                'abandoned-farm-barn',
                nameKey,
                barn.threshold,
                'open'
            ),
        ],
        landmarks: [
            farmLandmark(
                'abandoned_farm',
                44,
                54,
                `${location.id}:sign:abandoned-farm`
            ),
        ],
        plots: farmPlotObjects(ABANDONED_FARM_PLOTS),
    }
}

function clearFarmGround(ctx, left, top, right, bottom) {
    const {
        at,
        grass,
        terrain,
        plants,
        structures,
        objects,
        solid,
        reserved,
        roads,
    } = ctx
    for (let y = top; y <= bottom; y += 1)
        for (let x = left; x <= right; x += 1) {
            const i = at(x, y)
            roads[i] = false
            grass[i] = 37
            terrain[i] = 0
            plants[i] = 0
            structures[i] = 0
            objects[i] = 0
            solid[i] = 0
            reserved[i] = true
        }
}

function paveFarmPath(ctx, x, y) {
    const { at, terrain, plants, objects, solid, reserved, roads } = ctx
    const i = at(x, y)
    terrain[i] = town + 25
    plants[i] = 0
    objects[i] = 0
    solid[i] = 0
    reserved[i] = true
    roads[i] = true
}

function paintFarmBed(ctx, plot) {
    const { at, terrain, plants, objects, solid, reserved } = ctx
    const x = Math.floor(plot.position.x / 16)
    const y = Math.floor(plot.position.y / 16)
    // The client renders the bed center from the server plot phase.
    for (let dx = -1; dx <= 1; dx += 1)
        for (let dy = -1; dy <= 1; dy += 1) {
            const i = at(x + dx, y + dy)
            terrain[i] = soilGid + dx + 1
            plants[i] = 0
            objects[i] = 0
            solid[i] = 0
            reserved[i] = true
        }
    return [x, y]
}

// Original Tiny Farm roof and facade above the walls and floor.
function paintBarnCover({ at }, covers, x, y) {
    for (let dy = 0; dy < 7; dy += 1)
        for (let dx = 0; dx < 7; dx += 1) {
            const side = dx === 0 ? 0 : dx === 6 ? 2 : 1
            const tile =
                dy < 4
                    ? dx === 0
                        ? dy === 0
                            ? 93
                            : dy === 3
                              ? 117
                              : 105
                        : dx === 6
                          ? dy === 0
                              ? 95
                              : dy === 3
                                ? 119
                                : 107
                          : dx === 3
                            ? dy === 0
                                ? 94
                                : dy === 3
                                  ? 118
                                  : 106
                            : 107
                    : dy === 4
                      ? 90 + side
                      : dy === 5
                        ? 102 + side
                        : 114 + side
            covers[at(x + dx, y + dy)] = farm + tile
        }
    covers[at(x + 3, y + 6)] = town + 74
}

function farmLandmark(kind, x, y, interactionId) {
    const texts = signContent(kind)
    return {
        id: 1,
        name: mapMessageText(texts.nameKey),
        type: 'landmark',
        point: true,
        x: x * 16 + 8,
        y: y * 16 + 8,
        width: 0,
        height: 0,
        rotation: 0,
        visible: true,
        properties: [
            { name: 'kind', type: 'string', value: kind },
            ...mapTextProperties(texts),
            ...(interactionId === undefined
                ? []
                : [
                      {
                          name: 'interactionId',
                          type: 'string',
                          value: interactionId,
                      },
                  ]),
        ],
    }
}

function farmPlotObjects(plots) {
    return plots.map((plot, index) => ({
        id: 200 + index,
        name: plot.name,
        type: 'farm_plot',
        point: true,
        ...plot.position,
        width: 0,
        height: 0,
        rotation: 0,
        visible: true,
        properties: [
            { name: 'plotId', type: 'string', value: plot.id },
            { name: 'crop', type: 'string', value: plot.crop },
        ],
    }))
}
