import type {
    AdventureResourceNode,
    ClientMessage,
    WorldObjectSnapshot,
    WorldSnapshot,
} from '@my-game-ratata/contracts'
import {
    type Engine,
    GlobalCoordinates,
    PointerButton,
    type PointerEvent,
    PointerType,
    vec,
} from 'excalibur'
import { describe, expect, it, vi } from 'vitest'

import { atlasFixture } from '../testing/cartographyFixtures'
import { adventureFixture, characterFixture, worldFixture } from '../testing/characterFixture'
import { RuntimeChatInput } from './runtimeChatInput'
import { createRuntimePointerHandlers, handleRuntimePointer } from './runtimePointer'

function pointer(shiftKey = false, button = PointerButton.Left): PointerEvent {
    return {
        button,
        worldPos: { x: 100, y: 150 },
        nativeEvent: new MouseEvent('pointerdown', { shiftKey }),
    } as unknown as PointerEvent
}

function setup() {
    const send = vi.fn<(command: ClientMessage) => void>()
    return {
        snapshot: undefined,
        playerId: 'hero',
        visible: () => true,
        plant: vi.fn<() => boolean>(() => false),
        select: vi.fn<(id: string) => void>(),
        send,
    }
}

describe('click route modifiers', () => {
    it.each([PointerType.Mouse, PointerType.Touch])(
        'selects the outer edge of the fallen sprite via %s without moving',
        (pointerType) => {
            const target = characterFixture('bran', {
                alive: false,
                position: { x: 87, y: 144 },
                life: { retired: false, reviveMsLeft: 52_000, reviveUntil: 152_000 },
            })
            const context = { ...setup(), snapshot: worldFixture([target]) }
            const event = { ...pointer(), pointerType } as PointerEvent
            handleRuntimePointer(event, context)
            expect(context.select).toHaveBeenCalledWith(target.id)
            expect(context.send).not.toHaveBeenCalled()
        }
    )
    it('appends Shift clicks without cancelling the active route', () => {
        const context = setup()
        handleRuntimePointer(pointer(true), context)
        expect(context.send.mock.calls).toEqual([
            [{ type: 'move_to', target: { x: 100, y: 150 }, append: true }],
        ])
    })
    it('requests replacement atomically on an ordinary click and ignores right clicks', () => {
        const context = setup()
        handleRuntimePointer(pointer(), context)
        expect(context.send.mock.calls).toEqual([[{ type: 'move_to', target: { x: 100, y: 150 } }]])
        handleRuntimePointer(pointer(true, PointerButton.Right), context)
        expect(context.send).toHaveBeenCalledTimes(1)
    })
    it('retains planting ownership even while Shift is held', () => {
        const context = setup()
        context.plant.mockReturnValue(true)
        handleRuntimePointer(pointer(true), context)
        expect(context.plant).toHaveBeenCalledWith({ x: 100, y: 150 })
        expect(context.send).not.toHaveBeenCalled()
    })
    it('does not move or select through an open editor, while a placement tool owns map clicks', () => {
        const context = setup()
        const dialog = document.createElement('section')
        dialog.setAttribute('role', 'dialog')
        document.body.append(dialog)
        try {
            handleRuntimePointer(pointer(), context)
            expect(context.send).not.toHaveBeenCalled()
            expect(context.plant).not.toHaveBeenCalled()
            dialog.setAttribute('data-world-pointer-owner', '')
            context.plant.mockReturnValue(true)
            handleRuntimePointer(pointer(), context)
            expect(context.plant).toHaveBeenCalledExactlyOnceWith({ x: 100, y: 150 })
            expect(context.send).not.toHaveBeenCalled()
        } finally {
            dialog.remove()
        }
    })
})

it('targets the visible flag above its feet and keeps modified clicks as movement', () => {
    const { player, snapshot } = atlasFixture()
    snapshot.cartography!.surveys = [{ id: 'flag', position: { x: 100, y: 170 } }]
    const context = {
        ...setup(),
        snapshot,
        playerId: player.id,
        selectCartographyPoint: vi.fn<(key: string) => boolean>(() => true),
    }
    handleRuntimePointer(pointer(), context)
    expect(context.selectCartographyPoint).toHaveBeenCalledExactlyOnceWith('survey:flag')
    expect(context.send).not.toHaveBeenCalled()
    handleRuntimePointer(pointer(true), context)
    expect(context.send).toHaveBeenCalledExactlyOnceWith({
        type: 'move_to',
        target: { x: 100, y: 150 },
        append: true,
    })
})

it('does not open a character under the flag on the native double-click', () => {
    const { player, snapshot } = atlasFixture()
    snapshot.cartography!.surveys = [{ id: 'flag', position: { x: 100, y: 170 } }]
    snapshot.characters.push(characterFixture('resident', { position: { x: 100, y: 155 } }))
    const point = vec(100, 150)
    const coordinates = vi
        .spyOn(GlobalCoordinates, 'fromPagePosition')
        .mockReturnValue(new GlobalCoordinates(point, point, point))
    const onCharacterDoubleClick = vi.fn<(id: string) => void>()
    const handlers = createRuntimePointerHandlers(() => ({
        snapshot,
        playerId: player.id,
        engine: {} as Engine,
        mapReady: true,
        canSelect: () => true,
        chat: new RuntimeChatInput(() => undefined),
        plant: () => false,
        resourceVisible: () => true,
        send: vi.fn<(command: ClientMessage) => void>(),
        options: {
            onCartographyPointClick: vi.fn<(key: string) => void>(),
            onCharacterDoubleClick,
        },
    }))
    try {
        handlers.click(new MouseEvent('click', { detail: 1 }))
        handlers.click(new MouseEvent('click', { detail: 2 }))
        expect(onCharacterDoubleClick).not.toHaveBeenCalled()
        snapshot.cartography!.surveys = []
        handlers.click(new MouseEvent('click', { detail: 1 }))
        handlers.click(new MouseEvent('click', { detail: 2 }))
        expect(onCharacterDoubleClick).toHaveBeenCalledExactlyOnceWith('resident')
    } finally {
        coordinates.mockRestore()
    }
})

it('lets a debug slime eat a visible unidentified herb within reach', () => {
    const herb: AdventureResourceNode = {
        id: 'herb',
        kind: 'herbs',
        locationId: 'map-2-2',
        position: { x: 100, y: 150 },
        remaining: 1,
    }
    const player = characterFixture('hero', {
        archetype: 'slime',
        canStartSlimeMeal: true,
        position: { x: 100, y: 160 },
    })
    const context = {
        ...setup(),
        resourceVisible: () => true,
        snapshot: {
            ...worldFixture([player]),
            adventure: { ...adventureFixture(), resourceNodes: [herb] },
        },
    }
    handleRuntimePointer(pointer(), context)
    expect(context.send).toHaveBeenCalledExactlyOnceWith({
        type: 'slime_eat',
        targetKind: 'herb',
        targetId: herb.id,
    })
    player.position.y += 48
    handleRuntimePointer(pointer(), context)
    expect(context.send).toHaveBeenLastCalledWith({
        type: 'move_to',
        target: herb.position,
    })
})

it('uses the clicked mastery stone only when within reach and preserves modified movement', () => {
    const stone: WorldObjectSnapshot = {
        id: 'debug:mastery:blade',
        kind: 'mastery_stone',
        masteryStone: { constellationId: 'blade', color: '#edaa78' },
        position: { x: 100, y: 150 },
        bounds: { x: 92, y: 142, width: 16, height: 16 },
        depleted: false,
    }
    const context = {
        ...setup(),
        snapshot: {
            ...worldFixture([characterFixture('hero')]),
            adventure: {
                ...adventureFixture(),
                worldObjects: [
                    {
                        ...stone,
                        id: 'debug:mastery:magic',
                        position: { x: 132, y: 150 },
                        bounds: { x: 124, y: 142, width: 16, height: 16 },
                    },
                    stone,
                ],
            },
        },
        masteryStoneReachable: vi.fn<(object: WorldObjectSnapshot) => boolean>(() => true),
    }
    handleRuntimePointer(pointer(), context)
    expect(context.send).toHaveBeenCalledExactlyOnceWith({
        type: 'world_interact',
        objectId: stone.id,
    })

    handleRuntimePointer(pointer(true), context)
    expect(context.send).toHaveBeenLastCalledWith({
        type: 'move_to',
        target: stone.position,
        append: true,
    })

    context.masteryStoneReachable.mockReturnValue(false)
    handleRuntimePointer(pointer(), context)
    expect(context.send).toHaveBeenLastCalledWith({ type: 'move_to', target: stone.position })
})

it.each([PointerType.Mouse, PointerType.Touch])(
    'picks fruit by %s and never chops on a repeat',
    (pointerType) => {
        const node: AdventureResourceNode = {
            id: 'orchard',
            kind: 'wood',
            source: 'tree',
            treeProfile: 'apple',
            phase: 'ready',
            remaining: 8,
            locationId: 'map-2-2',
            position: { x: 100, y: 150 },
            appleHarvest: { quantity: 2, readyAt: 0 },
        }
        const context = {
            ...setup(),
            resourceVisible: () => true,
            snapshot: {
                ...worldFixture([characterFixture('hero')]),
                adventure: { ...adventureFixture(), resourceNodes: [node] },
            },
        }
        const event = Object.assign(pointer(), { pointerType })
        handleRuntimePointer(event, context)
        node.appleHarvest = { quantity: 0, readyAt: 600_000 }
        handleRuntimePointer(event, context)
        const command = {
            type: 'auto_action',
            action: { kind: 'gather', nodeId: 'orchard', operation: 'pick_apples' },
        }
        expect(context.send.mock.calls).toEqual([[command], [command]])
    }
)

it('starts only the clicked visible source, clears stumps separately, and leaves saplings for their menu', () => {
    const node: AdventureResourceNode = {
        id: 'chosen',
        source: 'tree',
        kind: 'wood',
        locationId: 'map-2-2',
        position: { x: 100, y: 150 },
        bounds: { x: 84, y: 134, width: 32, height: 32 },
        remaining: 8,
        phase: 'ready',
    }
    const context = {
        ...setup(),
        snapshot: {
            ...worldFixture([characterFixture('hero')]),
            adventure: {
                ...adventureFixture(),
                resourceNodes: [
                    node,
                    {
                        ...node,
                        id: 'neighbor',
                        position: { x: 140, y: 150 },
                        bounds: { x: 124, y: 134, width: 32, height: 32 },
                    },
                ],
            },
        } as WorldSnapshot,
        resourceVisible: () => true,
    }
    handleRuntimePointer(pointer(), context)
    expect(context.send).toHaveBeenLastCalledWith({
        type: 'auto_action',
        action: { kind: 'gather', nodeId: 'chosen', operation: 'harvest' },
    })
    node.phase = 'stump'
    node.remaining = 0
    handleRuntimePointer(pointer(), context)
    expect(context.send).toHaveBeenLastCalledWith({
        type: 'auto_action',
        action: { kind: 'gather', nodeId: 'chosen', operation: 'clear_stump' },
    })
    for (const phase of ['removed', 'growing'] as const) {
        context.send.mockClear()
        node.phase = phase
        handleRuntimePointer(pointer(), context)
        expect(
            context.send.mock.calls.flat().some((command) => command.type === 'auto_action')
        ).toBe(false)
    }
    node.phase = 'ready'
    node.remaining = 8
    context.resourceVisible = () => false
    context.send.mockClear()
    handleRuntimePointer(pointer(), context)
    expect(context.send.mock.calls.flat().some((command) => command.type === 'auto_action')).toBe(
        false
    )
})
