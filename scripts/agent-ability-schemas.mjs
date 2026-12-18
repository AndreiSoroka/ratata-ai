const targetId = { type: 'string', minLength: 1, maxLength: 100 }
const graveTarget = {
    type: 'object',
    required: ['kind', 'id'],
    additionalProperties: false,
    properties: { kind: { const: 'grave' }, id: targetId },
}
const graveAbilities = [
    'shot',
    'spark',
    'skeleton_strike',
    'fireball',
    'greater_fireball',
]
const prayerIntent = {
    oneOf: [
        {
            type: 'object',
            required: ['mode', 'target'],
            additionalProperties: false,
            properties: {
                mode: { const: 'purify_grave' },
                target: graveTarget,
            },
        },
        {
            type: 'object',
            required: ['mode'],
            additionalProperties: false,
            properties: { mode: { const: 'devotion' } },
        },
        {
            type: 'object',
            required: ['mode', 'targetId'],
            additionalProperties: false,
            properties: {
                mode: { enum: ['restore', 'revive'] },
                targetId,
            },
        },
        {
            type: 'object',
            required: ['mode'],
            additionalProperties: false,
            properties: { mode: { const: 'harm' }, targetId },
        },
    ],
}
const prayerAbilities = ['pray', 'pray_road', 'pray_lantern', 'pray_grave']
function intentForPrayer(abilityId) {
    if (abilityId === 'pray') return prayerIntent
    return {
        oneOf: prayerIntent.oneOf.flatMap((variant) => {
            const mode = variant.properties.mode
            if (mode.const === 'devotion') return [variant]
            if (!mode.enum) return []
            return [
                {
                    ...variant,
                    properties: {
                        ...variant.properties,
                        mode: {
                            enum:
                                abilityId === 'pray_grave'
                                    ? ['restore', 'revive']
                                    : ['restore'],
                        },
                    },
                },
            ]
        }),
    }
}
export const abilityDecisionSchemas = [
    {
        type: 'object',
        required: ['type', 'target'],
        additionalProperties: false,
        properties: { type: { const: 'attack' }, target: graveTarget },
    },
    {
        type: 'object',
        required: ['type'],
        additionalProperties: false,
        properties: { type: { const: 'cancel_prayer' } },
    },
    {
        type: 'object',
        required: ['type'],
        additionalProperties: false,
        properties: { type: { const: 'cancel_magic' } },
    },
    {
        type: 'object',
        required: ['type', 'endpointId'],
        additionalProperties: false,
        properties: { type: { const: 'use_portal' }, endpointId: targetId },
    },
    {
        type: 'object',
        required: ['type', 'abilityId', 'target'],
        additionalProperties: false,
        properties: {
            type: { const: 'use_ability' },
            abilityId: { enum: graveAbilities },
            target: graveTarget,
        },
    },
    {
        type: 'object',
        required: ['type', 'abilityId'],
        additionalProperties: false,
        properties: {
            type: { const: 'use_ability' },
            abilityId: { const: 'shot' },
            targetId,
        },
    },
    {
        type: 'object',
        required: ['type', 'abilityId', 'targetId'],
        additionalProperties: false,
        properties: {
            type: { const: 'use_ability' },
            abilityId: {
                enum: [
                    'spark',
                    'sniper_shot',
                    'skeleton_strike',
                    'fireball',
                    'greater_fireball',
                ],
            },
            targetId,
        },
    },
    {
        type: 'object',
        required: ['type', 'abilityId'],
        additionalProperties: false,
        properties: {
            type: { const: 'use_ability' },
            abilityId: {
                enum: [
                    'barrier',
                    'chains',
                    'blink',
                    'dispel_magic',
                    'city_portal',
                ],
            },
        },
    },
    {
        type: 'object',
        required: ['type', 'abilityId'],
        additionalProperties: false,
        properties: {
            type: { const: 'use_ability' },
            abilityId: { enum: ['fireball', 'greater_fireball'] },
        },
    },
    ...prayerAbilities.map((abilityId) => ({
        type: 'object',
        required: ['type', 'abilityId', 'intent'],
        additionalProperties: false,
        properties: {
            type: { const: 'use_ability' },
            abilityId: { const: abilityId },
            intent: intentForPrayer(abilityId),
        },
    })),
    {
        type: 'object',
        required: ['type', 'abilityId', 'targetId'],
        additionalProperties: false,
        properties: {
            type: { const: 'learn_ability' },
            abilityId: {
                enum: [...prayerAbilities, 'spark', 'barrier', 'shot'],
            },
            targetId,
        },
    },
    {
        type: 'object',
        required: ['type', 'targetId'],
        additionalProperties: false,
        properties: {
            type: { enum: ['follow', 'auto_attack'] },
            targetId: { oneOf: [targetId, { type: 'null' }] },
        },
    },
    {
        type: 'object',
        required: ['type'],
        additionalProperties: false,
        properties: { type: { const: 'cancel_control' } },
    },
    {
        type: 'object',
        required: ['type', 'action'],
        additionalProperties: false,
        properties: {
            type: { const: 'auto_action' },
            action: {
                oneOf: [
                    {
                        type: 'object',
                        required: ['kind', 'nodeId'],
                        additionalProperties: false,
                        properties: {
                            kind: { const: 'gather' },
                            nodeId: targetId,
                            operation: {
                                enum: [
                                    'harvest',
                                    'clear_stump',
                                    'cut_sapling',
                                    'pick_apples',
                                    'shake_apple_tree',
                                ],
                            },
                        },
                    },
                    {
                        type: 'object',
                        required: ['kind', 'position'],
                        additionalProperties: false,
                        properties: {
                            kind: { const: 'plant_tree' },
                            position: {
                                type: 'object',
                                required: ['x', 'y'],
                                additionalProperties: false,
                                properties: {
                                    x: { type: 'number' },
                                    y: { type: 'number' },
                                },
                            },
                        },
                    },
                    {
                        type: 'object',
                        required: ['kind', 'target'],
                        additionalProperties: false,
                        properties: {
                            kind: { const: 'attack' },
                            target: graveTarget,
                        },
                    },
                    {
                        type: 'object',
                        required: ['kind', 'abilityId', 'target'],
                        additionalProperties: false,
                        properties: {
                            kind: { const: 'ability' },
                            abilityId: { enum: graveAbilities },
                            target: graveTarget,
                        },
                    },
                    {
                        type: 'object',
                        required: ['kind', 'abilityId'],
                        additionalProperties: false,
                        properties: {
                            kind: { const: 'ability' },
                            abilityId: { const: 'shot' },
                            targetId,
                        },
                    },
                    { type: 'null' },
                    {
                        type: 'object',
                        required: ['kind', 'targetId'],
                        additionalProperties: false,
                        properties: { kind: { const: 'attack' }, targetId },
                    },
                    {
                        type: 'object',
                        required: ['kind', 'abilityId', 'targetId'],
                        additionalProperties: false,
                        properties: {
                            kind: { const: 'ability' },
                            abilityId: {
                                enum: [
                                    'spark',
                                    'sniper_shot',
                                    'skeleton_strike',
                                    'fireball',
                                    'greater_fireball',
                                ],
                            },
                            targetId,
                        },
                    },
                    {
                        type: 'object',
                        required: ['kind', 'abilityId'],
                        additionalProperties: false,
                        properties: {
                            kind: { const: 'ability' },
                            abilityId: { const: 'barrier' },
                        },
                    },
                    ...prayerAbilities.map((abilityId) => ({
                        type: 'object',
                        required: ['kind', 'abilityId', 'intent'],
                        additionalProperties: false,
                        properties: {
                            kind: { const: 'prayer' },
                            abilityId: { const: abilityId },
                            intent: intentForPrayer(abilityId),
                        },
                    })),
                ],
            },
        },
    },
]
