import {
    INVENTORY_CAPACITY,
    ITEM_DEFINITIONS,
    magicWeaponMultiplier,
    resolveCombatWeapon,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { handleAbilityCommand } from '../src/game/abilityCommands'
import { resolveCharacterDamage } from '../src/game/abilityDamage'
import { availableAmmunition, consumeArrow } from '../src/game/ammunition'
import { advanceRevive } from '../src/game/characterLife'
import { buildAttackZones, isInZones } from '../src/game/combatGeometry'
import { miracleChance } from '../src/game/deities'
import {
    effectiveAbility,
    effectiveAttackPhases,
    effectiveCharacterStats,
} from '../src/game/effectiveParameters'
import {
    advanceEquipmentChange,
    beginInventoryEquip,
} from '../src/game/equipmentChange'
import {
    createItemInstance,
    equipDirect,
    equipInventoryItem,
} from '../src/game/inventory'
import { characterResurrectionParameters } from '../src/game/resurrection'
import { WorldInventory } from '../src/game/worldInventory'
import {
    abilityContext,
    abilityHero,
    resolveTestSpells,
} from './abilityTestHelpers'
import { chestNavigation } from './chestTestHelpers'

it('stows both hands only after the swap and checks capacity again at completion', () => {
    const actor = abilityHero('vanguard')
    const sword = createItemInstance('simple_sword')
    const shield = createItemInstance('iron_shield')
    const bow = createItemInstance('long_bow')
    actor.equipment = { weapon: sword, offhand: shield }
    actor.inventory.push(
        bow,
        ...Array.from({ length: INVENTORY_CAPACITY - 1 }, () =>
            createItemInstance('wood')
        )
    )
    const equip = (at: number) => beginInventoryEquip(actor, bow.instanceId, at)
    expect(equip(1000).accepted).toBe(false)
    actor.inventory.pop()
    expect(equip(2000).accepted).toBe(true)
    actor.inventory.push(createItemInstance('wood'))
    advanceEquipmentChange(actor, 4000)
    expect(actor.equipment).toEqual({ weapon: sword, offhand: shield })
    expect(actor.inventory[0]).toBe(bow)
    actor.inventory.pop()
    expect(equip(5000).accepted).toBe(true)
    advanceEquipmentChange(actor, 7000)
    expect(actor.equipment).toEqual({ weapon: bow })
    expect(actor.inventory).toHaveLength(INVENTORY_CAPACITY)
    expect(actor.inventory).toEqual(expect.arrayContaining([sword, shield]))
    expect(equipDirect(actor.equipment, shield)).toBe(false)
    expect(
        equipInventoryItem(actor.inventory, actor.equipment, shield.instanceId)
    ).toBe(shield)
    expect(actor.equipment).toEqual({ offhand: shield })
    expect(actor.inventory).toContain(bow)
})

it('allows a single amulet in either hand and rejects forged slot combinations', () => {
    const actor = abilityHero()
    const amulet = createItemInstance('hearth_amulet')
    const second = createItemInstance('grave_amulet')
    const staff = createItemInstance('oak_staff')
    actor.inventory.push(amulet, second, staff)
    const world = new WorldInventory(chestNavigation())
    expect(
        world.handleInventoryAction(
            actor,
            {
                type: 'inventory_action',
                action: 'equip',
                slot: 'offhand',
                itemInstanceId: amulet.instanceId,
            },
            1000
        ).accepted
    ).toBe(true)
    advanceEquipmentChange(actor, 2000)
    expect(actor.equipment.offhand).toBe(amulet)
    expect(
        beginInventoryEquip(actor, second.instanceId, 2001, 'weapon').accepted
    ).toBe(false)
    expect(
        beginInventoryEquip(actor, staff.instanceId, 2001, 'offhand').accepted
    ).toBe(false)
    expect(actor.inventory).toEqual([second, staff])
    expect(resolveCombatWeapon('human', actor.equipment.weapon).kind).toBe(
        'knife'
    )
})

it('chooses by stack but consumes by kind, retaining an exhausted choice', () => {
    const actor = abilityHero()
    const world = new WorldInventory(chestNavigation())
    const arrows = createItemInstance('iron_arrow')
    actor.inventory.push(
        arrows,
        createItemInstance('wooden_arrow', 8),
        createItemInstance('iron_arrow')
    )
    expect(availableAmmunition(actor)?.itemId).toBe('wooden_arrow')
    expect(
        world.handleInventoryAction(
            actor,
            {
                type: 'inventory_action',
                action: 'select_ammo',
                itemInstanceId: arrows.instanceId,
            },
            1000
        ).accepted
    ).toBe(true)
    expect(actor.snapshot(1000).ammunition).toEqual({
        itemId: 'iron_arrow',
        quantity: 2,
    })
    expect(actor.snapshot(1000, false).ammunition).toBeUndefined()
    expect(consumeArrow(actor, 'iron_arrow')).toBe(true)
    expect(consumeArrow(actor, 'iron_arrow')).toBe(true)
    expect(consumeArrow(actor, 'iron_arrow')).toBe(false)
    expect(availableAmmunition(actor)).toEqual({
        itemId: 'iron_arrow',
        quantity: 0,
    })
    expect(actor.inventory[0]?.quantity).toBe(8)
})

it('uses weapon reach for each facing and weapon speed for recovery', () => {
    const actor = abilityHero('vanguard')
    expect(ITEM_DEFINITIONS.old_sword.maxDurability).toBe(40)
    expect(ITEM_DEFINITIONS.simple_sword.maxDurability).toBe(200)
    actor.equipment.weapon = createItemInstance('simple_sword')
    const target = { position: { x: 120, y: 118 } }
    expect(
        isInZones(target, buildAttackZones(actor, 16, actor.position, 'right'))
    ).toBe(false)
    actor.equipment.weapon = createItemInstance('long_sword')
    expect(
        isInZones(target, buildAttackZones(actor, 16, actor.position, 'right'))
    ).toBe(true)
    expect(
        isInZones(target, buildAttackZones(actor, 16, actor.position, 'left'))
    ).toBe(false)
    expect(effectiveAttackPhases(actor)).toMatchObject({
        cycleMs: 618,
        movementMs: 618,
    })
    actor.equipment.weapon = createItemInstance('short_sword')
    expect(effectiveAttackPhases(actor).cycleMs).toBe(333)
    actor.equipment.weapon = createItemInstance('dueling_sword')
    expect(effectiveCharacterStats(actor).critChance).toBeCloseTo(0.25)
})

it('applies the last point of shield condition against physical damage only', () => {
    const actor = abilityHero()
    const target = abilityHero('vanguard')
    const shield = createItemInstance('iron_shield')
    shield.durability = 1
    target.equipment = {
        offhand: shield,
        body: createItemInstance('padded_armor'),
    }
    const hit = (damageKind: 'physical' | 'arcane') =>
        resolveCharacterDamage({
            actor,
            target,
            damageKind,
            amount: 10,
            now: 1000,
            respawnDelayMs: 1000,
        })
    expect(hit('arcane').hpDamage).toBe(10)
    expect(shield.durability).toBe(1)
    expect(hit('physical').hpDamage).toBe(5)
    expect(shield.durability).toBe(0)
    expect(hit('physical').hpDamage).toBe(8)
})

it('boosts fire once on launch, including a miss, without boosting Spark with a fire wand', () => {
    const actor = abilityHero('arcanist')
    const context = abilityContext([actor])
    actor.abilities.known.add('fireball')
    const base = effectiveAbility(actor, 'fireball').damage ?? 0
    const wand = createItemInstance('fire_wand')
    wand.durability = 1
    actor.equipment.weapon = wand
    expect(magicWeaponMultiplier(actor.equipment, 'spark')).toBe(1)
    expect(effectiveAbility(actor, 'fireball').damage).toBeCloseTo(base * 1.2)
    handleAbilityCommand(
        actor,
        { type: 'use_ability', abilityId: 'fireball' },
        context
    )
    expect(wand.durability).toBe(1)
    resolveTestSpells(actor, context, 5000)
    expect(wand.durability).toBe(0)
    expect(effectiveAbility(actor, 'fireball').damage).toBe(base)
    actor.equipment.weapon = createItemInstance('archmage_staff')
    expect(magicWeaponMultiplier(actor.equipment, 'spark')).toBe(1.35)
})

it.each([0.6, 0.99])(
    'checks the matching school and wears only once at completion, roll %f',
    (roll) => {
        const actor = abilityHero()
        const target = abilityHero('vanguard')
        target.hp -= 12
        const hp = target.hp
        const now = 30000
        const base = miracleChance(actor, now, 'hearth')
        const road = miracleChance(actor, now, 'road')
        const amulet = createItemInstance('blessed_hearth_amulet')
        amulet.durability = 1
        actor.equipment.offhand = amulet
        actor.progression.patron = 'road'
        expect(miracleChance(actor, now, 'hearth')).toBeCloseTo(base + 0.1)
        expect(miracleChance(actor, now, 'road')).toBe(road)
        expect(
            characterResurrectionParameters(actor, 'pray', now).successChance
        ).toBeCloseTo(base + 0.1)
        const context = abilityContext([actor, target], now, () => roll)
        handleAbilityCommand(
            actor,
            {
                type: 'use_ability',
                abilityId: 'pray',
                intent: { mode: 'restore', targetId: target.id },
            },
            context
        )
        expect(amulet.durability).toBe(1)
        const end = actor.abilities.casting?.completesAt ?? now + 5000
        advanceRevive(
            actor,
            () => target,
            end,
            () => roll,
            { ...context, now: end }
        )
        expect(target.hp > hp).toBe(roll < base + 0.1)
        expect(amulet.durability).toBe(0)
        expect(miracleChance(actor, end, 'hearth')).toBe(base)
    }
)
