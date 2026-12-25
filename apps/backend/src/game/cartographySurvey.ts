import type {
    CartographyCommand,
    CartographyFloor,
    CartographyRoom,
} from '@my-game-ratata/contracts'

import { emptyCartographyMap, type MapDocument } from './cartographyDocument'
import { requiredViews } from './cartographyPractice'
import { findCartographyItem } from './cartographySheets'
import {
    cartographyRoomAt,
    cartographyRoomViewpoint,
    type CartographySurveyPoint,
} from './cartographyWorld'
import type { GameCharacter } from './character'
import type { InventoryItemInstance } from './inventory'
import { distance } from './math'
import type { LocationState } from './worldLocationState'
import type { WorldMaps } from './worldMaps'
export type FieldAction = Extract<
    CartographyCommand,
    { action: 'survey' | 'sketch' }
>
export type LocationFor = (id: string) => LocationState
export type CartographyNotice = (
    actor: GameCharacter,
    ru: string,
    en: string
) => void
interface DrawingResult {
    recordId?: string
    discovery?: { kind: 'area' | 'room'; id: string }
}
export interface FinishedSheet extends DrawingResult {
    map: MapDocument
    item?: InventoryItemInstance
}
export class CartographySurvey {
    public constructor(
        private readonly maps: WorldMaps | undefined,
        private readonly location: LocationFor,
        private readonly notice: CartographyNotice
    ) {}

    private find(actor: GameCharacter, id: string) {
        return findCartographyItem(actor, id, this.maps?.epoch)
    }

    public prepare(
        actor: GameCharacter,
        message: FieldAction
    ): FinishedSheet | undefined {
        const maps = this.maps
        if (maps === undefined) {
            return
        }
        const location = this.location(actor.locationId)
        const dungeonId = location.description.dungeonId
        if ((message.action === 'sketch') !== (dungeonId !== undefined)) {
            return
        }
        const key = dungeonId ?? 'surface'
        const item =
            message.mapId === undefined
                ? undefined
                : this.find(actor, message.mapId)
        const existing = item?.mapDocument
        if (message.mapId !== undefined && existing?.key !== key) {
            this.notice(
                actor,
                'Для этой местности нужен другой лист.',
                'Choose a sheet for this location.'
            )
            return
        }
        const map = editSheet(existing, maps, location, actor.nickname)
        const drawing =
            message.action === 'survey'
                ? this.survey(actor, location, map, message.pointId)
                : this.sketch(actor, location, map, message.pointId)
        return finishDraft(map, item, drawing)
    }

    private viewpoints(actor: GameCharacter, location: LocationState) {
        return (
            this.maps?.cartographyViewpoints(
                location.description.id,
                actor,
                location.navigation
            ) ?? []
        )
    }

    private survey(
        actor: GameCharacter,
        location: LocationState,
        map: MapDocument,
        pointId: string
    ): DrawingResult | undefined {
        const { id, name, column, row } = location.description
        const surface = this.maps?.cartographySurface(id)
        const point = this.viewpoints(actor, location).find(
            (candidate) => candidate.id === pointId
        )
        if (
            surface === undefined ||
            point === undefined ||
            !pointInReach(actor, location, point, 2)
        ) {
            this.notice(
                actor,
                'Подойди ближе к видимому ориентиру.',
                'Approach a visible viewpoint.'
            )
            return
        }
        const { recordId } = point
        const points = map.surveys[id] ?? []
        if (
            points.includes(recordId) ||
            map.areas.some((area) => area.id === id)
        ) {
            this.notice(
                actor,
                'Этот обзор уже нанесён на лист.',
                'This viewpoint is already on the sheet.'
            )
            return
        }
        map.surveys[id] = [...points, recordId]
        if (points.length + 1 < requiredViews(actor)) {
            return { recordId }
        }
        map.areas.push({ id, name, column, row, drawing: surface.drawing })
        return { recordId, discovery: { kind: 'area', id } }
    }

    private sketch(
        actor: GameCharacter,
        location: LocationState,
        map: MapDocument,
        pointId: string
    ): DrawingResult | undefined {
        const room = cartographyRoomAt(location, actor.position)
        const point =
            room?.id === pointId
                ? cartographyRoomViewpoint(location, room)
                : undefined
        if (
            room === undefined ||
            point === undefined ||
            !pointInReach(actor, location, point, 2)
        ) {
            this.notice(
                actor,
                'Подойди ближе к точке обзора в комнате.',
                'Approach the viewpoint inside the room.'
            )
            return
        }
        const floor = map.floors.find(
            ({ id }) => id === location.description.id
        )
        if (floor?.rooms.some(({ id }) => id === room.id) === true) {
            this.notice(
                actor,
                'Эта комната уже нанесена на лист.',
                'This room is already on the sheet.'
            )
            return
        }
        if (floor === undefined) {
            map.floors.push(firstRoom(location, room))
        } else {
            floor.rooms.push(room)
            if (room.secret === true) {
                floor.roomCount += 1
            }
        }
        map.floors.sort((a, b) => a.floor - b.floor)
        return { discovery: { kind: 'room', id: room.id } }
    }

    public visiblePoints(
        actor: GameCharacter,
        location: LocationState
    ): CartographySurveyPoint[] {
        if (location.description.dungeonId !== undefined) {
            const room = cartographyRoomAt(location, actor.position)
            const point =
                room === undefined
                    ? undefined
                    : cartographyRoomViewpoint(location, room)
            return point !== undefined &&
                pointInReach(actor, location, point, 8)
                ? [point]
                : []
        }
        return this.viewpoints(actor, location).filter((point) =>
            pointInReach(actor, location, point, 8)
        )
    }
}

function editSheet(
    existing: MapDocument | undefined,
    maps: WorldMaps,
    location: LocationState,
    author: string
): MapDocument {
    const key = location.description.dungeonId
    const map =
        existing !== undefined
            ? editableCopy(existing)
            : emptyCartographyMap(
                  maps.epoch,
                  key ?? 'surface',
                  key === undefined ? 'surface' : 'dungeon',
                  key === undefined
                      ? maps.regionName
                      : (maps.dungeons.find(
                            ({ dungeonId }) => dungeonId === key
                        )?.name ?? maps.regionName),
                  author
              )
    map.revision += 1
    return map
}
function firstRoom(
    location: LocationState,
    room: CartographyRoom
): CartographyFloor {
    const { grid } = location.navigation
    const ordinary =
        location.cartographyRooms?.filter(({ secret }) => secret !== true)
            .length ?? 0
    return {
        id: location.description.id,
        floor: location.description.floor ?? 1,
        width: grid.width,
        height: grid.height,
        roomCount: ordinary + Number(room.secret === true),
        rooms: [room],
        corridors: [],
    }
}

function pointInReach(
    actor: GameCharacter,
    location: LocationState,
    point: CartographySurveyPoint,
    tiles: number
): boolean {
    const { navigation } = location
    return (
        distance(actor.position, point.position) <=
            tiles * navigation.grid.tileWidth &&
        navigation.hasLineOfSight(actor.position, point.position)
    )
}

export function editableCopy(map: MapDocument): MapDocument {
    return {
        ...map,
        surveys: { ...map.surveys },
        areas: [...map.areas],
        floors: map.floors.map((floor) => ({
            ...floor,
            rooms: [...floor.rooms],
        })),
        stairs: [...map.stairs],
    }
}

function finishDraft(
    map: MapDocument,
    item: InventoryItemInstance | undefined,
    drawing: DrawingResult | undefined
): FinishedSheet | undefined {
    if (drawing === undefined) {
        return
    }
    if (drawing.discovery !== undefined) {
        map.coverage += 1
    }
    return { map, ...(item === undefined ? {} : { item }), ...drawing }
}
