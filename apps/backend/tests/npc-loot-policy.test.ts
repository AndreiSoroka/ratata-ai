import assert from 'node:assert/strict'

import type {
    CharacterArchetype,
    GameEventPayload,
} from '@my-game-ratata/contracts'
import { describe, expect, it, vi } from 'vitest'

import { npcAiActionReceipt, pendingNpcEquipment } from '../src/ai/actions'
import { parseNpcAiConfig } from '../src/ai/config'
import { parseNpcAiReply } from '../src/ai/npcCliProtocol'
import {
    npcRoleProblem,
    observeNpcLootCommands,
} from '../src/ai/npcRoleValidation'
import type { NpcAiObservation } from '../src/ai/observationTypes'
import { createNpcAiState } from '../src/ai/runtimeState'
import {
    applyAgentDecision,
    type CompanionWorld,
} from '../src/game/agentDecisions'
import { GameCharacter } from '../src/game/character'
import { Mob1Controller } from '../src/game/controllers'
import {
    advanceEquipmentChange,
    equipmentChangeFor,
} from '../src/game/equipmentChange'
import { createItemInstance } from '../src/game/inventory'
import { advanceCharacter } from '../src/game/movement'
import { npcLootIntention, tryUseNpcLoot } from '../src/game/npcLootPolicy'
import { seedNpcPockets } from '../src/game/npcPockets'
import type { GameRoom } from '../src/game/room'
import { registerFieldWorkerEquipment } from '../src/game/workerEquipment'
import { WorldInventory } from '../src/game/worldInventory'
import { chestNavigation, now } from './chestTestHelpers'
import { npcReply } from './npcAiRuntimeFixture'

function npc(
    archetype: CharacterArchetype,
    id: string = archetype
): GameCharacter {
    return new GameCharacter({
        id,
        nickname: archetype,
        archetype,
        controllerKind: 'scripted',
        faction: archetype === 'human' ? 'peaceful' : 'monsters',
        spawnPosition: { x: 100, y: 100 },
    })
}

function inventoryWorld() {
    const navigation = chestNavigation()
    const inventory = new WorldInventory(navigation)
    const events: GameEventPayload[] = []
    const world: CompanionWorld & {
        publishEvents(events: GameEventPayload[]): void
    } = {
        requestInventoryAction: (actor, message, at) =>
            inventory.handleInventoryAction(actor, message, at),
        findVisibleTarget: () => undefined,
        getCharacter: () => undefined,
        navigationFor: () => navigation,
        requestAttack: () => undefined,
        publishEvents: (batch) => events.push(...batch),
    }
    return { world, events }
}

describe('NPC loot choices', () => {
    it('keeps a melee attack and never swaps the other hand when choosing loot', () => {
        const actor = npc('human')
        actor.inventory.push(
            createItemInstance('simple_bow'),
            createItemInstance('simple_wand')
        )
        expect(npcLootIntention(actor)).toBeUndefined()
        const shield = createItemInstance('wooden_shield')
        actor.inventory.push(shield)
        actor.equipment.weapon = createItemInstance('long_sword')
        expect(npcLootIntention(actor)).toBeUndefined()
        actor.equipment.weapon = createItemInstance('simple_sword')
        expect(npcLootIntention(actor)?.itemInstanceId).toBe(shield.instanceId)
        actor.equipment.offhand = shield
        actor.inventory.splice(
            0,
            actor.inventory.length,
            createItemInstance('heavy_sword')
        )
        expect(npcLootIntention(actor)).toBeUndefined()
    })

    it.each(['skeleton', 'fat_zombie'] as const)(
        'keeps working gear and chooses the first intact replacement for %s',
        (archetype) => {
            const actor = npc(archetype)
            const equipped = createItemInstance('old_sword')
            const axe = createItemInstance('axe')
            const sword = createItemInstance('simple_sword')
            const broken = createItemInstance('old_sword')
            broken.durability = 0
            actor.equipment.weapon = equipped
            actor.inventory.push(broken, axe, sword)
            expect(npcLootIntention(actor)).toBeUndefined()

            equipped.durability = 0
            expect(npcLootIntention(actor)?.itemInstanceId).toBe(axe.instanceId)
        }
    )

    it('chooses a clear upgrade and keeps utility tradeoffs and issued tools', () => {
        const actor = npc('human')
        actor.equipment.weapon = createItemInstance('old_sword')
        const sword = createItemInstance('simple_sword')
        actor.equipment.boots = createItemInstance('traveler_boots')
        actor.inventory.push(createItemInstance('warrior_boots'), sword)
        expect(npcLootIntention(actor)?.itemInstanceId).toBe(sword.instanceId)
        registerFieldWorkerEquipment(actor)
        expect(npcLootIntention(actor)).toBeUndefined()
    })

    it('keeps Leia’s authored pocket gear separate from identical acquired loot', () => {
        const actor = npc('human', 'npc_princess_1')
        seedNpcPockets([actor])
        expect(actor.inventory.map(({ itemId }) => itemId)).toEqual([
            'food',
            'boots',
        ])
        expect(npcLootIntention(actor)).toBeUndefined()
        const { world } = inventoryWorld()
        const fromModel = (itemInstanceId: string) =>
            applyAgentDecision(
                actor,
                { type: 'inventory_action', action: 'equip', itemInstanceId },
                world,
                now
            )
        const pocketBoots = actor.inventory.find(
            ({ itemId }) => itemId === 'boots'
        )
        assert(pocketBoots !== undefined)
        expect(fromModel(pocketBoots.instanceId).accepted).toBe(false)
        const pickedUp = createItemInstance('boots')
        actor.inventory.push(pickedUp)
        expect(npcLootIntention(actor)?.itemInstanceId).toBe(
            pickedUp.instanceId
        )
        expect(fromModel(pickedUp.instanceId).accepted).toBe(true)
    })

    it('eats available food only when useful and treats slime equipment as unavailable', () => {
        const actor = npc('slime')
        actor.inventory.push(
            createItemInstance('padded_armor'),
            createItemInstance('food')
        )
        expect(npcLootIntention(actor)).toBeUndefined()
        actor.hp -= 10
        const { world, events } = inventoryWorld()
        expect(tryUseNpcLoot(actor, world, now)).toBe(true)
        expect(actor.hp).toBe(actor.maxHp)
        expect(actor.inventory.map((item) => item.itemId)).toEqual([
            'padded_armor',
        ])
        expect(events).toMatchObject([{ kind: 'item_eat', itemId: 'food' }])
    })

    it('starts the next looted slot only after the previous timer commits', () => {
        const actor = npc('skeleton')
        const weapon = createItemInstance('simple_sword')
        const armor = createItemInstance('chainmail')
        actor.inventory.push(weapon, armor)
        const { world, events } = inventoryWorld()

        expect(tryUseNpcLoot(actor, world, now)).toBe(true)
        expect(tryUseNpcLoot(actor, world, now + 999)).toBe(true)
        expect(events).toHaveLength(1)
        expect(actor.inventory).toEqual([weapon, armor])
        advanceEquipmentChange(actor, now + 1000)
        expect(actor.equipment.weapon).toBe(weapon)
        expect(tryUseNpcLoot(actor, world, now + 1000)).toBe(true)
        advanceEquipmentChange(actor, now + 4000)
        expect(actor.equipment.body).toBe(armor)
    })
})

it('advertises only cancellation while a model is busy and already changing gear', () => {
    const actor = npc('human')
    actor.inventory.push(createItemInstance('chainmail'))
    const { world } = inventoryWorld()
    let busy = false
    const room = {
        ...world,
        scenarios: { busy: () => busy },
        social: { exchanges: { isPaused: () => false } },
    } as unknown as GameRoom
    const [config] = parseNpcAiConfig(
        { npcs: [{ actorId: actor.id, role: 'companion' }] },
        true
    ).npcs
    if (config === undefined) {
        throw new Error('Expected the model controller configuration')
    }
    const state = createNpcAiState(config, actor)
    const observe = (): NpcAiObservation => {
        const observation = {
            self: { ...actor.snapshot(now), gold: 0 },
            capabilities: { intentions: [] },
        } as unknown as NpcAiObservation
        observeNpcLootCommands(room, state, actor, observation, now)
        return observation
    }
    const decision = observe().self.lootAction
    if (decision === undefined) {
        throw new Error('Expected free-time armor equip')
    }

    busy = true
    expect(observe().self.lootAction).toBeUndefined()
    expect(observe().capabilities?.intentions).toEqual([])
    expect(
        npcRoleProblem(room, state, actor, npcReply(decision), now)?.reason
            ?.code
    ).toBe('loot_busy')
    busy = false
    expect(applyAgentDecision(actor, decision, world, now).accepted).toBe(true)
    busy = true
    expect(observe().capabilities?.intentions).toEqual(['cancel_equipment'])
    const cancel = { type: 'cancel_equipment' } as const
    expect(
        npcRoleProblem(room, state, actor, npcReply(cancel), now)
    ).toBeUndefined()
    expect(applyAgentDecision(actor, cancel, world, now).accepted).toBe(true)
})

describe('NPC equipment interruption', () => {
    it('backs away after interrupted broken-weapon stow, then stows and resumes melee', () => {
        const actor = npc('skeleton')
        const target = npc('human')
        target.position.y += 16
        const sword = createItemInstance('old_sword')
        sword.durability = 0
        actor.equipment.weapon = sword
        const { world, events } = inventoryWorld()
        const attack = vi.fn()
        const room = {
            ...world,
            charactersFor: () => [actor, target],
            findVisibleTarget: () => target,
            getCharacter: (id: string) =>
                [actor, target].find((candidate) => candidate.id === id),
            requestAttack: attack,
        } as unknown as GameRoom
        const controller = new Mob1Controller(1, { fleeWhenThreatened: false })

        controller.update(actor, room, now)
        expect(equipmentChangeFor(actor)?.completesAt).toBe(now + 1000)
        actor.applyDamage(1, now + 400)
        controller.update(actor, room, now + 401)
        expect(equipmentChangeFor(actor)).toBeUndefined()
        expect(actor.path.at(-1)?.y).toBeLessThan(actor.position.y)
        advanceCharacter({
            character: actor,
            navigation: room.navigationFor(actor),
            now: now + 451,
            deltaMs: 50,
        })
        expect(actor.position.y).toBeLessThan(100)
        actor.applyDamage(1, now + 800)
        controller.update(actor, room, now + 801)
        expect(events).toHaveLength(1)
        expect(actor.equipment.weapon).toBe(sword)
        expect(attack).not.toHaveBeenCalled()

        let retry = now + 2000
        for (; retry < now + 4000; retry += 50) {
            controller.update(actor, room, retry)
            if (equipmentChangeFor(actor) !== undefined) {
                break
            }
            advanceCharacter({
                character: actor,
                navigation: room.navigationFor(actor),
                now: retry + 50,
                deltaMs: 50,
            })
        }
        expect(equipmentChangeFor(actor)?.completesAt).toBe(retry + 1000)
        advanceEquipmentChange(actor, retry + 1000)
        controller.update(actor, room, retry + 1000)
        expect(actor.inventory).toContain(sword)
        expect(actor.equipment.weapon).toBeUndefined()
        expect(attack).toHaveBeenCalledOnce()
    })

    it.each([false, true])(
        'reports the model timer outcome after acceptance (interrupted: %s)',
        (interrupted) => {
            const actor = npc('human')
            const armor = createItemInstance('chainmail')
            actor.equipment.body = createItemInstance('padded_armor')
            actor.inventory.push(armor)
            const { world } = inventoryWorld()
            const reply = parseNpcAiReply({
                decision: {
                    type: 'inventory_action',
                    action: 'equip',
                    itemInstanceId: armor.instanceId,
                },
                memory: '',
                done: true,
                waitMs: 0,
            })
            const { decision } = reply
            if (decision === null) {
                throw new Error('Expected the model’s equip decision')
            }

            expect(
                applyAgentDecision(actor, decision, world, now).accepted
            ).toBe(true)
            const pending = pendingNpcEquipment(
                actor,
                decision,
                reply,
                'npc-action'
            )
            if (pending === undefined) {
                throw new Error('Expected a pending equipment change')
            }
            expect(
                npcAiActionReceipt(pending, actor, now + 5000)
            ).toBeUndefined()
            if (interrupted) {
                actor.applyDamage(1, now + 5500)
            }
            advanceEquipmentChange(actor, now + 6000)
            expect(
                npcAiActionReceipt(pending, actor, now + 6000)
            ).toMatchObject({
                id: 'npc-action',
                status: interrupted ? 'cancelled' : 'completed',
            })
        }
    )
})
