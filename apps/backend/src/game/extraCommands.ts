import {
    type AdventureClientMessage,
    type AdventureTradeItemId,
    type FurnaceInput,
    isCookingRecipeId,
    isOvenQuantity,
    isQuestRewardMode,
} from '@my-game-ratata/contracts'

import {
    parseCraftOrderCommand,
    parseNpcInteractionService,
} from './craftOrderCommands'
import { parseEconomyCommand } from './economyCommands'
import { isGatherOperation } from './forestCommands'
import type { ParseResult } from './messages'
import { parseMindCommand } from './mindCommands'

export function isAdventureCommand(message: {
    type: string
}): message is AdventureClientMessage {
    return [
        'world_interact',
        'interact',
        'dialogue_choice',
        'trade',
        'gather',
        'craft',
        'farm_action',
        'farm_supply',
        'market_trade',
        'repair_items',
        'plant_tree',
        'craft_order_place',
        'craft_order_claim',
        'craft_order_cancel',
        'furnace_start',
        'furnace_collect',
        'oven_start',
        'oven_collect',
    ].includes(message.type)
}

export function parseExtraCommand(
    record: Record<string, unknown>
): ParseResult {
    const type = record['type']
    const service =
        parseSlimeMealCommand(record) ?? parseAdventureServiceCommand(record)
    if (service !== undefined) {
        return service
    }
    if (type === 'dash') {
        return { message: { type } }
    }
    if (type === 'movement_mode') {
        return parseMovementMode(record)
    }
    if (type === 'world_interact') {
        return parseWorldInteraction(record['objectId'], record['doorAction'])
    }
    const targetId = record['targetId']
    const choiceId = record['choiceId']
    if (isTargetCommand(type) && validId(targetId)) {
        return { message: { type, targetId } }
    }
    if (type === 'dialogue_choice' && validId(choiceId)) {
        return parseDialogueChoice(choiceId, record['rewardMode'])
    }
    return parseResourceCommand(record)
}

function parseSlimeMealCommand(
    record: Record<string, unknown>
): ParseResult | undefined {
    const { type, targetId, targetKind } = record
    if (type !== 'slime_eat') {
        return undefined
    }
    return validId(targetId) &&
        (targetKind === 'herb' || targetKind === 'corpse') &&
        Object.keys(record).length === 3
        ? { message: { type, targetId, targetKind } }
        : { error: 'Invalid slime meal target.' }
}

function parseAdventureServiceCommand(record: Record<string, unknown>) {
    const type = record['type']
    if (type === 'furnace_start' || type === 'furnace_collect') {
        return parseFurnaceCommand(type, record)
    }
    if (type === 'oven_start' || type === 'oven_collect') {
        return parseOvenCommand(type, record)
    }
    return (
        parseNpcInteractionService(record) ??
        parseCraftOrderCommand(record) ??
        parseEconomyCommand(record)
    )
}

function parseOvenCommand(
    type: 'oven_start' | 'oven_collect',
    record: Record<string, unknown>
): ParseResult {
    const { ovenId, requestId, batchId, recipeId, quantity } = record
    const invalid = { error: 'Invalid oven command.' }
    if (!validId(ovenId) || !validId(requestId)) {
        return invalid
    }
    if (type === 'oven_start') {
        return isCookingRecipeId(recipeId) &&
            (quantity === undefined || isOvenQuantity(quantity))
            ? {
                  message: {
                      type,
                      ovenId,
                      requestId,
                      recipeId,
                      ...(quantity === undefined ? {} : { quantity }),
                  },
              }
            : invalid
    }
    return validId(batchId)
        ? { message: { type, ovenId, requestId, batchId } }
        : invalid
}

function parseFurnaceCommand(
    type: 'furnace_start' | 'furnace_collect',
    record: Record<string, unknown>
): ParseResult {
    const { furnaceId, requestId, fuel, input } = record
    const invalid = { error: 'Invalid furnace command.' }
    if (!validId(furnaceId) || !validId(requestId)) {
        return invalid
    }
    if (type === 'furnace_collect') {
        return { message: { type, furnaceId, requestId } }
    }
    if (fuel !== 'wood' && fuel !== 'brushwood') {
        return invalid
    }
    const parsed = parseFurnaceInput(input)
    return parsed === undefined
        ? invalid
        : { message: { type, furnaceId, requestId, fuel, input: parsed } }
}

function parseFurnaceInput(value: unknown): FurnaceInput | undefined {
    if (value === null || typeof value !== 'object' || !('kind' in value)) {
        return undefined
    }
    if (value.kind === 'ore') {
        return { kind: 'ore' }
    }
    return value.kind === 'item' &&
        'instanceId' in value &&
        validId(value.instanceId)
        ? { kind: 'item', instanceId: value.instanceId }
        : undefined
}

function parseWorldInteraction(
    objectId: unknown,
    doorAction: unknown
): ParseResult {
    if (!validId(objectId)) {
        return { error: 'Invalid world interaction target.' }
    }
    if (
        doorAction !== undefined &&
        doorAction !== 'open' &&
        doorAction !== 'close' &&
        doorAction !== 'knock'
    ) {
        return { error: 'Invalid door action.' }
    }
    return {
        message: {
            type: 'world_interact',
            objectId,
            ...(doorAction === undefined ? {} : { doorAction }),
        },
    }
}

function parseDialogueChoice(
    choiceId: string,
    rewardMode: unknown
): ParseResult {
    if (
        rewardMode !== undefined &&
        (choiceId !== 'accept_quest' || !isQuestRewardMode(rewardMode))
    ) {
        return { error: 'Invalid quest reward mode.' }
    }
    return {
        message: {
            type: 'dialogue_choice',
            choiceId,
            ...(rewardMode === undefined ? {} : { rewardMode }),
        },
    }
}

function parseResourceCommand(record: Record<string, unknown>): ParseResult {
    const type = record['type']
    const itemId = record['itemId']
    const nodeId = record['nodeId']
    const recipeId = record['recipeId']
    if (isFarmCommand(type)) {
        return parseFarmCommand(record)
    }
    if (type === 'gather' && validId(nodeId)) {
        const operation = record['operation']
        return operation === undefined || isGatherOperation(operation)
            ? {
                  message: {
                      type,
                      nodeId,
                      ...(operation === undefined ? {} : { operation }),
                  },
              }
            : { error: 'Invalid gather operation.' }
    }
    if (type === 'trade' && isTradeItem(itemId)) {
        return { message: { type, itemId } }
    }
    if (type === 'craft' && isCraftItem(recipeId)) {
        return { message: { type, recipeId } }
    }
    return parseMindCommand(record)
}

function parseFarmSupplyCommand(record: Record<string, unknown>): ParseResult {
    const { npcId, plotId, requestId } = record
    return validId(npcId) && validId(plotId) && validId(requestId)
        ? { message: { type: 'farm_supply', npcId, plotId, requestId } }
        : { error: 'Invalid farm supply command.' }
}

function validId(value: unknown): value is string {
    return (
        typeof value === 'string' &&
        value.trim().length > 0 &&
        value.length <= 100
    )
}

function isCraftItem(
    value: unknown
): value is
    'food' | 'simple_sword' | 'boots' | 'axe' | 'pickaxe' | 'stone_axe' {
    return (
        value === 'food' ||
        value === 'simple_sword' ||
        value === 'boots' ||
        value === 'axe' ||
        value === 'pickaxe' ||
        value === 'stone_axe'
    )
}

function isTradeItem(value: unknown): value is AdventureTradeItemId {
    return value === 'torch' || value === 'lantern' || isCraftItem(value)
}

function parseFarmCommand(record: Record<string, unknown>): ParseResult {
    if (record['type'] === 'farm_supply') {
        return parseFarmSupplyCommand(record)
    }
    const plotId = record['plotId']
    const action = record['action']
    if (
        !validId(plotId) ||
        plotId.trim().length === 0 ||
        (action !== 'sow' && action !== 'harvest')
    ) {
        return { error: 'Invalid farm action.' }
    }
    return { message: { type: 'farm_action', plotId, action } }
}

function isFarmCommand(type: unknown): boolean {
    return type === 'farm_action' || type === 'farm_supply'
}

function parseMovementMode(record: Record<string, unknown>): ParseResult {
    const mode = record['mode']
    if (mode !== 'walking' && mode !== 'sneaking') {
        return { error: 'Invalid movement mode.' }
    }
    return { message: { type: 'movement_mode', mode } }
}

function isTargetCommand(
    type: unknown
): type is
    | 'interact'
    | 'revive'
    | 'steal'
    | 'call_guards'
    | 'report_theft'
    | 'absolve' {
    return (
        type === 'interact' ||
        type === 'revive' ||
        type === 'steal' ||
        type === 'call_guards' ||
        type === 'report_theft' ||
        type === 'absolve'
    )
}
