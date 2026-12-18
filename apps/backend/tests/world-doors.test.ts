import {
    authoredMessages,
    CENTER_LOCATION_ID,
    type DoorAction,
    type GameEventPayload,
    type Vector2,
    WORLD_LOCATION_DEFINITIONS,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { AdventureService } from '../src/game/adventure'
import { parseAgentDecision } from '../src/game/agentDecisionParsing'
import { GameCharacter } from '../src/game/character'
import { Mob1Controller } from '../src/game/controllers'
import { findActorPath } from '../src/game/doorNavigation'
import { recordProjectileNoise } from '../src/game/hearing'
import { parseClientMessage } from '../src/game/messages'
import { advanceCharacter } from '../src/game/movement'
import { NavigationService } from '../src/game/navigation'
import { pursuits } from '../src/game/pursuitState'
import { findVisibleTarget } from '../src/game/queries'
import type { GameRoom } from '../src/game/room'
import {
    loadWorldObjects,
    readWorldObjects,
    type WorldObjectDefinition,
} from '../src/game/worldObjectData'

const doorway = { x: 48, y: 32, width: 16, height: 16 }
const locked = { ...doorway, x: 80 }
const outdoors = { x: 56, y: 56 }
const indoors = { x: 56, y: 24 }
const now = 10_000

it('projects names and readings by stable key when Tiled labels are stale', () => {
    const [sign] = readWorldObjects(
        {
            layers: [
                {
                    name: 'World interactions',
                    type: 'objectgroup',
                    objects: [
                        {
                            ...doorway,
                            name: 'Old Tiled title',
                            type: 'sign',
                            properties: [
                                { name: 'interactionId', value: 'chapel-sign' },
                                { name: 'text', value: 'Old Tiled text' },
                                {
                                    name: 'nameMessageKey',
                                    value: 'authored.sign.chapel.name',
                                },
                                {
                                    name: 'textMessageKey',
                                    value: 'authored.sign.chapel.text',
                                },
                            ],
                        },
                    ],
                },
            ],
        },
        CENTER_LOCATION_ID
    )
    expect(sign).toMatchObject({
        name: 'Часовня памяти',
        nameMessage: { key: 'authored.sign.chapel.name' },
        text: authoredMessages.ru['authored.sign.chapel.text'],
        textMessage: { key: 'authored.sign.chapel.text' },
    })
})

it('provides English names for the building entrances on authored maps', () => {
    const mapIds = [...WORLD_LOCATION_DEFINITIONS.map(({ id }) => id), 'map1']
    const names = mapIds
        .flatMap(loadWorldObjects)
        .filter(({ kind }) => kind === 'door')
        .map(({ name, nameMessage }) => ({
            name,
            english:
                nameMessage === undefined
                    ? undefined
                    : authoredMessages.en[nameMessage.key],
        }))
    expect(names).toContainEqual({
        name: 'Часовня памяти',
        english: 'Chapel of Memory',
    })
    expect(
        names.filter(
            ({ english }) =>
                english === undefined || /\p{Script=Cyrillic}/u.test(english)
        )
    ).toEqual([])
})

function actor(
    id: string,
    position: Vector2,
    controllerKind: GameCharacter['controllerKind'] = 'network_player'
) {
    return new GameCharacter({
        id,
        archetype: 'human',
        nickname: id,
        controllerKind,
        spawnPosition: position,
    })
}

function fixture(doorWidth = doorway.width) {
    const width = 7
    const height = 5
    const solid = Array<boolean>(width * height).fill(false)
    for (let x = 0; x < width; x++) {
        solid[2 * width + x] = x < 3 || x >= 3 + doorWidth / 16
    }
    const doors = [
        {
            id: 'door',
            initialState: 'closed',
            bounds: { ...doorway, width: doorWidth },
        },
        { id: 'locked', initialState: 'locked', bounds: locked },
    ] as const
    const objects: WorldObjectDefinition[] = doors.map(
        ({ id, initialState, bounds }) => ({
            id,
            kind: 'door',
            name: id,
            text: '',
            doorState: initialState,
            bounds,
            locationId: CENTER_LOCATION_ID,
        })
    )
    const navigation = new NavigationService({
        id: CENTER_LOCATION_ID,
        height,
        width,
        tileHeight: 16,
        tileWidth: 16,
        solid,
        solidLayerNames: [],
        doors: doors.map((door) => ({
            ...door,
            locationId: CENTER_LOCATION_ID,
        })),
    })
    const adventure = new AdventureService({
        worldObjects: objects,
        navigationForLocation: () => navigation,
    })
    const use = (
        actor: GameCharacter,
        doorAction: DoorAction,
        occupants: GameCharacter[] = [],
        objectId = 'door'
    ) =>
        adventure.handleResult(
            actor,
            { type: 'world_interact', objectId, doorAction },
            occupants,
            navigation,
            now
        )
    return { adventure, navigation, use }
}

it('shares the door state, rejects closing on a character and accepts explicit actions from both sides', () => {
    const { adventure, navigation, use } = fixture()
    const outside = actor('outside', outdoors)
    const inside = actor('inside', indoors)
    expect(navigation.findPathWorld(outdoors, indoors)).toEqual([])
    expect(navigation.hasLineOfSight(outdoors, indoors)).toBe(false)
    expect(
        navigation.moveWithCollision(outdoors, { x: 0, y: -32 }).y
    ).toBeGreaterThanOrEqual(48)

    expect(use(outside, 'open').events).toMatchObject([
        { kind: 'door_interact', objectId: 'door' },
    ])
    expect(use(outside, 'open')).toEqual({
        accepted: true,
        error: null,
        events: [],
    })
    expect(adventure.snapshot(inside.id).worldObjects?.[0]?.door).toEqual({
        state: 'open',
    })
    expect(navigation.hasLineOfSight(outdoors, indoors)).toBe(true)
    expect(navigation.findPathWorld(outdoors, indoors).at(-1)).toEqual(indoors)

    const occupant = actor('occupant', { x: 56, y: 40 })
    expect(use(inside, 'close', [outside, occupant]).accepted).toBe(false)
    expect(navigation.door('door')?.state).toBe('open')
    occupant.locationId = 'map-1-2'
    expect(use(inside, 'close', [outside, occupant]).events).toHaveLength(1)
    expect(adventure.snapshot(outside.id).worldObjects?.[0]?.door).toEqual({
        state: 'closed',
    })
    expect(use(occupant, 'open', [outside]).accepted).toBe(false)
})

it('keeps a locked facade solid, limits repeat knocks and parses the same explicit intent for players and agents', () => {
    const { navigation, use } = fixture()
    const outside = actor('knocker', { x: 88, y: 56 })
    const message = {
        type: 'world_interact',
        objectId: 'locked',
        doorAction: 'knock',
    }
    expect(parseClientMessage(JSON.stringify(message))).toEqual({ message })
    expect(parseAgentDecision(message)).toEqual(message)
    expect(
        parseClientMessage(JSON.stringify({ ...message, doorAction: 'toggle' }))
    ).toEqual({
        error: 'Invalid door action.',
    })
    outside.movement.mode = 'sneaking'
    expect(use(outside, 'open', [], 'locked').accepted).toBe(false)
    expect(outside.movement.mode).toBe('sneaking')
    expect(use(outside, 'knock', [], 'locked').events).toHaveLength(1)
    expect(outside.movement.mode).toBe('walking')
    outside.movement.mode = 'sneaking'
    expect(use(outside, 'knock', [], 'locked').events).toHaveLength(0)
    expect(outside.movement.mode).toBe('sneaking')
    expect(navigation.door('locked')?.state).toBe('locked')
    expect(
        navigation.findPathWorld(outside.position, { x: 88, y: 40 }, true)
    ).toEqual([])
})

it('lets a scripted pedestrian open a closed doorway on its planned route without clearing resource collision', () => {
    const { navigation } = fixture()
    const pedestrian = actor('pedestrian', outdoors, 'scripted')
    const player = actor('player', outdoors)
    const obstacle = { x: 0, y: 0, width: 16, height: 16 }
    navigation.setResourceObstacles([obstacle])
    expect(navigation.isSolidTile({ x: 3, y: 2 })).toBe(true)
    expect(findActorPath(navigation, player, indoors)).toEqual([])
    const path = findActorPath(navigation, pedestrian, indoors)
    expect(path).toEqual([{ x: 56, y: 40 }, indoors])
    pedestrian.setPath(path)
    const events: GameEventPayload[] = []
    for (let tick = 1; tick <= 20; tick++) {
        advanceCharacter({
            character: pedestrian,
            navigation,
            deltaMs: 50,
            now: now + tick * 50,
            onEvents: (step) => events.push(...step),
        })
    }
    expect(pedestrian.position).toEqual(indoors)
    expect(events.filter(({ kind }) => kind === 'door_interact')).toMatchObject(
        [{ actorId: pedestrian.id, objectId: 'door' }]
    )
    expect(navigation.isSolidTile({ x: 0, y: 0 })).toBe(true)
    expect(navigation.isSolidTile({ x: 3, y: 2 })).toBe(false)
})

it('opens and closes a double doorway as one object and checks occupancy on both tiles', () => {
    const { adventure, navigation, use } = fixture(32)
    const outside = actor('outside', outdoors)
    const inside = actor('inside', indoors)
    const threshold = [
        { x: 56, y: 40 },
        { x: 72, y: 40 },
    ]

    function expectDoorway(blocked: boolean) {
        for (const point of threshold) {
            const from = { x: point.x, y: outdoors.y }
            const to = { x: point.x, y: indoors.y }
            expect(navigation.doorAt(point)?.id).toBe('door')
            expect(navigation.isSolidTile(navigation.worldToTile(point))).toBe(
                blocked
            )
            expect(navigation.hasLineOfSight(from, to)).toBe(!blocked)
            expect(navigation.findPathWorld(from, to).at(-1)).toEqual(
                blocked ? undefined : to
            )
        }
    }

    expectDoorway(true)
    expect(use(outside, 'open').events).toMatchObject([
        { kind: 'door_interact', objectId: 'door' },
    ])
    expect(adventure.snapshot(inside.id).worldObjects?.[0]?.door?.state).toBe(
        'open'
    )
    expectDoorway(false)
    for (const point of threshold) {
        const occupant = actor('occupant', point)
        expect(use(inside, 'close', [occupant]).accepted).toBe(false)
        expectDoorway(false)
    }
    expect(use(inside, 'close').events).toHaveLength(1)
    expectDoorway(true)
})

it.each(['last seen', 'heard'])(
    'lets a skeleton open both tiles while investigating a %s position',
    (knowledge) => {
        const { navigation, use } = fixture(32)
        const skeleton = new GameCharacter({
            id: 'skeleton',
            archetype: 'skeleton',
            nickname: 'Skeleton',
            controllerKind: 'mob1',
            spawnPosition: { x: 72, y: outdoors.y },
        })
        const target = actor('target', { x: 72, y: indoors.y })
        const slime = new GameCharacter({
            id: 'slime',
            archetype: 'slime',
            nickname: 'Slime',
            controllerKind: 'mob1',
            spawnPosition: skeleton.position,
        })
        const characters = [skeleton, target]
        const room = {
            charactersFor: () => characters,
            getCharacter: (id: string) =>
                characters.find((character) => character.id === id),
            navigationFor: () => navigation,
            findVisibleTarget: (observer: GameCharacter, radius: number) =>
                findVisibleTarget(
                    characters,
                    navigation,
                    observer,
                    radius,
                    now
                ),
            requestScavenge: () => false,
        } as unknown as GameRoom
        const controller = new Mob1Controller(1, { fleeWhenThreatened: false })

        if (knowledge === 'last seen') {
            expect(use(target, 'open').accepted).toBe(true)
            controller.update(skeleton, room, now)
            expect(pursuits.get(skeleton)?.lastKnown).toEqual(target.position)
            expect(use(target, 'close', [skeleton]).accepted).toBe(true)
        } else {
            recordProjectileNoise(room, target, target.position, now)
        }

        expect(
            navigation.hasLineOfSight(skeleton.position, target.position)
        ).toBe(false)
        expect(findActorPath(navigation, slime, target.position)).toEqual([])
        expect(findActorPath(navigation, skeleton, { x: 88, y: 40 })).toEqual(
            []
        )
        controller.update(skeleton, room, now + 50)
        expect(skeleton.remainingPath()).toEqual([
            { x: 72, y: 40 },
            target.position,
        ])
        if (knowledge === 'heard') {
            expect(pursuits.has(skeleton)).toBe(false)
        }

        const events: GameEventPayload[] = []
        for (let tick = 1; tick <= 20; tick++) {
            advanceCharacter({
                character: skeleton,
                navigation,
                deltaMs: 50,
                now: now + tick * 50,
                onEvents: (step) => events.push(...step),
            })
        }
        expect(
            events.filter(({ kind }) => kind === 'door_interact')
        ).toMatchObject([{ actorId: skeleton.id, objectId: 'door' }])
        expect(navigation.door('door')?.state).toBe('open')
        expect(navigation.door('locked')?.state).toBe('locked')
        expect(skeleton.position).toEqual(target.position)
    }
)
