import { compilePlot, plotCatalog } from '../contracts/src/construction.ts'
import {
    plotCoverArt,
    plotGround,
    plotPieceArt,
} from '../contracts/src/plotArt.ts'
import { recordProp } from './generate-depth.mjs'
import { mapMessageText, mapTextProperties } from './generate-sign-text.mjs'

export function doorInteraction(
    id,
    locationId,
    key,
    nameKey,
    [x, y],
    state,
    appearance
) {
    return {
        id,
        name: mapMessageText(nameKey),
        type: 'door',
        x: x * 16,
        y: y * 16,
        width: 16,
        height: 16,
        rotation: 0,
        visible: true,
        properties: [
            {
                name: 'interactionId',
                type: 'string',
                value: `${locationId}:door:${key}`,
            },
            { name: 'doorState', type: 'string', value: state },
            ...mapTextProperties({ nameKey }),
            ...(appearance === undefined
                ? []
                : [
                      {
                          name: 'doorAppearance',
                          type: 'string',
                          value: appearance,
                      },
                  ]),
        ],
    }
}

// The Tiled export is just another projection of the same local plot as a live build.
export function addInteriorBuilding(ctx, definition) {
    const { at, terrain, plants, structures, objects, solid, covers } = ctx
    const { id, nameKey, kind, blueprint, decorations } = definition
    const { house } = blueprint
    const point = ([x, y]) => [definition.x + x, definition.y + y]
    const [x, y] = point([house.x, house.y])
    const { width: w, height: h, stone } = house
    const door = house.doorX - house.x
    const occupant = point(definition.service)
    const guest = definition.guest && point(definition.guest)
    const threshold = [x + door, y + h - 1]
    const destinations = [threshold, occupant]
    if (guest) destinations.push(guest)
    const cover = plotCoverArt(blueprint, true)
    for (let index = 0; index < cover.length; index++) {
        const i = at(x + (index % w), y + Math.floor(index / w))
        covers[i] = cover[index]
        terrain[i] = stone ? plotGround.stone : plotGround.wood
        structures[i] = plants[i] = objects[i] = solid[i] = 0
    }

    const fittings = new Map()
    const stations = {}
    for (const piece of compilePlot(blueprint)) {
        const { kind } = piece
        const [px, py] = point([piece.x, piece.y])
        const i = at(px, py)
        if (kind === 'foundation' || kind === 'roof' || kind === 'floor')
            continue
        if (kind === 'oven' || kind === 'furnace') {
            stations[kind] = [px, py]
            for (let dx = 0; dx < plotCatalog[kind].width; dx++)
                solid[at(px + dx, py)] = 1
            if (kind === 'oven') destinations.push([px, py + 1])
            continue
        }
        const art = plotPieceArt(piece, blueprint)
        if (
            [
                'wall',
                'entrance',
                'window',
                'partition',
                'door',
                'passage',
            ].includes(kind)
        ) {
            structures[i] = art.tiles[0]
            solid[i] = Number(plotCatalog[kind].solid)
            if (!solid[i]) terrain[i] = plotGround.threshold
        } else {
            fittings.set(piece.id, { kind, px, py, ...art })
        }
    }
    // Maintain authored depth order even though construction works by stage.
    const furnishings = blueprint.pieces.flatMap(({ id }) =>
        fittings.has(id) ? [fittings.get(id)] : []
    )
    // Decorations consume space like furniture but never grant an inventory or quest.
    for (const decoration of decorations) {
        const [px, py] = point([decoration.x, decoration.y])
        furnishings.splice(decoration.index, 0, {
            kind: decoration.kind,
            px,
            py,
            columns: 1,
            tiles: [decoration.kind === 'plant' ? 240 : 204],
        })
    }
    for (const { kind, px, py, columns, tiles } of furnishings) {
        if (!tiles.length)
            throw new Error(`Unsupported settlement fixture: ${kind}`)
        for (const [index, gid] of tiles.entries()) {
            const tx = px + (index % columns),
                ty = py + Math.floor(index / columns)
            const i = at(tx, ty)
            if (
                tx <= x ||
                tx >= x + w - 1 ||
                ty <= y ||
                ty >= y + h - 1 ||
                solid[i] ||
                destinations.some(([dx, dy]) => dx === tx && dy === ty)
            )
                throw new Error(
                    `Blocked furnishing in ${definition.key}: ${kind}`
                )
            objects[i] = gid
            solid[i] = 1
        }
        recordProp(
            ctx,
            px,
            py,
            columns,
            tiles.length / columns,
            tiles,
            'furniture',
            undefined,
            kind === 'table' || kind === 'bench'
        )
    }
    return {
        object: {
            id,
            name: mapMessageText(nameKey),
            type: 'building',
            x: x * 16,
            y: y * 16,
            width: w * 16,
            height: h * 16,
            rotation: 0,
            visible: true,
            properties: [
                { name: 'kind', type: 'string', value: kind },
                ...mapTextProperties({ nameKey }),
                { name: 'entryX', type: 'float', value: threshold[0] * 16 + 8 },
                { name: 'entryY', type: 'float', value: threshold[1] * 16 + 8 },
                {
                    name: 'interiorX',
                    type: 'float',
                    value: occupant[0] * 16 + 8,
                },
                {
                    name: 'interiorY',
                    type: 'float',
                    value: occupant[1] * 16 + 8,
                },
            ],
        },
        threshold,
        occupant,
        guest,
        front: [x + door, y + h],
        destinations,
        ...stations,
    }
}
