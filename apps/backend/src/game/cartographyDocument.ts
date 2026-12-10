import type {
    CartographyFloor,
    CartographyItemSummary,
    CartographyMapSnapshot,
} from '@my-game-ratata/contracts'

import {
    createItemInstance,
    type InventoryItemInstance,
} from './inventoryItems'

export interface MapDocument extends Omit<
    CartographyMapSnapshot,
    'instanceId' | 'observations'
> {
    epoch: string
    surveys: Record<string, string[]>
}

export function emptyCartographyMap(
    epoch: string,
    key: string,
    kind: MapDocument['kind'],
    name: string,
    author: string
): MapDocument {
    return {
        epoch,
        key,
        kind,
        name,
        author,
        coverage: 0,
        revision: 0,
        areas: [],
        floors: [],
        stairs: [],
        surveys: {},
    }
}

export function createCartographyItem(
    document: MapDocument
): InventoryItemInstance {
    return { ...createItemInstance('cartographic_map'), mapDocument: document }
}

export function cartographySummary(
    document: MapDocument
): CartographyItemSummary {
    return {
        key: document.key,
        ...(document.kind === 'surface'
            ? { areaIds: document.areas.map(({ id }) => id) }
            : {}),
        name: document.name,
        author: document.author,
        coverage: document.coverage,
        entries:
            document.kind === 'surface'
                ? document.areas.map(({ name }) => name)
                : document.floors.map(
                      ({ floor, rooms }) =>
                          `${String(floor)} · ${String(rooms.length)}`
                  ),
    }
}

export function mapProjection(
    item: InventoryItemInstance,
    document: MapDocument
): CartographyMapSnapshot {
    const {
        surveys,
        key,
        kind,
        name,
        author,
        coverage,
        revision,
        areas,
        floors,
        stairs,
    } = document
    return {
        key,
        kind,
        name,
        author,
        coverage,
        revision,
        areas,
        floors,
        stairs,
        instanceId: item.instanceId,
        observations: Object.fromEntries(
            Object.entries(surveys).map(([id, points]) => [id, points.length])
        ),
    }
}

export function mergeCartographyMaps(
    target: MapDocument,
    source: MapDocument
): MapDocument {
    const areas = mergeById(target.areas, source.areas)
    const floors = target.floors
        .map((floor) => {
            const other = source.floors.find(({ id }) => id === floor.id)
            return other === undefined ? floor : mergeFloors(floor, other)
        })
        .concat(
            source.floors.filter(
                ({ id }) => !target.floors.some((floor) => floor.id === id)
            )
        )
    floors.sort((a, b) => a.floor - b.floor)
    return {
        ...target,
        areas,
        floors,
        stairs: mergeById(target.stairs, source.stairs),
        coverage:
            areas.length +
            floors.reduce((total, { rooms }) => total + rooms.length, 0),
    }
}

function mergeById<T extends { id: string }>(first: T[], second: T[]): T[] {
    const items = new Map(first.map((item) => [item.id, item]))
    for (const item of second) {
        if (!items.has(item.id)) {
            items.set(item.id, item)
        }
    }
    return [...items.values()]
}

function mergeFloors(
    first: CartographyFloor,
    second: CartographyFloor
): CartographyFloor {
    const rooms = mergeById(first.rooms, second.rooms)
    const normalRooms =
        first.roomCount - first.rooms.filter(({ secret }) => secret).length
    return {
        ...first,
        rooms,
        roomCount: normalRooms + rooms.filter(({ secret }) => secret).length,
        corridors: [...new Set([...first.corridors, ...second.corridors])].sort(
            (a, b) => a - b
        ),
    }
}
