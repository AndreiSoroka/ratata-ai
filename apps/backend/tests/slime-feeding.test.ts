import assert from 'node:assert/strict'

import {
    type AdventureResourceNode,
    CENTER_LOCATION_ID,
    type CharacterArchetype,
    type ClientMessage,
    SATIETY_DURATION_MS,
    type ServerMessage,
    type Vector2,
} from '@my-game-ratata/contracts'
import { describe, expect, it, vi } from 'vitest'

import { AdventureResources } from '../src/game/adventureResources'
import { createAdventureState } from '../src/game/adventureState'
import { GameCharacter } from '../src/game/character'
import { applyCharacterDamage } from '../src/game/characterDamage'
import { satietyPoints } from '../src/game/characterHunger'
import { createItemInstance } from '../src/game/inventory'
import { parseClientMessage } from '../src/game/messages'
import { NavigationService } from '../src/game/navigation'
import { GameRoom } from '../src/game/room'
import type { RoomSocket } from '../src/game/roomMessaging'
import { slimeFeedingFor } from '../src/game/roomSlimeFeeding'
import { SlimeFeeding, snapshotSlimeFeeding } from '../src/game/slimeFeeding'
import {
    eatenSlimeAllies,
    rememberSlimeAllyMeal,
} from '../src/game/slimeMealMemory'
import { WorldMaps } from '../src/game/worldMaps'

const origin = { x: 40, y: 40 }
const plant: AdventureResourceNode = {
    id: 'healing-plant',
    kind: 'herbs',
    herbKind: 'healing',
    locationId: CENTER_LOCATION_ID,
    position: { x: 56, y: 40 },
    remaining: 1,
}

function actor(id: string, archetype: 'slime' | 'human' = 'slime') {
    return new GameCharacter({
        archetype,
        id,
        nickname: id,
        controllerKind: 'scripted',
        locationId: CENTER_LOCATION_ID,
        spawnPosition: origin,
    })
}

function fixture(
    herbRegrowMs?: number,
    nodes: AdventureResourceNode[] = [plant]
) {
    const navigation = new NavigationService({
        id: CENTER_LOCATION_ID,
        width: 10,
        height: 10,
        tileWidth: 16,
        tileHeight: 16,
        solid: new Array<boolean>(100).fill(false),
        solidLayerNames: [],
    })
    const resources = new AdventureResources(
        nodes,
        undefined,
        { random: () => 0, drop: (_, item) => 'drop-' + item.instanceId },
        undefined,
        herbRegrowMs
    )
    const corpses = new Map<string, { id: string; position: Vector2 }>()
    const eatCorpse = vi.fn(() => [])
    const threatened = vi.fn(() => false)
    const hasErrand = vi.fn(() => false)
    const feeding = new SlimeFeeding(
        () => resources.slimeForage,
        {
            slimeCorpses: () => [...corpses.values()],
            slimeCorpse: (_actor, id) => corpses.get(id),
            eatSlimeCorpse: eatCorpse,
        },
        () => navigation,
        threatened,
        hasErrand
    )
    return {
        navigation,
        resources,
        corpses,
        eatCorpse,
        threatened,
        feeding,
        hasErrand,
    }
}

describe('shared slime feeding', () => {
    it('uses the same configurable regrowth for a slime meal', () => {
        const { feeding, resources, navigation } = fixture(10_000)
        const slime = actor('slime')
        expect(feeding.seek(slime, 1_000)).toBe(true)
        feeding.advance(slime, 6_000)
        expect(
            resources.snapshot(CENTER_LOCATION_ID, plant.id)[0]?.readyAt
        ).toBe(16_000)
        resources.update(16_000, () => navigation, [])
        expect(
            resources.snapshot(CENTER_LOCATION_ID, plant.id)[0]?.remaining
        ).toBe(1)
    })

    it('shows a five second meal and consumes a contested herb only once', () => {
        const { feeding, resources, navigation } = fixture()
        const first = actor('first')
        const second = actor('second')
        first.satietyReserveMs = SATIETY_DURATION_MS / 2
        second.satietyReserveMs = SATIETY_DURATION_MS / 2
        expect(feeding.seek(first, 1_000)).toBe(true)
        expect(feeding.seek(second, 1_000)).toBe(true)
        expect(snapshotSlimeFeeding(first, 1_000)).toEqual({
            kind: 'herb',
            msLeft: 5_000,
        })
        feeding.advance(first, 5_999)
        expect(first.maxHp).toBe(50)
        expect(satietyPoints(first)).toBe(50)
        feeding.advance(first, 6_000)
        feeding.advance(second, 6_000)
        expect(first.maxHp).toBe(55)
        expect(second.maxHp).toBe(50)
        expect(satietyPoints(first)).toBe(65)
        expect(satietyPoints(second)).toBe(50)
        expect(snapshotSlimeFeeding(first, 6_000)).toBeUndefined()
        const readyAt = 6_000 + 20 * 60_000
        expect(
            resources.snapshot(CENTER_LOCATION_ID, plant.id)[0]
        ).toMatchObject({
            remaining: 0,
            readyAt,
        })
        resources.update(readyAt, () => navigation, [])
        expect(
            resources.snapshot(CENTER_LOCATION_ID, plant.id)[0]?.remaining
        ).toBe(1)
    })

    it('lets ordinary gathering take a plant before a slime finishes eating', () => {
        const { feeding, resources, navigation } = fixture()
        const slime = actor('slime')
        const human = actor('forager', 'human')
        expect(feeding.seek(slime, 1_000)).toBe(true)
        resources.gather(
            human,
            createAdventureState(),
            plant.id,
            5_999,
            navigation
        )
        expect(feeding.advance(slime, 6_000)).toEqual([])
        expect(human.inventory).toHaveLength(1)
        expect(slime.maxHp).toBe(50)
        expect(slime.actionLockUntil).toBe(0)
    })

    it('cancels on damage even when the lost HP was immediately restored', () => {
        const { feeding, resources } = fixture()
        const slime = actor('slime')
        expect(feeding.seek(slime, 1_000)).toBe(true)
        applyCharacterDamage(slime, 1, 5_999, 'periodic')
        slime.hp += 1
        expect(feeding.advance(slime, 6_000)).toEqual([])
        expect(
            resources.snapshot(CENTER_LOCATION_ID, plant.id)[0]?.remaining
        ).toBe(1)
        expect(slime.actionLockUntil).toBe(0)
    })

    it('prioritizes a body and cancels the fixed target when it is revived', () => {
        const { feeding, corpses, eatCorpse } = fixture()
        const slime = actor('slime')
        corpses.set('body', { id: 'body', position: { x: 72, y: 40 } })
        expect(feeding.seek(slime, 1_000)).toBe(true)
        expect(snapshotSlimeFeeding(slime, 1_000)?.kind).toBe('corpse')
        corpses.delete('body')
        expect(feeding.advance(slime, 6_000)).toEqual([])
        expect(eatCorpse).not.toHaveBeenCalled()
        expect(slime.actionLockUntil).toBe(0)
    })

    it('gives priority to a visible threat without spending the plant', () => {
        const { feeding, threatened, resources } = fixture()
        const slime = actor('slime')
        expect(feeding.seek(slime, 1_000)).toBe(true)
        threatened.mockReturnValue(true)
        expect(feeding.advance(slime, 2_000)).toEqual([])
        expect(snapshotSlimeFeeding(slime, 2_000)).toBeUndefined()
        expect(
            resources.snapshot(CENTER_LOCATION_ID, plant.id)[0]?.remaining
        ).toBe(1)
    })

    it.each(['movement', 'stun'] as const)(
        'interrupts a meal on %s',
        (cause) => {
            const { feeding, resources } = fixture()
            const slime = actor('slime')
            expect(feeding.seek(slime, 1_000)).toBe(true)
            if (cause === 'movement') {
                slime.position.x += 1
            } else {
                slime.stunUntil = 6_001
            }
            expect(feeding.advance(slime, 6_000)).toEqual([])
            expect(
                resources.snapshot(CENTER_LOCATION_ID, plant.id)[0]?.remaining
            ).toBe(1)
            expect(slime.actionLockUntil).toBe(0)
        }
    )
})

it('supplies Kaplya with actual allied meals, without feeding her dialogue text or hidden IDs', () => {
    const kaplya = actor('npc_magic_slime_1')
    const ally = actor('Друг', 'human')
    expect(eatenSlimeAllies(kaplya)).toEqual([])
    rememberSlimeAllyMeal(kaplya, ally, 6_000)
    expect(eatenSlimeAllies(kaplya)).toEqual([
        { victimName: ally.nickname, eatenAt: 6_000 },
    ])
    expect(eatenSlimeAllies(ally)).toEqual([])
})

it('parses explicit herb, corpse and apple targets as slime meals', () => {
    const message = {
        type: 'slime_eat',
        targetKind: 'corpse',
        targetId: 'corpse:player_1:1',
    } as const
    for (const [targetKind, targetId] of [
        ['corpse', message.targetId],
        ['herb', 'wild-herb'],
        ['apple', 'orchard'],
    ] as const) {
        const request = { ...message, targetKind, targetId }
        expect(parseClientMessage(JSON.stringify(request))).toEqual({
            message: request,
        })
    }
    for (const invalid of [
        { targetKind: 'character' },
        { targetId: '' },
        { targetId: 'x'.repeat(101) },
        { ownerId: 'player_1' },
    ]) {
        expect(
            parseClientMessage(JSON.stringify({ ...message, ...invalid }))
        ).toEqual({
            error: 'Invalid slime meal target.',
        })
    }
})

it('projects a revivable human body only to the debug slime, then consumes it once', () => {
    vi.stubGlobal('Bun', { env: {} })
    const worldMaps = new WorldMaps({ profile: 'debug', seed: 'slime-meals' })
    const now = 10_000
    const room = new GameRoom(worldMaps.navigation(CENTER_LOCATION_ID), {
        worldMaps,
        worldClock: () => now,
    })
    try {
        const slime = joinMealRoom(room, 'first-slime', 'slime')
        const other = joinMealRoom(room, 'second-slime', 'slime')
        const victim = joinMealRoom(room, 'fallen-hero', 'human')
        const witness = joinMealRoom(room, 'witness', 'human')
        for (const { actor } of [other, victim, witness]) {
            actor.position = { ...slime.actor.position }
        }
        const boots = createItemInstance('boots')
        victim.actor.inventory.push(boots)
        victim.actor.applyDamage(victim.actor.hp, now)
        room.publishEvents([{ kind: 'death', targetId: victim.actor.id }])
        const targetId = `corpse:${victim.actor.id}:1`
        const snapshotFor = (actor: GameCharacter) =>
            room.snapshot(now, actor.locationId, actor.id)
        const privateView = snapshotFor(slime.actor)
        expect(
            privateView.characters.find(({ id }) => id === slime.actor.id)
                ?.canStartSlimeMeal
        ).toBe(true)
        expect(privateView.chests).toContainEqual(
            expect.objectContaining({
                id: targetId,
                edible: true,
                mealOnly: true,
            })
        )
        expect(
            snapshotFor(witness.actor).chests.some(({ id }) => id === targetId)
        ).toBe(false)

        const command = {
            type: 'slime_eat',
            targetKind: 'corpse',
            targetId,
        } as const
        witness.send(command)
        expect(snapshotSlimeFeeding(witness.actor, now)).toBeUndefined()
        slime.send(command)
        other.send(command)
        expect(snapshotSlimeFeeding(slime.actor, now)).toEqual({
            kind: 'corpse',
            msLeft: 5_000,
        })
        expect(snapshotSlimeFeeding(other.actor, now)?.kind).toBe('corpse')
        const feeding = slimeFeedingFor(room)
        assert(feeding !== undefined)
        room.publishEvents(feeding.advance(slime.actor, now + 5_000))
        room.publishEvents(feeding.advance(other.actor, now + 5_000))
        expect(room.getCharacter(victim.actor.id)).toBeUndefined()
        expect(slime.actor.inventory).toContain(boots)
        expect(other.actor.inventory).toHaveLength(0)
        expect(
            snapshotFor(slime.actor).chests.some(({ id }) => id === targetId)
        ).toBe(false)
        expect(slime.actor.progression.masteries.slime.level).toBeGreaterThan(0)
        expect(other.actor.progression.masteries.slime.level).toBe(0)
    } finally {
        room.stop()
        vi.unstubAllGlobals()
    }
})

function joinMealRoom(
    room: GameRoom,
    nickname: string,
    archetype: CharacterArchetype
) {
    const messages: ServerMessage[] = []
    const socket = {
        send: (raw: string) => messages.push(JSON.parse(raw) as ServerMessage),
    } as unknown as RoomSocket
    room.handleOpen(socket)
    const send = (message: ClientMessage) =>
        room.handleMessage(socket, JSON.stringify(message))
    send({ type: 'join', nickname, archetype })
    const initial = messages.find((message) => message.type === 'world_init')
    assert(initial?.type === 'world_init')
    const actor = room.getCharacter(initial.playerId)
    assert(actor !== undefined)
    return { actor, send }
}

describe('slimes eating apples on the tree', () => {
    const tree: AdventureResourceNode = {
        id: 'orchard',
        kind: 'wood',
        source: 'tree',
        treeProfile: 'apple',
        phase: 'ready',
        remaining: 8,
        appleHarvest: { quantity: 1, readyAt: 0 },
        locationId: CENTER_LOCATION_ID,
        position: { x: 80, y: 40 },
        bounds: { x: 64, y: 32, width: 32, height: 16 },
    }
    function orchard() {
        const f = fixture(undefined, [tree])
        const slime = actor('slime')
        slime.satietyReserveMs = SATIETY_DURATION_MS / 5
        slime.hp -= 15
        return { ...f, slime }
    }
    it('lets just one hungry slime consume the last apple and recover normal HP and satiety', () => {
        const f = orchard()
        const second = actor('another')
        second.satietyReserveMs = SATIETY_DURATION_MS / 5
        expect(f.feeding.seek(f.slime, 1000)).toBe(true)
        expect(f.feeding.seek(second, 1000)).toBe(true)
        expect(snapshotSlimeFeeding(f.slime, 1000)?.kind).toBe('apple')
        expect(f.feeding.advance(f.slime, 5999)).toEqual([])
        expect(f.feeding.advance(f.slime, 6000)).toContainEqual(
            expect.objectContaining({
                kind: 'item_eat',
                amount: 10,
                itemId: 'food',
            })
        )
        expect(f.feeding.advance(second, 6000)).toEqual([])
        expect(satietyPoints(f.slime)).toBe(35)
        expect(f.slime.hp).toBe(f.slime.maxHp - 5)
        expect(f.slime.progression.slime?.herbMeals ?? {}).toEqual({})
        expect(f.resources.snapshot()[0]?.appleHarvest?.quantity).toBe(0)
    })
    it('yields to an accepted errand both at the tree and during a meal', () => {
        const f = orchard()
        f.hasErrand.mockReturnValue(true)
        expect(f.feeding.seek(f.slime, 1000)).toBe(false)
        f.hasErrand.mockReturnValue(false)
        expect(f.feeding.seek(f.slime, 2000)).toBe(true)
        f.hasErrand.mockReturnValue(true)
        expect(f.feeding.advance(f.slime, 7000)).toEqual([])
        expect(f.resources.snapshot()[0]?.appleHarvest?.quantity).toBe(1)
    })
    it.each(['threat', 'damage', 'los', 'new owner', 'shake'] as const)(
        'leaves the fruit unconsumed on %s',
        (cause) => {
            const f = orchard()
            const meal = f.feeding
            expect(meal.seek(f.slime, 1000)).toBe(true)
            if (cause === 'threat') {
                f.threatened.mockReturnValue(true)
            }
            if (cause === 'damage') {
                applyCharacterDamage(f.slime, 1, 5999, 'periodic')
            }
            if (cause === 'los') {
                vi.spyOn(f.navigation, 'hasLineOfSight').mockReturnValue(false)
            }
            if (cause === 'new owner') {
                f.slime.soul.companion = {
                    leaderId: 'player',
                    order: 'follow',
                    lastReply: null,
                    canFight: false,
                }
            }
            if (cause === 'shake') {
                expect(
                    f.resources.gather(
                        actor('person', 'human'),
                        createAdventureState(),
                        tree.id,
                        5999,
                        f.navigation,
                        'shake_apple_tree'
                    )[0]?.kind
                ).toBe('apple_shake')
            }
            expect(meal.advance(f.slime, 6000)).toEqual([])
            expect(f.resources.snapshot()[0]?.appleHarvest?.quantity).toBe(
                cause === 'shake' ? 0 : 1
            )
            expect(satietyPoints(f.slime)).toBe(20)
        }
    )
})
