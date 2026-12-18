import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

import { COOKING_RECIPE_IDS } from '../contracts/src/cooking.ts'
import { WORLD_LOCATION_DEFINITIONS } from '../contracts/src/world.ts'

test('MCP exposes planting, clearing, seed purchases, and municipal supply as bounded intentions', () => {
    const [message] = messages([
        { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    ])
    const decisions = message.result.tools.find(
        (tool) => tool.name === 'ratata_act'
    ).inputSchema.properties.decision.oneOf
    const supply = decisions.find(
        (entry) => entry.properties.type.const === 'farm_supply'
    )
    assert.deepEqual(supply.required, ['type', 'npcId', 'plotId', 'requestId'])
    assert.equal(supply.additionalProperties, false)
    assert.equal(supply.properties.ownerId, undefined)
    const farming = decisions.find(
        (entry) => entry.properties.type.const === 'farm_action'
    )
    assert.deepEqual(farming.required, ['type', 'plotId', 'action'])
    assert.deepEqual(farming.properties.action.enum, [
        'sow',
        'harvest',
        'restore',
    ])
    assert.equal(farming.additionalProperties, false)
    const gathering = decisions.find(
        (entry) => entry.properties.type.const === 'gather'
    )
    assert.ok(gathering.properties.operation.enum.includes('pick_apples'))
    const trade = decisions.find(
        (entry) => entry.properties.type.const === 'market_trade'
    )
    assert.ok(trade.properties.itemId.enum.includes('wheat_seed'))
})

test('MCP distinguishes timed oven batches from instant crafting', () => {
    const [message] = messages([
        { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    ])
    const decisions = message.result.tools.find(
        (tool) => tool.name === 'ratata_act'
    ).inputSchema.properties.decision.oneOf
    const schema = (type) =>
        decisions.find((entry) => entry.properties.type.const === type)
    const start = schema('oven_start')
    const collect = schema('oven_collect')
    assert.deepEqual(start.required, [
        'type',
        'ovenId',
        'recipeId',
        'requestId',
    ])
    assert.deepEqual(start.properties.recipeId.enum, COOKING_RECIPE_IDS)
    assert.deepEqual(start.properties.quantity, {
        type: 'integer',
        minimum: 1,
        maximum: 3,
    })
    assert.deepEqual(collect.required, [
        'type',
        'ovenId',
        'batchId',
        'requestId',
    ])
    assert.equal(start.additionalProperties, false)
    assert.equal(collect.additionalProperties, false)
    assert.ok(!schema('craft').properties.recipeId.enum.includes('bake_bread'))
    assert.ok(
        COOKING_RECIPE_IDS.every(
            (recipe) =>
                !schema('craft').properties.recipeId.enum.includes(recipe)
        )
    )
})

function messages(input) {
    const result = spawnSync(process.execPath, ['scripts/agent-mcp.mjs'], {
        encoding: 'utf8',
        env: {
            ...process.env,
            GAME_AGENT_TOKEN: '',
            GAME_AGENT_URL: 'http://127.0.0.1:3000',
        },
        input:
            input.map((message) => JSON.stringify(message)).join('\n') + '\n',
        timeout: 5000,
    })
    assert.equal(result.status, 0, result.stderr)
    return result.stdout
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
}

test('MCP exposes bounded ordinary scenario commands and route appends', () => {
    const [message] = messages([
        { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    ])
    const act = message.result.tools.find((tool) => tool.name === 'ratata_act')
    const decisions = act.inputSchema.properties.decision.oneOf
    const save = decisions.find(
        (entry) => entry.properties.type.const === 'scenario_save'
    )
    assert.equal(save.additionalProperties, false)
    assert.equal(save.properties.scenario.properties.main.maxItems, 64)
    assert.equal(save.properties.scenario.additionalProperties, false)
    const start = decisions.find(
        (entry) => entry.properties.type.const === 'scenario_start'
    )
    assert.deepEqual(start.required, ['type', 'scenarioId'])
    assert.ok(start.properties.targetId)
    assert.equal(start.properties.ownerId, undefined)
    const move = decisions.find(
        (entry) => entry.properties.type.const === 'move_to'
    )
    assert.deepEqual(move.properties.append, { type: 'boolean' })
})

test('MCP qualifies explicit scenario targets by authored location while nearest selectors stay unpinned', () => {
    const [message] = messages([
        { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    ])
    const act = message.result.tools.find((tool) => tool.name === 'ratata_act')
    const save = act.inputSchema.properties.decision.oneOf.find(
        (entry) => entry.properties.type.const === 'scenario_save'
    )
    const choices = save.properties.scenario.properties.main.items.oneOf
    const go = choices.find((entry) => entry.properties.kind.const === 'go')
    const visible = go.properties.destination.oneOf.filter(
        (entry) => entry.properties.kind.const === 'visible'
    )
    const pinned = visible.find((entry) => entry.properties.locationId)
    assert.ok(pinned.required.includes('targetId'))
    assert.deepEqual(
        pinned.properties.locationId.enum,
        WORLD_LOCATION_DEFINITIONS.map((location) => location.id)
    )
    assert.ok(
        visible.some(
            (entry) =>
                !entry.properties.locationId && !entry.properties.targetId
        )
    )
    const deposit = choices.filter(
        (entry) => entry.properties.kind.const === 'deposit'
    )
    const explicitDeposit = deposit.find((entry) => entry.properties.locationId)
    assert.ok(explicitDeposit.required.includes('chestId'))
    assert.deepEqual(
        explicitDeposit.properties.locationId.enum,
        pinned.properties.locationId.enum
    )
    assert.ok(
        deposit.some(
            (entry) => !entry.properties.locationId && !entry.properties.chestId
        )
    )
    const carts = choices.filter(
        (entry) => entry.properties.kind.const === 'cart'
    )
    const attach = carts.find(
        (entry) => entry.properties.action.const === 'attach'
    )
    const detach = carts.find(
        (entry) => entry.properties.action.const === 'detach'
    )
    assert.deepEqual(attach.required, ['id', 'kind', 'action'])
    assert.ok(attach.properties.cartId)
    assert.equal(detach.properties.cartId, undefined)
    assert.ok(pinned.properties.target.enum.includes('cart'))
})

test('MCP negotiates, lists tools and ignores notifications without stdout noise', () => {
    const output = messages([
        {
            jsonrpc: '2.0',
            id: 1,
            method: 'initialize',
            params: {
                protocolVersion: '2025-06-18',
                capabilities: {},
                clientInfo: { name: 'test', version: '1' },
            },
        },
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        { jsonrpc: '2.0', id: 2, method: 'tools/list' },
        { jsonrpc: '2.0', id: 3, method: 'unknown' },
    ])
    assert.equal(output.length, 3)
    assert.equal(output[0].result.protocolVersion, '2025-06-18')
    assert.deepEqual(
        output[1].result.tools.map((tool) => tool.name),
        ['ratata_observe', 'ratata_act']
    )
    assert.equal(output[2].error.code, -32601)
})

test('MCP returns a tool error if the local bridge is not configured', () => {
    const [result] = messages([
        {
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name: 'ratata_observe', arguments: {} },
        },
    ])
    assert.equal(result.result.isError, true)
    assert.match(result.result.content[0].text, /GAME_AGENT_TOKEN/)
})

test('MCP exposes validated shared container commands and private actor results', () => {
    const [message] = messages([
        { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    ])
    const act = message.result.tools.find((tool) => tool.name === 'ratata_act')
    const decisions = act.inputSchema.properties.decision.oneOf
    for (const type of [
        'open_chest',
        'close_chest',
        'take_all_chest_items',
        'take_chest_gold',
        'take_chest_item',
        'put_chest_item',
    ]) {
        const schema = decisions.find(
            (entry) =>
                entry.properties.type.const === type ||
                entry.properties.type.enum?.includes(type)
        )
        assert.ok(schema, `Missing ${type}`)
        assert.ok(schema.required.includes('chestId'))
        assert.equal(schema.additionalProperties, false)
        if (type === 'take_chest_item' || type === 'put_chest_item')
            assert.ok(schema.required.includes('itemInstanceId'))
    }
    assert.match(act.description, /private shared container/)
    const gait = decisions.find(
        (entry) => entry.properties.type.const === 'movement_mode'
    )
    assert.deepEqual(gait.properties.mode.enum, ['walking', 'sneaking'])
    assert.doesNotMatch(act.description, /running/)
})

test('MCP exposes an optional exact ground-item pickup target', () => {
    const [message] = messages([
        { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    ])
    const act = message.result.tools.find((tool) => tool.name === 'ratata_act')
    const pickup = act.inputSchema.properties.decision.oneOf.find(
        (entry) => entry.properties.type.const === 'pickup_item'
    )
    assert.ok(pickup)
    assert.deepEqual(pickup.required, ['type'])
    assert.deepEqual(pickup.properties.worldItemId, {
        type: 'string',
        minLength: 1,
        maxLength: 100,
    })
    assert.equal(pickup.additionalProperties, false)
    assert.match(act.description, /explicit target never falls back/)
})

test('MCP exposes pinned abilities and cancelable ordinary character control', () => {
    const [message] = messages([
        { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    ])
    const act = message.result.tools.find((tool) => tool.name === 'ratata_act')
    const choices = act.inputSchema.properties.decision.oneOf
    const prayer = choices.find(
        (entry) => entry.properties.abilityId?.const === 'pray'
    )
    assert.ok(prayer.required.includes('intent'))
    assert.equal(prayer.additionalProperties, false)
    assert.ok(
        prayer.properties.intent.oneOf.some(
            (entry) => entry.properties.mode.const === 'harm'
        )
    )
    const control = choices.find((entry) =>
        entry.properties.type.enum?.includes('auto_attack')
    )
    assert.ok(control.required.includes('targetId'))
    assert.ok(
        control.properties.targetId.oneOf.some((entry) => entry.type === 'null')
    )
    assert.ok(
        choices.some(
            (entry) => entry.properties.type.const === 'cancel_control'
        )
    )
    const automatic = choices.find(
        (entry) => entry.properties.type.const === 'auto_action'
    )
    assert.deepEqual(automatic.required, ['type', 'action'])
    assert.equal(automatic.additionalProperties, false)
    const gathering = automatic.properties.action.oneOf.find(
        (entry) => entry.properties?.kind.const === 'gather'
    )
    assert.ok(gathering.properties.operation.enum.includes('pick_apples'))
    assert.ok(
        automatic.properties.action.oneOf.some((entry) => entry.type === 'null')
    )
    assert.ok(
        automatic.properties.action.oneOf.some(
            (entry) => entry.properties?.kind.const === 'prayer'
        )
    )
    const sniper = choices.find((entry) =>
        entry.properties.abilityId?.enum?.includes('sniper_shot')
    )
    assert.equal(sniper.properties.type.const, 'use_ability')
    assert.deepEqual(sniper.required, ['type', 'abilityId', 'targetId'])
    const automaticSniper = automatic.properties.action.oneOf.find((entry) =>
        entry.properties?.abilityId?.enum?.includes('sniper_shot')
    )
    assert.deepEqual(automaticSniper.required, [
        'kind',
        'abilityId',
        'targetId',
    ])
    assert.ok(
        prayer.properties.intent.oneOf.some(
            (entry) => entry.properties.mode.const === 'devotion'
        )
    )
    assert.match(act.description, /waves may harm allies/)
    assert.doesNotMatch(act.description, /Cannot[^.]*resurrect/)
})

test('MCP exposes typed grave attacks, purification and explicit channel cancellation', () => {
    const [message] = messages([
        { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    ])
    const act = message.result.tools.find((tool) => tool.name === 'ratata_act')
    const choices = act.inputSchema.properties.decision.oneOf
    const attack = choices.find(
        (entry) =>
            entry.properties.type.const === 'attack' && entry.properties.target
    )
    assert.deepEqual(attack.required, ['type', 'target'])
    assert.equal(attack.properties.target.properties.kind.const, 'grave')
    assert.equal(attack.properties.target.additionalProperties, false)
    const prayer = choices.find(
        (entry) => entry.properties.abilityId?.const === 'pray'
    )
    const purification = prayer.properties.intent.oneOf.find(
        (entry) => entry.properties.mode.const === 'purify_grave'
    )
    assert.deepEqual(purification.required, ['mode', 'target'])
    assert.equal(purification.additionalProperties, false)
    assert.equal(purification.properties.target.properties.kind.const, 'grave')
    assert.ok(
        choices.some((entry) => entry.properties.type.const === 'cancel_prayer')
    )
    const automatic = choices.find(
        (entry) => entry.properties.type.const === 'auto_action'
    )
    assert.ok(
        automatic.properties.action.oneOf.some(
            (entry) =>
                entry.properties?.kind.const === 'attack' &&
                entry.properties.target?.properties.kind.const === 'grave'
        )
    )
    assert.match(act.description, /three-second completed attempt costs 5 mana/)
    assert.match(act.description, /five successful contributions/)
    assert.match(act.description, /including refusal/)
})

test('MCP pins each learned prayer school in manual commands and repetition', () => {
    const [message] = messages([
        { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    ])
    const choices = message.result.tools.find(
        (tool) => tool.name === 'ratata_act'
    ).inputSchema.properties.decision.oneOf
    const automatic = choices.find(
        (entry) => entry.properties.type.const === 'auto_action'
    )
    for (const id of ['pray', 'pray_road', 'pray_lantern', 'pray_grave']) {
        const manual = choices.find(
            (entry) => entry.properties.abilityId?.const === id
        )
        assert.ok(manual.required.includes('intent'))
        const repeated = automatic.properties.action.oneOf.find(
            (entry) =>
                entry.properties?.kind.const === 'prayer' &&
                entry.properties.abilityId.const === id
        )
        assert.ok(repeated.required.includes('abilityId'))
        assert.deepEqual(repeated.properties.intent, manual.properties.intent)
        const modes = manual.properties.intent.oneOf.flatMap(
            (entry) =>
                entry.properties.mode.enum ?? [entry.properties.mode.const]
        )
        assert.equal(modes.includes('purify_grave'), id === 'pray')
        assert.equal(
            modes.includes('revive'),
            id === 'pray' || id === 'pray_grave'
        )
        assert.equal(modes.includes('harm'), id === 'pray')
    }
    const learning = choices.find(
        (entry) => entry.properties.type.const === 'learn_ability'
    )
    assert.ok(learning.properties.abilityId.enum.includes('pray_grave'))
})
