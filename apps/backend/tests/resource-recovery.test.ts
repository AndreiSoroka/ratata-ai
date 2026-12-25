import { expect, it } from 'vitest'

import { handleAbilityCommand } from '../src/game/abilityCommands'
import { restoreCharacter } from '../src/game/characterRecovery'
import { eatInventoryItem } from '../src/game/foodRecovery'
import { createItemInstance } from '../src/game/inventory'
import { abilityContext, abilityHero } from './abilityTestHelpers'

it('waits a full second and only recovers for the part of a tick after payment', () => {
    const actor = abilityHero('arcanist')
    actor.spendMana(10, 1000)
    actor.spendEnergy(10, 1000)
    actor.applyRegen(999, false, true, 1999)
    actor.applyRegen(1, false, true, 2000)
    expect(actor.mana).toBe(60)
    expect(actor.energy).toBe(90)
    actor.applyRegen(1000, false, true, 3000)
    expect(actor.mana).toBe(62)
    expect(actor.energy).toBe(96)
})

it('only renews the paid resource pause, ignoring empty costs and imposed losses', () => {
    const actor = abilityHero('arcanist', 'humanoid', 'scripted')
    actor.spendMana(10, 1000)
    actor.spendEnergy(10, 1000)
    actor.spendEnergy(5, 1500)
    actor.spendMana(0, 1800)
    actor.drainEnergy(5)
    actor.applyRegen(300, true, true, 2150)
    expect(actor.mana).toBeCloseTo(60.15)
    expect(actor.energy).toBe(80)
    actor.applyRegen(400, true, true, 2550)
    expect(actor.mana).toBeCloseTo(60.55)
    expect(actor.energy).toBeCloseTo(80.15)
})

it('allows food during the pause and leaves the original deadline intact', () => {
    const actor = abilityHero('arcanist')
    const bun = createItemInstance('charm_bun')
    actor.inventory.push(bun)
    actor.spendMana(70, 1000)
    expect(actor.spendMana(1, 1500)).toBe(0)
    eatInventoryItem(actor, bun.instanceId, 1600)
    expect(actor.mana).toBe(40)
    actor.applyRegen(500, false, true, 2100)
    expect(actor.mana).toBeCloseTo(40.2)
})

it('clears payment pauses on resurrection', () => {
    const actor = abilityHero('arcanist')
    actor.spendMana(10, 1000)
    actor.spendEnergy(10, 1000)
    actor.applyDamage(actor.hp, 1100)
    restoreCharacter(actor, 1200, false)
    actor.applyRegen(500, false, true, 1700)
    expect(actor.mana).toBe(36)
    expect(actor.energy).toBe(53)
})

it('recovers only after the actual end of a barrier, including a partial tick', () => {
    const actor = abilityHero('arcanist')
    handleAbilityCommand(
        actor,
        { type: 'use_ability', abilityId: 'barrier' },
        abilityContext([actor])
    )
    expect(actor.abilities.barrier?.expiresAt).toBe(6000)
    actor.tickTimedState(6050)
    actor.applyRegen(100, false, true, 6050)
    expect(actor.mana).toBeCloseTo(66.1)
})
