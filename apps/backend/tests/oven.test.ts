import {
    ARTISAN_STARS,
    BAKED_ITEM_DEFINITIONS,
    CENTER_LOCATION_ID,
    COOKING_BASE_DURATION_MS,
    COOKING_HOT_DURATION_MS,
    COOKING_RECIPE_IDS,
    COOKING_RECIPES,
    COOKING_STARS,
    type CookingRecipeId,
    HEALING_PAIR_STAR,
    HERBALIST_STAR,
    INVENTORY_CAPACITY,
    isConcreteItemId,
    OVEN_OWNER_RESERVATION_MS,
    type OvenClientMessage,
} from '@my-game-ratata/contracts'
import { describe, expect, it, vi } from 'vitest'

import { AdventureService } from '../src/game/adventure'
import { parseAgentDecision } from '../src/game/agentDecisions'
import { GameCharacter } from '../src/game/character'
import { retireCharacter } from '../src/game/characterLife'
import {
    cookingParameters,
    knowsCookingRecipe,
    recordCookSuccess,
} from '../src/game/cookingPractice'
import {
    addInventoryItems,
    countInventoryItem,
    createItemInstance,
} from '../src/game/inventory'
import { parseClientMessage } from '../src/game/messages'
import { NavigationService } from '../src/game/navigation'
import type { WorldObjectDefinition } from '../src/game/worldObjectData'
import { required } from './containerTestHelpers'

const firstOven: WorldObjectDefinition = {
    id: 'oven-one',
    kind: 'oven',
    name: 'Печь',
    text: '',
    locationId: CENTER_LOCATION_ID,
    bounds: { x: 104, y: 80, width: 32, height: 16 },
}
const secondOven: WorldObjectDefinition = {
    ...firstOven,
    id: 'oven-two',
    locationId: 'map-2-1',
}
const front = { x: 120, y: 112 }

describe('oven boundary', () => {
    it('parses commands with a recipe or a batch and discards untrusted authority', () => {
        const start = startCommand('start')
        expect(
            parse({
                ...start,
                actorId: 'forged-owner',
                successChance: 1,
                readyAt: 0,
            })
        ).toEqual(start)
        const collect = collectCommand('pick', 'batch')
        expect(parse({ ...collect, itemId: 'apple_pie' })).toEqual(collect)
        expect(parseAgentDecision(start)).toEqual(start)
        expect(parseAgentDecision(collect)).toEqual(collect)
        for (const invalid of [
            { ...start, recipeId: 'food' },
            { ...start, ovenId: ' ' },
            { ...start, requestId: '0'.repeat(101) },
            { ...collect, batchId: undefined },
            { ...collect, batchId: '' },
            { type: 'craft', recipeId: 'bread' },
            { type: 'craft', recipeId: 'bake_bread' },
        ]) {
            expect(parse(invalid)).toBeUndefined()
        }
    })

    it('requires the authored oven and visible reachable interior', () => {
        const f = fixture()
        f.supply(f.player)
        for (const [requestId, position, ovenId] of [
            ['outside', { x: 120, y: 58 }, firstOven.id],
            ['too-far', { x: 70, y: 110 }, firstOven.id],
            ['forged', front, 'no oven'],
            ['other-location', front, secondOven.id],
        ] as const) {
            f.player.position = { ...position }
            expect(
                f.send(f.player, startCommand(requestId, 'bread', ovenId))
            ).toMatchObject({
                accepted: false,
                errorMessage: { key: 'authored.oven.unavailable' },
            })
        }
        f.player.position = { ...front }
        f.player.connected = false
        expect(f.send(f.player, startCommand('disconnected')).accepted).toBe(
            false
        )
        expect(countInventoryItem(f.player.inventory, 'grain')).toBe(9)
        const agent = character('agent', 'scripted')
        f.supply(agent)
        expect(f.send(agent, startCommand('authorized-npc')).accepted).toBe(
            true
        )
        expect(f.snapshot(agent)).toMatchObject({ status: 'working' })
    })
})

describe('oven timers and success', () => {
    it.each([
        { learned: 0, chance: 0.5, duration: COOKING_BASE_DURATION_MS },
        { learned: 3, chance: 0.75, duration: COOKING_BASE_DURATION_MS },
        { learned: 12, chance: 0.9, duration: COOKING_HOT_DURATION_MS },
    ])(
        'resolves once at $duration ms and rolls the $chance boundary at completion',
        ({ learned, chance, duration }) => {
            const random = vi
                .fn<() => number>()
                .mockReturnValueOnce(chance)
                .mockReturnValueOnce(chance - 0.000001)
            const f = fixture(random)
            for (let count = 0; count < learned; count += 1) {
                recordCookSuccess(f.player)
            }
            f.supply(f.player)
            f.supply(f.other)
            const start = startCommand('first')
            expect(f.send(f.player, start).accepted).toBe(true)
            expect(f.send(f.player, start).accepted).toBe(true)
            expect(
                f.send(f.player, { ...start, recipeId: 'rusks' })
            ).toMatchObject({
                accepted: false,
                errorMessage: { key: 'authored.oven.requestUsed' },
            })
            expect(f.send(f.other, startCommand('too-soon')).accepted).toBe(
                false
            )
            expect(countInventoryItem(f.player.inventory, 'grain')).toBe(6)
            expect(countInventoryItem(f.other.inventory, 'grain')).toBe(9)
            expect(f.snapshot(f.player)).toMatchObject({
                status: 'working',
                readyAt: duration,
                recipeId: 'bread',
                cooking: { successChance: chance, durationMs: duration },
            })
            f.advance(duration - 1)
            expect(random).toHaveBeenCalledTimes(0)
            expect(f.snapshot(f.player).status).toBe('working')
            f.advance(1)
            const burnt = f.snapshot(f.player)
            expect(burnt.status).toBe('burnt')
            expect('batchId' in burnt && typeof burnt.batchId).toBe('string')
            expect(f.player.progression.cookPractice?.success ?? 0).toBe(
                learned
            )
            expect(f.send(f.player, startCommand('retry')).accepted).toBe(true)
            f.advance(duration)
            expect(random).toHaveBeenCalledTimes(2)
            expect(f.snapshot(f.player).status).toBe('idle')
            expect(countInventoryItem(f.player.inventory, 'bread')).toBe(1)
            expect(f.player.progression.cookPractice?.success).toBe(learned + 1)
            f.advance(duration)
            expect(random).toHaveBeenCalledTimes(2)
        }
    )
})

describe('oven output', () => {
    it('starts in a full bag, reserves the result, rejects stale batch IDs and collects once', () => {
        const f = fixture()
        f.supply(f.player)
        f.supply(f.other)
        fillBag(f.player)
        expect(f.send(f.player, startCommand('full')).accepted).toBe(true)
        f.advance(COOKING_BASE_DURATION_MS)
        const first = f.snapshot(f.player)
        if (first.status !== 'ready') {
            throw new Error('Expected reserved batch')
        }
        expect(first).toMatchObject({
            itemId: 'bread',
            canCollect: true,
            ownerOnlyUntil:
                COOKING_BASE_DURATION_MS + OVEN_OWNER_RESERVATION_MS,
        })
        f.player.position = { x: 120, y: 58 }
        expect(f.snapshot(f.player)).toMatchObject({ canCollect: false })
        expect(
            f.send(f.player, collectCommand('outside', first.batchId))
        ).toMatchObject({
            accepted: false,
            errorMessage: { key: 'authored.oven.unavailable' },
        })
        f.player.position = { ...front }
        expect(f.snapshot(f.player)).toMatchObject({ canCollect: true })
        expect(f.snapshot(f.other)).toMatchObject({ canCollect: false })
        expect(f.send(f.other, startCommand('busy'))).toMatchObject({
            accepted: false,
            errorMessage: { key: 'authored.oven.busy' },
        })
        expect(
            f.send(f.player, collectCommand('full-collect', first.batchId))
        ).toMatchObject({
            accepted: false,
            errorMessage: { key: 'authored.notice.noCraftingSpace' },
        })
        f.advance(OVEN_OWNER_RESERVATION_MS - 1)
        expect(
            f.send(f.other, collectCommand('reserved', first.batchId))
        ).toMatchObject({
            accepted: false,
            errorMessage: { key: 'authored.oven.reserved' },
        })
        f.advance(1)
        expect(f.snapshot(f.other)).toMatchObject({ canCollect: true })
        const collect = collectCommand('collect', first.batchId)
        expect(f.send(f.other, collect).accepted).toBe(true)
        expect(f.send(f.other, collect).accepted).toBe(true)
        expect(countInventoryItem(f.other.inventory, 'bread')).toBe(1)

        expect(f.send(f.player, startCommand('next')).accepted).toBe(true)
        f.advance(COOKING_BASE_DURATION_MS)
        expect(f.snapshot(f.player)).toMatchObject({ status: 'ready' })
        expect(
            f.send(f.player, collectCommand('stale', first.batchId))
        ).toMatchObject({
            accepted: false,
            errorMessage: { key: 'authored.oven.noBatch' },
        })
        expect(f.snapshot(f.player).status).toBe('ready')
        expect(f.player.progression.cookPractice?.success).toBe(2)
    })
})

describe('detached oven batches', () => {
    it('runs independently at two ovens and keeps a departed or retired cook’s result in the oven', () => {
        const f = fixture()
        const traveler = f.player
        const local = f.other
        f.supply(traveler)
        f.supply(local)
        local.locationId = secondOven.locationId
        expect(f.send(traveler, startCommand('first')).accepted).toBe(true)
        expect(
            f.send(local, startCommand('second', 'bread', secondOven.id))
                .accepted
        ).toBe(true)
        traveler.locationId = secondOven.locationId
        f.service.observe([retireCharacter(traveler)], () => traveler)
        f.advance(COOKING_BASE_DURATION_MS)
        expect(
            f.service.oven.snapshot(
                firstOven.id,
                undefined,
                COOKING_BASE_DURATION_MS
            )
        ).toMatchObject({
            status: 'ready',
            itemId: 'bread',
        })
        expect(f.snapshot(local, secondOven).status).toBe('idle')
        expect(countInventoryItem(local.inventory, 'bread')).toBe(1)
        expect(countInventoryItem(traveler.inventory, 'bread')).toBe(0)
        expect(traveler.progression.cookPractice).toBeUndefined()
    })

    it('uses the wall clock for shelf life and accepts a spoiled output under its original batch ID', () => {
        const f = fixture()
        f.supply(f.player)
        f.send(f.player, startCommand('spoil'))
        f.player.position = { x: 120, y: 240 }
        f.advance(COOKING_BASE_DURATION_MS)
        const ready = f.snapshot(f.player)
        if (ready.status !== 'ready') {
            throw new Error('Expected departed cook’s batch')
        }
        f.advanceWall(BAKED_ITEM_DEFINITIONS.bread.shelfLifeMs - 1)
        expect(f.snapshot(f.player)).toMatchObject({ itemId: 'bread' })
        f.advanceWall(1)
        expect(f.snapshot(f.player)).toMatchObject({
            itemId: 'spoiled_food',
            batchId: ready.batchId,
        })
        f.player.position = { ...front }
        expect(
            f.send(f.player, collectCommand('spoiled', ready.batchId)).accepted
        ).toBe(true)
        const spoiled = f.player.inventory.find(
            ({ itemId }) => itemId === 'spoiled_food'
        )
        expect(spoiled?.instanceId).toMatch(/^bread_/)
        expect(spoiled?.expiresAt).toBeUndefined()
    })
})

describe('oven recipes and cooking practice', () => {
    it('unlocks parallel recipes and checks both herb prerequisites independently', () => {
        const actor = character('cook')
        expect(cookingParameters(actor).successChance).toBe(0.5)
        for (let count = 0; count < 2; count += 1) {
            recordCookSuccess(actor)
        }
        expect(
            actor.progression.constellations.opened.has(ARTISAN_STARS.root)
        ).toBe(false)
        recordCookSuccess(actor)
        expect(
            actor.progression.constellations.opened.has(ARTISAN_STARS.root)
        ).toBe(true)
        expect(cookingParameters(actor).successChance).toBe(0.75)
        for (const id of ['rusks', 'apple_pie', 'road_flatbread'] as const) {
            expect(knowsCookingRecipe(actor, id)).toBe(false)
        }
        recordCookSuccess(actor)
        recordCookSuccess(actor)
        for (const id of ['rusks', 'apple_pie', 'road_flatbread'] as const) {
            expect(knowsCookingRecipe(actor, id)).toBe(true)
        }
        recordCookSuccess(actor)
        expect(
            actor.progression.constellations.opened.has(COOKING_STARS.bitterBun)
        ).toBe(true)
        expect(
            actor.progression.constellations.opened.has(COOKING_STARS.charmBun)
        ).toBe(true)
        expect(knowsCookingRecipe(actor, 'bitter_bun')).toBe(false)
        expect(knowsCookingRecipe(actor, 'charm_bun')).toBe(false)
        actor.progression.constellations.opened.add(HERBALIST_STAR)
        expect(knowsCookingRecipe(actor, 'charm_bun')).toBe(true)
        expect(knowsCookingRecipe(actor, 'bitter_bun')).toBe(false)
        actor.progression.constellations.opened.add(HEALING_PAIR_STAR)
        expect(knowsCookingRecipe(actor, 'bitter_bun')).toBe(true)
    })

    it.each(COOKING_RECIPE_IDS)(
        'consumes authored ingredients for %s and applies the dry storage multiplier',
        (recipeId) => {
            const f = fixture()
            for (let count = 0; count < 16; count += 1) {
                recordCookSuccess(f.player)
            }
            f.player.progression.constellations.opened.add(HERBALIST_STAR)
            f.player.progression.constellations.opened.add(HEALING_PAIR_STAR)
            const recipe = COOKING_RECIPES[recipeId]
            for (const [id, quantity] of Object.entries(recipe.ingredients)) {
                if (!isConcreteItemId(id)) {
                    throw new Error(`Invalid ingredient ${id}`)
                }
                expect(
                    addInventoryItems(f.player.inventory, [
                        createItemInstance(id, quantity),
                    ])
                ).toBe(true)
            }
            expect(
                f.send(f.player, startCommand(recipeId, recipeId)).accepted
            ).toBe(true)
            expect(f.player.inventory).toEqual([])
            f.advance(COOKING_HOT_DURATION_MS)
            expect(f.player.inventory).toEqual([
                expect.objectContaining({
                    itemId: recipeId,
                    expiresAt:
                        f.wallNow() +
                        BAKED_ITEM_DEFINITIONS[recipeId].shelfLifeMs * 2,
                }),
            ])
        }
    )

    it('rejects locked recipes and spoils expired bread before costing rusks', () => {
        const f = fixture()
        const bread = { ...createItemInstance('bread'), expiresAt: f.wallNow() }
        f.player.inventory.push(bread)
        expect(f.send(f.player, startCommand('locked', 'rusks'))).toMatchObject(
            {
                accepted: false,
                errorMessage: { key: 'authored.oven.recipeLocked' },
            }
        )
        for (let count = 0; count < 5; count += 1) {
            recordCookSuccess(f.player)
        }
        expect(
            f.send(f.player, startCommand('expired', 'rusks'))
        ).toMatchObject({
            accepted: false,
            errorMessage: { key: 'authored.oven.missingIngredients' },
        })
        expect(f.player.inventory).toEqual([
            { instanceId: bread.instanceId, itemId: 'spoiled_food' },
        ])
        expect(f.player.progression.cookPractice?.success).toBe(5)
        expect(f.snapshot(f.player).status).toBe('idle')
    })
})

function fixture(random = () => 0) {
    let now = 0
    let wall = 100_000
    const navigation = new NavigationService({
        id: CENTER_LOCATION_ID,
        tileWidth: 16,
        tileHeight: 16,
        width: 20,
        height: 20,
        solid: Array<boolean>(400).fill(false),
        solidLayerNames: [],
        buildings: [
            {
                id: 'bakery',
                kind: 'home',
                name: 'Пекарня',
                bounds: { x: 88, y: 64, width: 80, height: 80 },
                entry: { x: 128, y: 143 },
                interior: front,
            },
        ],
    })
    const service = new AdventureService({
        now: () => now,
        realNow: () => wall,
        ovenRandom: random,
        navigationForLocation: () => navigation,
        resourceNodes: [],
        worldObjects: [firstOven, secondOven],
    })
    const player = character('player')
    const other = character('other')
    const characters = [player, other]
    return {
        player,
        other,
        service,
        wallNow: () => wall,
        advanceWall: (delta: number) => {
            wall += delta
        },
        advance: (delta: number) => {
            now += delta
            wall += delta
            service.update(now, () => navigation, characters)
        },
        send: (actor: GameCharacter, message: OvenClientMessage) =>
            service.handleResult(actor, message, characters, navigation, now),
        supply: (actor: GameCharacter) => {
            expect(
                addInventoryItems(actor.inventory, [
                    createItemInstance('grain', 9),
                ])
            ).toBe(true)
        },
        snapshot: (actor: GameCharacter, oven = firstOven) =>
            required(
                service
                    .snapshot(actor.id, oven.locationId, actor, now)
                    .worldObjects?.find(({ id }) => id === oven.id)?.oven
            ),
    }
}

function character(
    id: string,
    controllerKind: 'network_player' | 'scripted' = 'network_player'
) {
    return new GameCharacter({
        id,
        nickname: id,
        archetype: 'human',
        locationId: CENTER_LOCATION_ID,
        spawnPosition: front,
        controllerKind,
        spawnedAt: 0,
    })
}

function fillBag(actor: GameCharacter) {
    expect(
        addInventoryItems(
            actor.inventory,
            Array.from(
                { length: INVENTORY_CAPACITY - actor.inventory.length },
                () => createItemInstance('food')
            )
        )
    ).toBe(true)
}

function startCommand(
    requestId: string,
    recipeId: CookingRecipeId = 'bread',
    ovenId = firstOven.id
) {
    return { type: 'oven_start', ovenId, recipeId, requestId } as const
}

function collectCommand(requestId: string, batchId: string) {
    return {
        type: 'oven_collect',
        ovenId: firstOven.id,
        batchId,
        requestId,
    } as const
}

function parse(message: unknown) {
    return parseClientMessage(JSON.stringify(message)).message
}
