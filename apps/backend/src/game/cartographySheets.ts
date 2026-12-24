import type {
    CartographySnapshot,
    MarkerDefinition,
} from '@my-game-ratata/contracts'
import { CARTOGRAPHY_STARS } from '@my-game-ratata/contracts'

import {
    createCartographyItem,
    emptyCartographyMap,
    type MapDocument,
    mapProjection,
    mergeCartographyMaps,
} from './cartographyDocument'
import {
    knowsCartography as knows,
    recordPractice,
    requiredViews,
} from './cartographyPractice'
import { prepareCartographyPayment } from './cartographySupplies'
import type { CartographyNotice } from './cartographySurvey'
import type { CartographySurveyPoint } from './cartographyWorld'
import type { GameCharacter } from './character'
import { addInventoryItems, type InventoryItemInstance } from './inventory'
import { availableInventoryQuantity } from './rewardReservations'
import { canPerformSkillAction } from './skillProgression'
import type { WorldLocations } from './worldLocations'
import type { LocationState } from './worldLocationState'

export function cartographyDocument(
    item: InventoryItemInstance,
    epoch: string | undefined
): MapDocument | undefined {
    return item.mapDocument?.epoch === epoch ? item.mapDocument : undefined
}

export function findCartographyItem(
    actor: GameCharacter,
    id: string,
    epoch: string | undefined
): InventoryItemInstance | undefined {
    return actor.inventory.find(
        (item) =>
            item.instanceId === id &&
            cartographyDocument(item, epoch) !== undefined &&
            availableInventoryQuantity(actor.inventory, id) > 0
    )
}
export function replaceInventory(
    actor: GameCharacter,
    plan: InventoryItemInstance[]
): void {
    actor.inventory.splice(0, actor.inventory.length, ...plan)
}

export function fieldView(
    actor: GameCharacter,
    location: LocationState,
    epoch: string | undefined,
    visiblePoints: () => CartographySurveyPoint[]
): CartographySnapshot {
    const learned = knows(actor, CARTOGRAPHY_STARS.root)
    const { grid } = location.navigation
    const ready = learned && actor.alive && !actor.tags.has('offline')
    const maps = actor.inventory.flatMap((item) => {
        const doc = cartographyDocument(item, epoch)
        return doc === undefined ? [] : [mapProjection(item, doc)]
    })
    return {
        learned,
        canCopy: knows(actor, CARTOGRAPHY_STARS.copy),
        canMerge: knows(actor, CARTOGRAPHY_STARS.merge),
        columns: location.description.columns,
        rows: location.description.rows,
        maps,
        ...localDrawingView(actor, location, epoch, ready, visiblePoints),
        ...(ready
            ? {
                  pose: {
                      locationId: actor.locationId,
                      position: {
                          x: actor.position.x / grid.tileWidth,
                          y: actor.position.y / grid.tileHeight,
                      },
                  },
              }
            : {}),
    }
}

export function reproduceSheet(
    actor: GameCharacter,
    ids: string[],
    merge: boolean,
    now: number,
    epoch: string | undefined,
    notice: CartographyNotice
): void {
    if (
        !knows(
            actor,
            merge ? CARTOGRAPHY_STARS.merge : CARTOGRAPHY_STARS.copy
        ) ||
        !canPerformSkillAction(actor, now)
    ) {
        notice(
            actor,
            'Эта работа пока недоступна.',
            'This work is unavailable right now.'
        )
        return
    }
    const originals = ids.map(
        (id) => findCartographyItem(actor, id, epoch)?.mapDocument
    )
    const first = originals[0]
    if (
        first === undefined ||
        originals.some((map) => map?.key !== first.key)
    ) {
        notice(
            actor,
            'Выбери доступные карты одной местности.',
            'Choose sheets for the same location.'
        )
        return
    }
    const map = originals.reduce<MapDocument>(
        (combined, next) =>
            next === undefined
                ? combined
                : mergeCartographyMaps(combined, next),
        emptyCartographyMap(
            first.epoch,
            first.key,
            first.kind,
            first.name,
            actor.nickname
        )
    )
    if (map.coverage === 0) {
        notice(
            actor,
            'На этих листах нет законченных зарисовок.',
            'There are no finished sketches to copy.'
        )
        return
    }
    const plan = prepareCartographyPayment(
        actor,
        { paper: 1, nibs: map.coverage, ink: 2 * map.coverage },
        notice
    )
    if (plan === undefined) {
        return
    }
    if (!addInventoryItems(plan, [createCartographyItem(map)])) {
        notice(
            actor,
            'Для нового листа нужно место в сумке.',
            'Make room in your bag for the new sheet.'
        )
        return
    }
    replaceInventory(actor, plan)
    if (!merge) {
        recordPractice(actor, 'copy', coverageSignature(map))
    }
    notice(actor, 'Новый лист готов.', 'The new sheet is ready.')
}

function coverageSignature(map: MapDocument): string {
    const entryIds = [
        ...map.areas.map(({ id }) => id),
        ...map.floors.flatMap(({ rooms }) => rooms.map(({ id }) => id)),
    ]
    return JSON.stringify([map.key, ...entryIds.sort()])
}

function localDrawingView(
    actor: GameCharacter,
    location: LocationState,
    epoch: string | undefined,
    ready: boolean,
    visiblePoints: () => CartographySurveyPoint[]
): Pick<CartographySnapshot, 'surveys' | 'surveyRequired'> {
    if (!ready) {
        return { surveys: [] }
    }
    const { id, dungeonId } = location.description
    const sheets = actor.inventory.flatMap((item) =>
        item.mapDocument?.epoch === epoch && item.mapDocument !== undefined
            ? [{ instanceId: item.instanceId, document: item.mapDocument }]
            : []
    )
    const pointSheets = (point: CartographySurveyPoint) =>
        sheets
            .filter(({ document }) =>
                point.recordId !== undefined
                    ? document.surveys[id]?.includes(point.recordId) === true ||
                      document.areas.some((area) => area.id === id)
                    : document.floors.some(
                          (floor) =>
                              floor.id === id &&
                              floor.rooms.some((room) => room.id === point.id)
                      )
            )
            .map(({ instanceId }) => instanceId)
    return {
        surveys: visiblePoints().map((point) => ({
            id: point.id,
            position: point.position,
            recordedOn: pointSheets(point),
        })),
        ...(dungeonId === undefined
            ? { surveyRequired: requiredViews(actor) }
            : {}),
    }
}

export function markersForAtlas(
    world: WorldLocations,
    markers: readonly MarkerDefinition[]
): MarkerDefinition[] {
    return markers.flatMap((marker) => {
        const grid = world.locations.get(marker.locationId)?.navigation.grid
        if (grid === undefined) {
            return []
        }
        return [
            {
                ...marker,
                position: {
                    x: marker.position.x / grid.tileWidth,
                    y: marker.position.y / grid.tileHeight,
                },
            },
        ]
    })
}
