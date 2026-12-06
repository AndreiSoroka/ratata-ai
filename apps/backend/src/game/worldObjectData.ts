import fs from 'node:fs'
import path from 'node:path'

import {
    type AuthoredContainerDefinition,
    type DoorState,
    isStorageKind,
    type LocalizedMessage,
    type WaterSource,
    worldLandmarkNameMessage,
    worldMapMessage,
    type WorldObjectBounds,
    type WorldObjectKind,
    type WorldObjectSnapshot,
    worldSignMessages,
    worldSignPresentation,
} from '@my-game-ratata/contracts'

import { constellationPaths } from './constellationCatalog'
import { readAuthoredContainer } from './containerData'
import { resolveMapRoot } from './mapFiles'
import { readInteractionAreas } from './worldObjectGeometry'

export interface WorldObjectDefinition {
    id: string
    kind: WorldObjectKind
    name: string
    nameMessage?: LocalizedMessage
    text: string
    textMessage?: LocalizedMessage
    locationId: string
    bounds: WorldObjectBounds
    interactionAreas?: WorldObjectBounds[]
    pondLife?: true
    waterSource?: WaterSource
    doorState?: DoorState
    masteryStone?: WorldObjectSnapshot['masteryStone']
}

export interface AuthoredDoor {
    id: string
    locationId: string
    bounds: WorldObjectBounds
    initialState: DoorState
}

interface MapObject extends WorldObjectBounds {
    name?: string
    type: string
    properties?: Array<{ name: string; value: unknown }>
}
interface ObjectMap {
    layers: Array<{ name: string; type?: string; objects?: MapObject[] }>
}

const cache = new Map<string, WorldObjectDefinition[]>()

/** Authored map metadata is loaded once; no atlas/GID rules in gameplay. */
export function loadWorldObjects(locationId: string): WorldObjectDefinition[] {
    const existing = cache.get(locationId)
    if (existing !== undefined) {
        return existing
    }
    const root = resolveMapRoot()
    const map = JSON.parse(
        fs.readFileSync(path.join(root, `${locationId}.json`), 'utf8')
    ) as ObjectMap
    const objects = readWorldObjects(map, locationId)
    cache.set(locationId, objects)
    return objects
}

export function readWorldObjects(
    map: ObjectMap,
    locationId: string
): WorldObjectDefinition[] {
    const layer = map.layers.find(
        (candidate) =>
            candidate.type === 'objectgroup' &&
            candidate.name === 'World interactions'
    )
    return (layer?.objects ?? []).flatMap((object) => {
        if (!isWorldObjectKind(object.type)) {
            return []
        }
        const id = propertyValue(object, 'interactionId')
        const doorState = readDoorState(object)
        if (typeof id !== 'string' || !validBounds(object)) {
            throw new Error(`Invalid world interaction in ${locationId}`)
        }
        const interactionAreas = readInteractionAreas(
            propertyValue(object, 'interactionAreas'),
            object,
            object.type
        )
        const pondLife = propertyValue(object, 'pondLife')
        const waterSource = readWaterSource(
            object,
            locationId,
            interactionAreas
        )
        if (
            pondLife !== undefined &&
            (pondLife !== true ||
                waterSource !== 'pond' ||
                interactionAreas === undefined)
        ) {
            throw new Error(`Invalid pond life metadata in ${locationId}`)
        }
        return [
            {
                id,
                locationId,
                kind: object.type,
                ...readWorldObjectText(object, locationId),
                ...(doorState === undefined ? {} : { doorState }),
                ...(interactionAreas === undefined ? {} : { interactionAreas }),
                ...(pondLife === true ? { pondLife: true as const } : {}),
                ...(waterSource === undefined ? {} : { waterSource }),
                bounds: {
                    x: object.x,
                    y: object.y,
                    width: object.width,
                    height: object.height,
                },
            },
        ]
    })
}

function readMasteryStone(object: MapObject, locationId: string) {
    const path = propertyValue(object, 'constellationId')
    const constellation = constellationPaths.find(({ id }) => id === path)
    if (constellation === undefined) {
        throw new Error(`Invalid mastery stone in ${locationId}`)
    }
    return {
        name: constellation.name,
        nameMessage: { key: `game.mastery.${constellation.id}` },
        text: '',
        masteryStone: {
            constellationId: constellation.id,
            color: constellation.color,
        },
    }
}

function readWaterSource(
    object: MapObject,
    locationId: string,
    interactionAreas: WorldObjectBounds[] | undefined
): WaterSource | undefined {
    const source = propertyValue(object, 'waterSource')
    if (source === undefined) {
        return object.type === 'water'
            ? interactionAreas === undefined
                ? 'clean'
                : 'pond'
            : undefined
    }
    if (
        object.type !== 'water' ||
        (source !== 'clean' && source !== 'pond' && source !== 'spring')
    ) {
        throw new Error(`Invalid water source in ${locationId}`)
    }
    return source
}

function readWorldObjectText(object: MapObject, locationId: string) {
    if (object.type === 'mastery_stone') {
        return readMasteryStone(object, locationId)
    }
    const name = object.name ?? ''
    const text =
        object.type === 'door' ||
        object.type === 'furnace' ||
        object.type === 'oven' ||
        object.type === 'wall_torch'
            ? ''
            : propertyValue(object, 'text')
    if (typeof text !== 'string') {
        throw new Error(`Invalid world interaction in ${locationId}`)
    }
    const presentation = worldObjectPresentation(object, locationId, name, text)
    return {
        name: catalogText(presentation?.nameMessage) ?? name,
        text: catalogText(presentation?.textMessage) ?? text,
        ...presentation,
    }
}

export function readWorldDoors(
    map: ObjectMap,
    locationId: string
): AuthoredDoor[] {
    return readWorldObjects(map, locationId).flatMap((object) =>
        object.doorState === undefined
            ? []
            : [
                  {
                      id: object.id,
                      locationId,
                      bounds: object.bounds,
                      initialState: object.doorState,
                  },
              ]
    )
}

function readDoorState(object: MapObject): DoorState | undefined {
    if (object.type !== 'door') {
        return undefined
    }
    const value = propertyValue(object, 'doorState')
    if (value !== 'open' && value !== 'closed' && value !== 'locked') {
        throw new Error('Invalid authored door state')
    }
    return value
}

function isWorldObjectKind(type: string): type is WorldObjectKind {
    return (
        type === 'sign' ||
        isStorageKind(type) ||
        type === 'water' ||
        type === 'wall_torch' ||
        type === 'bell' ||
        type === 'quest_board' ||
        type === 'door' ||
        type === 'furnace' ||
        type === 'oven' ||
        type === 'mastery_stone'
    )
}

function worldObjectPresentation(
    object: MapObject,
    locationId: string,
    name: string,
    text: string
) {
    const nameKey = propertyValue(object, 'nameMessageKey')
    const textKey = propertyValue(object, 'textMessageKey')
    if (nameKey !== undefined || textKey !== undefined) {
        const nameMessage = worldMapMessage(nameKey)
        const textMessage = worldMapMessage(textKey)
        if (
            nameMessage === undefined ||
            ((object.type === 'sign' || textKey !== undefined) &&
                textMessage === undefined)
        ) {
            throw new Error(`Invalid authored world text in ${locationId}`)
        }
        return {
            nameMessage,
            ...(textMessage === undefined ? {} : { textMessage }),
        }
    }
    if (object.type === 'sign') {
        return worldSignPresentation(locationId, name, text)
    }
    const nameMessage = worldLandmarkNameMessage(name)
    return nameMessage === undefined ? undefined : { nameMessage }
}

function catalogText(
    message: LocalizedMessage | undefined
): string | undefined {
    return message === undefined
        ? undefined
        : worldSignMessages[message.key]?.[0]
}

export function readWorldContainers(
    map: ObjectMap,
    locationId: string
): AuthoredContainerDefinition[] {
    return readWorldObjects(map, locationId).flatMap((object) => {
        if (!isStorageKind(object.kind)) {
            return []
        }
        const source = map.layers
            .find((layer) => layer.name === 'World interactions')
            ?.objects?.find(
                (entry) => propertyValue(entry, 'interactionId') === object.id
            )
        if (source === undefined) {
            throw new Error(`Missing container ${object.id}`)
        }
        return [
            readAuthoredContainer(
                source,
                { ...object, kind: object.kind },
                map
            ),
        ]
    })
}

function propertyValue(object: MapObject, name: string): unknown {
    return object.properties?.find((property) => property.name === name)?.value
}

function validBounds(bounds: WorldObjectBounds): boolean {
    return (
        [bounds.x, bounds.y, bounds.width, bounds.height].every(
            Number.isFinite
        ) &&
        bounds.width > 0 &&
        bounds.height > 0
    )
}
