import {
    ABILITY_DEFINITIONS,
    type GameEventPayload,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { availableAmmunition, selectAmmunition } from '../src/game/ammunition'
import { snapshotControl } from '../src/game/characterControl'
import {
    attemptAbilityAttack,
    attemptAttack,
    resolvePendingAttackHit,
} from '../src/game/combat'
import { resolveRawAttackDamage } from '../src/game/combatDamage'
import { effectiveAbility } from '../src/game/effectiveParameters'
import { createItemInstance } from '../src/game/inventory'
import { applyPlayerMessage } from '../src/game/playerMessages'
import { RewardReservations } from '../src/game/rewardReservations'
import { WorldInventory } from '../src/game/worldInventory'
import { autoActionFixture } from './autoActionTestFixture'
import { bladeDuel } from './bladeCombatFixture'

it('fires a pebble without arrows and cannot use the slingshot for a sniper shot or a melee strike', () => {
    const { actor, attack, at } = bladeDuel('ranger')
    actor.inventory.length = 0
    const sling = createItemInstance('slingshot')
    actor.equipment.weapon = sling
    expect(effectiveAbility(actor, 'shot', 16)).toMatchObject({
        range: 48,
        damage: 2,
        maxDamage: 4,
    })
    const before = actor.energy
    expect(attemptAbilityAttack(attack, 'sniper_shot')).toEqual([])
    expect(attemptAttack(attack).some((e) => e.kind === 'attack')).toBe(false)
    expect(actor.energy).toBe(before)
    expect(attemptAbilityAttack(attack, 'shot')[0]?.phase).toBe('started')
    expect(sling.durability).toBe(40)
    expect(resolvePendingAttackHit(at(1200))).toMatchObject([
        { phase: 'completed', projectile: { ammunition: 'pebble' } },
        { kind: 'damage', amount: 3 },
    ])
    expect(sling.durability).toBe(39)
    expect(actor.combat.selectedArrow).toBeUndefined()
})

it.each(['unequipped', 'broken', 'reserved'] as const)(
    'rejects %s gear before spending or approaching a target',
    (state) => {
        const f = autoActionFixture('ranger')
        f.hostile()
        const { actor, target } = f
        if (state === 'unequipped') {
            delete actor.equipment.weapon
        }
        if (state === 'broken') {
            actor.equipment.weapon = {
                ...createItemInstance('old_bow'),
                durability: 0,
            }
        }
        if (state === 'reserved') {
            const arrows = actor.inventory[0]
            if (arrows === undefined) {
                throw new Error('Missing test arrows')
            }
            expect(
                new RewardReservations().reserve(
                    'pledge',
                    { inventory: actor.inventory, wallet: { gold: 0 } },
                    0,
                    [
                        {
                            instanceId: arrows.instanceId,
                            quantity: 20,
                        },
                    ]
                )
            ).toBe(true)
        }
        const energy = actor.energy
        target.position.x += 130
        expect(
            f.enable({
                kind: 'ability',
                abilityId: 'shot',
                targetId: target.id,
            })
        ).toBe(false)
        f.tick(1000)
        expect(actor.hasPath()).toBe(false)
        expect(actor.pendingAttack).toBeUndefined()
        expect(actor.abilities.availableAt.shot).toBeUndefined()
        expect(actor.energy).toBe(energy)
    }
)

it.each(['missing ammunition', 'changed bow'] as const)(
    'interrupts a pending shot with %s and spends no alternative arrows',
    (reason) => {
        const { actor, attack, at } = bladeDuel('ranger')
        const iron = createItemInstance('iron_arrow', 10)
        actor.inventory.push(iron)
        const bow = actor.equipment.weapon
        expect(attemptAbilityAttack(attack, 'sniper_shot')[0]?.phase).toBe(
            'started'
        )
        expect(actor.inventory[0]?.quantity).toBe(20)
        expect(selectAmmunition(actor, iron.instanceId, 1001).accepted).toBe(
            false
        )
        if (reason === 'missing ammunition') {
            actor.inventory.shift()
        } else {
            actor.equipment.weapon = createItemInstance('old_bow')
        }
        expect(resolvePendingAttackHit(at(3000))).toMatchObject([
            { phase: 'interrupted' },
        ])
        expect(bow?.durability).toBe(40)
        expect(iron.quantity).toBe(10)
        expect(actor.combat.selectedArrow).toBeUndefined()
    }
)

it('privately reports a refused arrow change until the shot has recovered', () => {
    const { actor, navigation, attack, at } = bladeDuel('ranger')
    const iron = createItemInstance('iron_arrow', 10)
    actor.inventory.push(iron)
    const worldInventory = new WorldInventory(navigation)
    const selectIron = (now: number) => {
        const events: GameEventPayload[] = []
        applyPlayerMessage({
            player: actor,
            characters: new Map([[actor.id, actor]]),
            connections: new Map(),
            navigation,
            worldInventory,
            now,
            message: {
                type: 'inventory_action',
                action: 'select_ammo',
                itemInstanceId: iron.instanceId,
            },
            requestAttack: () => undefined,
            sendEvents: (batch) => events.push(...batch),
        })
        return events
    }

    const refusal = [
        {
            kind: 'notice',
            actorId: actor.id,
            audienceIds: [actor.id],
            textMessage: { key: 'authored.equipment.arrowsUnavailable' },
        },
    ]
    expect(attemptAbilityAttack(attack, 'sniper_shot')[0]?.phase).toBe(
        'started'
    )
    const hitAt = attack.now + ABILITY_DEFINITIONS.sniper_shot.windupMs
    expect(selectIron(hitAt - 1)).toMatchObject(refusal)
    expect(actor.combat.selectedArrow).toBeUndefined()
    expect(resolvePendingAttackHit(at(hitAt))[0]?.phase).toBe('completed')
    const { readyAt } = actor.combat
    expect(readyAt).toBeGreaterThan(hitAt)
    expect(selectIron(readyAt - 1)).toMatchObject(refusal)
    expect(actor.combat.selectedArrow).toBe('wooden_arrow')
    expect(selectIron(readyAt)).toEqual([])
    expect(actor.combat.selectedArrow).toBe('iron_arrow')
    expect(iron.quantity).toBe(10)
})

it('spends the last wooden arrow on a miss once, stops repeat and waits for explicit iron selection', () => {
    const f = autoActionFixture('ranger')
    f.hostile()
    const { actor, target } = f
    const iron = createItemInstance('iron_arrow', 10)
    actor.inventory.splice(
        0,
        actor.inventory.length,
        iron,
        createItemInstance('wooden_arrow')
    )
    expect(
        f.enable({ kind: 'ability', abilityId: 'shot', targetId: target.id })
    ).toBe(true)
    f.tick(1000)
    target.position.x = 280
    f.resolveHit(1200)
    f.resolveHit(1200)
    f.tick(3000)
    expect(f.events).toContainEqual(expect.objectContaining({ kind: 'miss' }))
    expect(actor.inventory).toEqual([iron])
    expect(actor.equipment.weapon?.durability).toBe(39)
    expect(availableAmmunition(actor)).toEqual({
        itemId: 'wooden_arrow',
        quantity: 0,
    })
    expect(snapshotControl(actor).mode).toBe('none')
    expect(selectAmmunition(actor, iron.instanceId, 3000).accepted).toBe(true)
    expect(availableAmmunition(actor)).toEqual({
        itemId: 'iron_arrow',
        quantity: 10,
    })
})

it.each(['shot', 'sniper_shot'] as const)(
    'applies bow profiles and iron tips consistently to %s previews and released hits',
    (id) => {
        for (const [bowId, cells, tempo, factor] of [
            ['old_bow', 0, 1, 1],
            ['simple_bow', 0, 1, 1.1],
            ['short_bow', -1, 0.8, 1],
            ['long_bow', 2, 1.25, 1.2],
            ['hunting_bow', 0, 1, 1],
        ] as const) {
            const { actor, attack, at } = bladeDuel('ranger')
            const bow = createItemInstance(bowId)
            bow.durability = 1
            actor.equipment.weapon = bow
            const iron = createItemInstance('iron_arrow', 10)
            actor.inventory.push(iron)
            expect(
                selectAmmunition(actor, iron.instanceId, 1000).accepted
            ).toBe(true)
            const base = ABILITY_DEFINITIONS[id]
            const preview = effectiveAbility(actor, id, 16)
            expect(preview).toMatchObject({
                range: ((id === 'shot' ? 4 : 10) + cells) * 16,
                cooldownMs: Math.round(base.cooldownMs * tempo),
                damage: ((base.damage ?? 0) + 2) * factor,
                maxDamage: ((base.maxDamage ?? 0) + 2) * factor,
            })
            expect(attemptAbilityAttack(attack, id)[0]?.phase).toBe('started')
            const pending = actor.pendingAttack
            if (pending === undefined) {
                throw new Error('Expected a pending arrow attack')
            }
            expect(
                resolveRawAttackDamage(actor, pending, () => 0.05, 1000)
                    .critical
            ).toBe(bowId === 'hunting_bow')
            const rawDamage = resolveRawAttackDamage(
                actor,
                pending,
                () => 0.5,
                1000
            ).amount
            const hits = resolvePendingAttackHit(at(3000))
            expect(hits[0]?.projectile?.ammunition).toBe('iron_arrow')
            expect(hits.find((e) => e.kind === 'damage')?.amount).toBe(
                Math.round(rawDamage)
            )
            expect(iron.quantity).toBe(9)
            expect(bow.durability).toBe(0)
        }
    }
)
