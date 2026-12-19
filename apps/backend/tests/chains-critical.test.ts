import type { GameEventPayload, HeroClass } from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { handleAbilityCommand } from '../src/game/abilityCommands'
import { GameCharacter } from '../src/game/character'
import {
    type AttackContext,
    attemptAbilityAttack,
    attemptAttack,
    resolvePendingAttackHit,
} from '../src/game/combat'
import { createItemInstance } from '../src/game/inventory'
import { magicBlocksMovement, magicRootedUntil } from '../src/game/magicState'
import {
    abilityContext,
    abilityHero,
    resolveTestSpells,
} from './abilityTestHelpers'

function encounter(shooterClass: HeroClass = 'ranger') {
    const caster = abilityHero('arcanist')
    const shooter = abilityHero(shooterClass)
    const warrior = abilityHero('vanguard')
    const skeleton = new GameCharacter({
        archetype: 'skeleton',
        controllerKind: 'mob1',
        id: 'skeleton',
        nickname: 'Skeleton',
        spawnPosition: { x: 142, y: 100 },
        reputation: { peaceful: -100 },
    })
    caster.position.x = 130
    shooter.position.x = 80
    warrior.position.x = 154
    const characters = [caster, shooter, warrior, skeleton]
    for (const actor of characters) {
        actor.baseMaxHp = actor.hp = 500
        actor.config.combat.critChance = 0
        actor.config.combat.dodgeChance = 0
        actor.progression.constellations.opened.clear()
    }
    const context = abilityContext(characters, 1000, () => 0.5)
    function bind(actor = caster, now = 1000) {
        actor.abilities.known.add('chains')
        expect(
            handleAbilityCommand(
                actor,
                { type: 'use_ability', abilityId: 'chains' },
                { ...context, now }
            )[0]?.phase
        ).toBe('started')
    }
    function attack(
        actor: GameCharacter,
        target: GameCharacter,
        now = 1000
    ): AttackContext {
        return {
            actor,
            targets: characters,
            targetId: target.id,
            now,
            tileSize: 16,
            navigation: context.navigation,
            random: () => 0.5,
            respawnDelayMsFor: () => 15000,
        }
    }
    return { caster, shooter, warrior, skeleton, context, bind, attack }
}

function damage(events: GameEventPayload[], target: GameCharacter) {
    return events.find((e) => e.kind === 'damage' && e.targetId === target.id)
}

it.each([
    ['shot', 11],
    ['sniper_shot', 24],
    ['spark', 10],
] as const)(
    'uses the maximum critical for %s when Chains begin during preparation',
    (abilityId, amount) => {
        const f = encounter(abilityId === 'spark' ? 'arcanist' : 'ranger')
        f.shooter.abilities.known.add(abilityId)
        const attack = f.attack(f.shooter, f.skeleton)
        expect(attemptAbilityAttack(attack, abilityId)).toHaveLength(1)
        f.bind(f.caster, 1100)
        const events = resolvePendingAttackHit({ ...attack, now: 2200 })
        expect(damage(events, f.skeleton)).toMatchObject({
            amount,
            critical: true,
            hitQuality: 'critical',
        })
        expect(resolvePendingAttackHit({ ...attack, now: 2200 })).toEqual([])
    }
)

it('distinguishes the caster from bound actors and applies overlapping fields only once', () => {
    const f = encounter('arcanist')
    f.bind()
    expect(magicBlocksMovement(f.caster, 1000)).toBe(true)
    expect(f.caster.snapshot(1000).abilities?.rootedUntil).toBeUndefined()
    f.shooter.position.x = 120
    f.bind(f.shooter)
    expect(f.caster.snapshot(1000).abilities?.rootedUntil).toBe(6000)
    const attack = f.attack(f.warrior, f.skeleton)
    expect(attemptAttack(attack)).toHaveLength(1)
    const events = resolvePendingAttackHit({ ...attack, now: 1050 })
    expect(damage(events, f.skeleton)).toMatchObject({
        amount: 6,
        critical: true,
    })
})

it('retains the critical for a second contact after the swing interrupts the caster', () => {
    const f = encounter()
    f.caster.position.x = 146
    f.bind()
    f.warrior.equipment.weapon = createItemInstance('simple_sword')
    f.warrior.abilities.known.add('wide_swing')
    const attack = f.attack(f.warrior, f.skeleton)
    expect(attemptAbilityAttack(attack, 'wide_swing')).toHaveLength(1)
    const events = resolvePendingAttackHit({ ...attack, now: 1500 })
    expect(events.filter((event) => event.kind === 'damage')).toMatchObject([
        { targetId: f.caster.id, critical: false },
        { targetId: f.skeleton.id, critical: true, amount: 13 },
    ])
    expect(magicBlocksMovement(f.skeleton, 1500)).toBe(false)
})

it.each(['expiry', 'dispel'] as const)(
    'checks Chains at impact after %s',
    (end) => {
        const f = encounter()
        f.bind()
        const start = end === 'expiry' ? 5800 : 1000
        const attack = f.attack(f.shooter, f.skeleton, start)
        expect(attemptAbilityAttack(attack, 'shot')).toHaveLength(1)
        if (end === 'dispel') {
            f.caster.abilities.known.add('dispel_magic')
            expect(
                handleAbilityCommand(
                    f.caster,
                    { type: 'use_ability', abilityId: 'dispel_magic' },
                    { ...f.context, now: start + 100 }
                )
            ).toContainEqual(
                expect.objectContaining({
                    abilityId: 'chains',
                    phase: 'interrupted',
                })
            )
        }
        const events = resolvePendingAttackHit({ ...attack, now: start + 200 })
        expect(damage(events, f.skeleton)).toMatchObject({
            amount: 6,
            critical: false,
        })
    }
)

it('checks current party immunity, then mitigates a skeleton critical with armor and Barrier', () => {
    const f = encounter()
    let immune = true
    f.caster.progression.constellations.opened.add('magic.chains_party')
    f.context.sameParty = (_, id) => immune && id === f.warrior.id
    f.bind()
    expect(magicRootedUntil(f.warrior, 1000)).toBe(0)
    const attack = f.attack(f.skeleton, f.warrior)
    f.warrior.equipment.body = createItemInstance('padded_armor')
    f.warrior.abilities.barrier = { expiresAt: 2000, practiced: false }
    f.warrior.mana = 1
    expect(attemptAttack(attack)).toHaveLength(1)
    immune = false
    const events = resolvePendingAttackHit({ ...attack, now: 1300 })
    expect(events).toContainEqual(
        expect.objectContaining({
            kind: 'absorb',
            amount: 1,
            hitQuality: 'critical',
        })
    )
    expect(damage(events, f.warrior)).toMatchObject({
        amount: 2,
        critical: true,
    })
})

it.each(['parry', 'dodge'] as const)(
    'still permits %s and makes a landed counter critical',
    (defense) => {
        const f = encounter()
        f.bind()
        if (defense === 'parry') {
            f.warrior.progression.constellations.opened.add('blade.dodge')
            f.warrior.progression.constellations.opened.add(
                'blade.counterattack'
            )
        } else {
            f.warrior.config.combat.dodgeChance = 0.5
        }
        const attack = f.attack(f.skeleton, f.warrior)
        expect(attemptAttack(attack)).toHaveLength(1)
        const events = resolvePendingAttackHit({
            ...attack,
            now: 1300,
            random: () => 0.05,
        })
        expect(damage(events, f.warrior)).toBeUndefined()
        expect(events[0]?.kind).toBe(defense === 'parry' ? 'parry' : 'miss')
        if (defense === 'parry') {
            expect(damage(events, f.skeleton)).toMatchObject({
                attackOrigin: 'counter',
                critical: true,
                amount: 6,
            })
        }
    }
)

it.each([
    ['fireball', 25, 64],
    ['greater_fireball', 85, 192],
] as const)(
    'freezes the bound targets for %s before the blast interrupts Chains',
    (abilityId, normal, critical) => {
        for (const reverse of [false, true]) {
            const f = encounter('arcanist')
            f.bind()
            const { shooter: mage, context } = f
            if (reverse) {
                context.characters = [...context.characters].reverse()
            }
            mage.abilities.known.add(abilityId)
            expect(
                handleAbilityCommand(
                    mage,
                    { type: 'use_ability', abilityId, targetId: f.skeleton.id },
                    context
                )[0]?.kind
            ).toBe('attack')
            const events = resolveTestSpells(mage, context)
            expect(magicBlocksMovement(f.caster, 2000)).toBe(false)
            for (const target of [f.caster, mage]) {
                expect(damage(events, target)).toMatchObject({
                    amount: normal,
                    hitQuality: 'normal',
                })
            }
            for (const target of [f.skeleton, f.warrior]) {
                expect(damage(events, target)).toMatchObject({
                    amount: critical,
                    critical: true,
                    hitQuality: 'critical',
                })
            }
        }
    }
)
