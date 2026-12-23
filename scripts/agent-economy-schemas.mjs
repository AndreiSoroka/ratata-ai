import { arrowItemIds, extraGearIds } from '../contracts/src/armoryIds.ts'
import { COOKING_RECIPE_IDS } from '../contracts/src/cooking.ts'

const id = { type: 'string', minLength: 1, maxLength: 100 }
const items = [
    'wood',
    'brushwood',
    'stone',
    'herbs',
    'fiber',
    'scrap',
    'iron_ore',
    'grain',
    'wheat_seed',
    'food',
    'sapling',
    'simple_sword',
    'boots',
    'axe',
    'pickaxe',
    'stone_axe',
]
const marketBakedItems = ['bread', 'rusks', 'apple_pie']
function command(type, properties) {
    return {
        type: 'object',
        required: ['type', ...Object.keys(properties)],
        additionalProperties: false,
        properties: { type: { const: type }, ...properties },
    }
}
const interact = command('interact', { targetId: id })
interact.properties.service = { enum: ['shop', 'orders', 'repair'] }
const gather = command('gather', { nodeId: id })
const dialogueChoice = command('dialogue_choice', { choiceId: id })
dialogueChoice.properties.rewardMode = { enum: ['submitter', 'party_equal'] }
const ovenStart = command('oven_start', {
    ovenId: id,
    recipeId: { enum: COOKING_RECIPE_IDS },
    requestId: id,
})
ovenStart.properties.quantity = { type: 'integer', minimum: 1, maximum: 3 }
gather.properties.operation = {
    enum: [
        'harvest',
        'clear_stump',
        'cut_sapling',
        'pick_apples',
        'shake_apple_tree',
    ],
}
const inventoryAction = command('inventory_action', {
    action: {
        enum: ['equip', 'eat', 'drop', 'stash', 'discard', 'select_ammo'],
    },
    itemInstanceId: id,
})
inventoryAction.properties.slot = {
    enum: ['weapon', 'offhand', 'body', 'boots', 'light'],
}
export const economyDecisionSchemas = [
    gather,
    interact,
    dialogueChoice,
    command('craft', {
        recipeId: {
            enum: [
                'food',
                'simple_sword',
                'boots',
                'axe',
                'pickaxe',
                'stone_axe',
                'slingshot',
                ...arrowItemIds,
            ],
        },
    }),
    ovenStart,
    command('oven_collect', { ovenId: id, batchId: id, requestId: id }),
    command('farm_action', {
        plotId: id,
        action: { enum: ['sow', 'harvest', 'restore'] },
    }),
    command('farm_supply', { npcId: id, plotId: id, requestId: id }),
    command('plant_tree', {
        position: {
            type: 'object',
            required: ['x', 'y'],
            additionalProperties: false,
            properties: { x: { type: 'number' }, y: { type: 'number' } },
        },
    }),
    command('market_trade', {
        npcId: id,
        side: { enum: ['buy', 'sell'] },
        itemId: {
            enum: [
                ...items,
                ...marketBakedItems,
                'torch',
                'lantern',
                'old_sword',
                ...extraGearIds,
                ...arrowItemIds,
            ],
        },
        quantity: { type: 'integer', minimum: 1, maximum: 100 },
        expectedTotal: { type: 'integer', minimum: 0 },
        requestId: id,
    }),
    command('craft_order_place', {
        npcId: id,
        itemId: { enum: [...items, ...marketBakedItems] },
        expectedTotal: { type: 'integer', minimum: 0 },
        requestId: id,
    }),
    command('craft_order_claim', {
        npcId: id,
        orderId: id,
        expectedRemaining: { type: 'integer', minimum: 0 },
        requestId: id,
    }),
    command('craft_order_cancel', { npcId: id, orderId: id, requestId: id }),
    command('repair_items', {
        npcId: id,
        instanceIds: {
            type: 'array',
            items: id,
            minItems: 1,
            maxItems: 55,
            uniqueItems: true,
        },
        expectedTotal: { type: 'integer', minimum: 0 },
        requestId: id,
    }),
    inventoryAction,
    command('equipment_action', {
        action: { const: 'unequip' },
        slot: inventoryAction.properties.slot,
    }),
    command('cancel_equipment', {}),
]
