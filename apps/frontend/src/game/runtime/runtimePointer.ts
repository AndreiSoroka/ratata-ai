import {
    type AdventureResourceNode,
    type ClientMessage,
    SLIME_FEEDING_RANGE,
    type Vector2,
    type WorldObjectBounds,
    type WorldObjectSnapshot,
    type WorldSnapshot,
} from '@my-game-ratata/contracts'
import {
    type Engine,
    GlobalCoordinates,
    PointerButton,
    type PointerEvent,
    PointerType,
} from 'excalibur'

import { availableCartographySurveys, cartographyFlagBounds } from '../ui/cartographyActions'
import { focusWorldInput, worldPointerBlocked } from '../ui/keyboardOwnership'
import { pickApplesCommand, slimeEatHerbCommand } from '../ui/nearbyMaterialActions'
import { characterAt } from './runtimeCharacterTargets'
import type { RuntimeChatInput } from './runtimeChatInput'
import type { RatataGameOptions } from './runtimeOptions'
interface PointerContext {
    snapshot: WorldSnapshot | undefined
    playerId: string | undefined
    visible: (id: string) => boolean
    characterPosition?: (id: string) => Vector2 | undefined
    masteryStoneReachable?: (object: WorldObjectSnapshot) => boolean
    resourceVisible?: (node: AdventureResourceNode) => boolean
    selectCartographyPoint?: (key: string) => boolean
    plant: (point: Vector2) => boolean
    select: (id: string) => void
    send: (command: ClientMessage) => void
}

interface RuntimePointerSource extends Pick<
    PointerContext,
    'snapshot' | 'playerId' | 'characterPosition' | 'masteryStoneReachable'
> {
    engine: Engine | undefined
    mapReady: boolean
    canSelect: (key: string) => boolean
    chat: RuntimeChatInput
    plant: PointerContext['plant']
    resourceVisible: (node: AdventureResourceNode) => boolean
    options: Pick<
        RatataGameOptions,
        'onCharacterClick' | 'onCharacterDoubleClick' | 'onCartographyPointClick'
    >
    send: PointerContext['send']
}

export function createRuntimePointerHandlers(read: () => RuntimePointerSource) {
    let lastClickedCharacter: string | undefined
    return {
        pointer(event: PointerEvent): void {
            const source = read()
            if (!source.mapReady || consumeRuntimePointerFocus(event, source.chat)) return
            handleRuntimePointer(event, {
                snapshot: source.snapshot,
                playerId: source.playerId,
                visible: (id) => source.canSelect(`character:${id}`),
                characterPosition: source.characterPosition,
                masteryStoneReachable: source.masteryStoneReachable,
                resourceVisible: (node) =>
                    source.canSelect(`resource:${node.id}`) && source.resourceVisible(node),
                plant: source.plant,
                select: (id) => source.options.onCharacterClick?.(id),
                selectCartographyPoint: (key) => {
                    if (!source.options.onCartographyPointClick || !source.canSelect(key))
                        return false
                    source.options.onCartographyPointClick(key)
                    return true
                },
                send: source.send,
            })
        },
        click(event: MouseEvent): void {
            const previous = lastClickedCharacter
            lastClickedCharacter = undefined
            const source = read()
            const { engine, mapReady, chat, options } = source
            if (!engine || !mapReady || chat.isActive || worldPointerBlocked()) return
            if (!isUnmodifiedPrimaryClick(event)) return
            const point = GlobalCoordinates.fromPagePosition(
                event.pageX,
                event.pageY,
                engine
            ).worldPos
            const id = nativeCharacterAt(source, point)
            if (event.detail === 1) lastClickedCharacter = id
            if (event.detail === 2 && id && id === previous) options.onCharacterDoubleClick?.(id)
        },
    }
}

function nativeCharacterAt(source: RuntimePointerSource, point: Vector2) {
    const { snapshot, playerId, options, canSelect, characterPosition } = source
    const flag = cartographyPointAt(snapshot, playerId, point)
    if (flag && options.onCartographyPointClick && canSelect(flag)) return
    return characterAt(
        snapshot,
        playerId,
        point,
        (id) => canSelect(`character:${id}`),
        characterPosition
    )
}

function isUnmodifiedPrimaryClick(event: MouseEvent): boolean {
    return (
        event.button === 0 && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey
    )
}

/** The first world click leaves typing without also selecting or acting in the world. */
export function consumeRuntimePointerFocus(event: PointerEvent, chat: RuntimeChatInput): boolean {
    if (worldPointerBlocked(chat.isActive)) return true
    if (event.button !== PointerButton.Left && event.pointerType !== PointerType.Touch)
        return chat.isActive
    if (chat.isActive) {
        chat.suspend()
        return true
    }
    focusWorldInput()
    return false
}

export function handleRuntimePointer(event: PointerEvent, context: PointerContext): void {
    if (event.button === PointerButton.Right || worldPointerBlocked()) return
    const target = { x: event.worldPos.x, y: event.worldPos.y }
    if (context.plant(target)) return
    if (clickCartographyPoint(event, target, context)) return
    const id = characterAt(
        context.snapshot,
        context.playerId,
        target,
        context.visible,
        context.characterPosition
    )
    if (id) {
        context.select(id)
        return
    }
    const stone = clickedMasteryStone(event, target, context)
    if (stone) {
        context.send({ type: 'world_interact', objectId: stone.id })
        return
    }
    const resource = clickedResourceCommand(event, target, context)
    if (resource) {
        context.send(resource)
        return
    }
    const append = event.nativeEvent instanceof MouseEvent && event.nativeEvent.shiftKey
    context.send({ type: 'move_to', target, ...(append ? { append: true } : {}) })
}

function clickCartographyPoint(event: PointerEvent, target: Vector2, context: PointerContext) {
    if (event.button !== PointerButton.Left && event.pointerType !== PointerType.Touch) return false
    if (event.nativeEvent instanceof MouseEvent && !isUnmodifiedPrimaryClick(event.nativeEvent))
        return false
    const key = cartographyPointAt(context.snapshot, context.playerId, target)
    return key !== undefined && context.selectCartographyPoint?.(key) === true
}

function cartographyPointAt(
    snapshot: WorldSnapshot | undefined,
    playerId: string | undefined,
    point: Vector2
) {
    const player = snapshot?.characters.find(({ id }) => id === playerId)
    if (!snapshot || !player) return
    const flag = availableCartographySurveys(snapshot, player).find(({ position }) =>
        containsPosition(cartographyFlagBounds(position), point)
    )
    return flag && `survey:${flag.id}`
}

function clickedResourceCommand(
    event: PointerEvent,
    target: Vector2,
    context: PointerContext
): ClientMessage | undefined {
    const resource = clickedResource(target, context)
    if (!resource) return undefined
    // A repeat tap after picking must never turn into a chopping order.
    if (resource.appleHarvest) return pickApplesCommand(resource.id)
    const player = context.snapshot?.characters.find(({ id }) => id === context.playerId)
    if (resource.kind === 'herbs' && player?.canStartSlimeMeal) {
        const distance = Math.hypot(
            player.position.x - resource.position.x,
            player.position.y - resource.position.y
        )
        if (
            distance <= SLIME_FEEDING_RANGE &&
            (!(event.nativeEvent instanceof MouseEvent) ||
                isUnmodifiedPrimaryClick(event.nativeEvent))
        ) {
            return slimeEatHerbCommand(resource.id)
        }
        return undefined
    }
    return {
        type: 'auto_action',
        action: {
            kind: 'gather',
            nodeId: resource.id,
            operation: resource.phase === 'stump' ? 'clear_stump' : 'harvest',
        },
    }
}

function clickedResource(target: Vector2, context: PointerContext) {
    return context.snapshot?.adventure?.resourceNodes.find((node) => {
        if (!harvestable(node)) return false
        if (!(context.resourceVisible?.(node) ?? false)) return false
        const bounds = node.bounds ?? {
            x: node.position.x - 8,
            y: node.position.y - 8,
            width: 16,
            height: 16,
        }
        return containsPosition(bounds, target)
    })
}

function clickedMasteryStone(event: PointerEvent, target: Vector2, context: PointerContext) {
    if (event.button !== PointerButton.Left && event.pointerType !== PointerType.Touch) return
    if (event.nativeEvent instanceof MouseEvent && !isUnmodifiedPrimaryClick(event.nativeEvent))
        return
    return context.snapshot?.adventure?.worldObjects?.find(
        (object) =>
            object.kind === 'mastery_stone' &&
            !object.depleted &&
            containsPosition(object.bounds, target) &&
            context.masteryStoneReachable?.(object)
    )
}

function containsPosition(bounds: WorldObjectBounds, { x, y }: Vector2): boolean {
    return (
        x >= bounds.x &&
        x <= bounds.x + bounds.width &&
        y >= bounds.y &&
        y <= bounds.y + bounds.height
    )
}

function harvestable(node: AdventureResourceNode): boolean {
    return (
        !['growing', 'removed', 'depleted'].includes(node.phase ?? 'ready') &&
        (node.remaining > 0 || node.phase === 'stump')
    )
}
