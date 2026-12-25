import { ABILITY_DEFINITIONS, type Vector2 } from '@my-game-ratata/contracts'
import { describe, expect, it } from 'vitest'

import { snapshotControl } from '../src/game/characterControl'
import {
    attemptAbilityAttack,
    attemptAttack,
    resolvePendingAttackHit,
} from '../src/game/combat'
import { magicCombatFor } from '../src/game/magicState'
import { castSpell } from '../src/game/spellCasting'
import {
    abilityContext,
    equipTestBow,
    resolveTestSpells,
} from './abilityTestHelpers'
import { autoActionFixture } from './autoActionTestFixture'
import { bladeDuel } from './bladeCombatFixture'
import { graveCombatFixture } from './graveCombatFixture'

// From (100, 100), the distant target is 220 pixels away along a 3:4 diagonal.
const distant = { x: 232, y: 276 }

function expectDiagonal(point: Vector2 | undefined, range: number) {
    expect(point?.x).toBeCloseTo(100 + range * 0.6)
    expect(point?.y).toBeCloseTo(100 + range * 0.8)
}

function fireDuel(id: 'fireball' | 'greater_fireball') {
    const { actor, target } = bladeDuel('arcanist')
    actor.facing = 'left'
    actor.abilities.known.add(id)
    target.position = { ...distant }
    const context = abilityContext([actor, target], 1000, () => 0.5)
    const cast = () =>
        castSpell(
            actor,
            { type: 'cast_spell', skillId: id, targetId: target.id },
            context
        )
    const advance = (now: number) => resolveTestSpells(actor, context, now)
    const effects = (now: number) =>
        magicCombatFor(actor)?.effectsFor(actor.locationId, now, () => true)
    return { actor, target, context, cast, advance, effects }
}

describe.each(['fireball', 'greater_fireball'] as const)('aiming %s', (id) => {
    it('clamps a diagonal flight and can hit beyond it with just the blast', () => {
        const { actor, target, cast, advance, effects } = fireDuel(id)
        const { range, mana } = ABILITY_DEFINITIONS[id]
        const before = actor.mana
        const [start] = cast()
        expect(start?.targetId).toBe(target.id)
        expect(actor.mana).toBe(before - mana)
        const geometry = start?.attackGeometry
        expectDiagonal(
            geometry?.kind === 'circle' ? geometry.center : undefined,
            range
        )
        expect(advance(1500)).toEqual([])
        const effect = effects(1500)?.[0]
        expectDiagonal(
            effect !== undefined &&
                'phase' in effect &&
                effect.phase === 'flight'
                ? effect.position
                : undefined,
            32
        )
        const hits = advance(2000).filter((event) => event.kind === 'damage')
        expect(hits).toMatchObject([
            { targetId: target.id, actionId: start?.actionId },
        ])
        const impact = effects(2000)?.[0]
        expect(impact).toMatchObject({ phase: 'impact' })
        expectDiagonal(
            impact !== undefined && 'position' in impact
                ? impact.position
                : undefined,
            range
        )
        expect(advance(2100)).toEqual([])
    })

    it('updates the visible aim at release but never turns in flight', () => {
        const { target, cast, advance, effects } = fireDuel(id)
        target.position = { x: 150, y: 100 }
        cast()
        target.position = { ...distant }
        advance(1400)
        target.position = { x: 150, y: 100 }
        expect(advance(2000)).toEqual([])
        const impact = effects(2000)?.[0]
        expectDiagonal(
            impact !== undefined && 'position' in impact
                ? impact.position
                : undefined,
            ABILITY_DEFINITIONS[id].range
        )
    })

    it('rejects a concealed target, and keeps the original aim if it hides during windup', () => {
        const { actor, target, cast, advance, effects } = fireDuel(id)
        const mana = actor.mana
        target.movement.mode = 'sneaking'
        expect(cast()).toEqual([])
        expect(actor.mana).toBe(mana)
        target.movement.mode = 'walking'
        cast()
        target.movement.mode = 'sneaking'
        target.position = { x: 300, y: 100 }
        advance(1500)
        const effect = effects(1500)?.[0]
        expectDiagonal(
            effect !== undefined &&
                'phase' in effect &&
                effect.phase === 'flight'
                ? effect.position
                : undefined,
            32
        )
    })
})

it('retains a valid grave as the aim of a distant firebolt', () => {
    const f = graveCombatFixture('arcanist')
    f.actor.abilities.known.add('fireball')
    f.actor.position = { x: 244, y: 276 }
    expect(f.ability('fireball')[0]).toMatchObject({
        target: f.reference,
        attackGeometry: { center: { x: 148, y: 148 } },
    })
})

describe.each(['shot', 'sniper_shot', 'spark'] as const)('aiming %s', (id) => {
    it('keeps the direction when a visible target moves beyond reach before release', () => {
        const { actor, target, at } = bladeDuel('ranger')
        actor.abilities.known.add(id)
        const [start] = attemptAbilityAttack(at(1000), id)
        expect(start?.targetId).toBe(target.id)
        target.position = { ...distant }
        const release = {
            ...at(1000 + ABILITY_DEFINITIONS[id].windupMs),
            targetId: undefined,
        }
        const [event, miss] = resolvePendingAttackHit(release)
        expectDiagonal(
            event?.projectile?.endpoint,
            ABILITY_DEFINITIONS[id].range
        )
        expect(miss).toMatchObject({ kind: 'miss', actionId: start?.actionId })
        expect(target.hp).toBe(target.maxHp)
        expect(resolvePendingAttackHit(release)).toEqual([])
    })

    it('cannot aim a miss at a hidden position', () => {
        const { actor, target, at } = bladeDuel('ranger')
        actor.abilities.known.add(id)
        const original = { x: 107, y: 141 }
        target.position = original
        attemptAbilityAttack(at(1000), id)
        target.position = { ...distant }
        target.movement.mode = 'sneaking'
        const [event, miss] = resolvePendingAttackHit({
            ...at(2200),
            targetId: undefined,
        })
        expect(event?.projectile?.endpoint).toEqual(original)
        expect(miss?.kind).toBe('miss')
    })
})

describe.each(['shot', 'spark'] as const)('immediate and queued %s', (id) => {
    it('stops an untargeted shot before a wall even if the edge of its strip is visible', () => {
        const { actor, target, navigation, at } = bladeDuel('ranger')
        actor.abilities.known.add(id)
        actor.position = { x: 95, y: 100 }
        actor.facing = 'down'
        target.position = { x: 105, y: 158 }
        navigation.grid.solid[9 * 32 + 5] = true
        expect(navigation.hasLineOfSight(actor.position, target.position)).toBe(
            true
        )
        const attack = { ...at(1000), targetId: undefined }
        expect(attemptAbilityAttack(attack, id)).toHaveLength(1)
        const [release, miss] = resolvePendingAttackHit({
            ...attack,
            now: 2200,
        })
        expect(release?.projectile?.endpoint.x).toBe(95)
        expect(release?.projectile?.endpoint.y).toBeLessThan(144)
        expect(miss?.kind).toBe('miss')
    })

    it.each([true, false])(
        'hits a visible diagonal target outside the original facing strip (basic %s)',
        (basic) => {
            const { actor, target, at } = bladeDuel('cleric')
            if (id === 'shot') {
                equipTestBow(actor)
            }
            actor.abilities.known.add(id)
            actor.config.basicAttackKind = id === 'shot' ? 'arrow' : 'spark'
            const diagonal = { x: 130, y: 140 }
            if (basic) {
                target.position = diagonal
            }
            const [start] = basic
                ? attemptAttack(at(1000))
                : attemptAbilityAttack(at(1000), id)
            expect(start?.targetId).toBe(target.id)
            target.position = diagonal
            const [release, hit] = resolvePendingAttackHit(at(2200))
            expect(release?.projectile?.endpoint).toEqual(diagonal)
            expect(hit).toMatchObject({ kind: 'damage', targetId: target.id })
        }
    )

    it('keeps the selected grave pinned instead of hitting a character along the facing axis', () => {
        const f = graveCombatFixture()
        f.actor.abilities.known.add(id)
        f.actor.config.basicAttackKind = id === 'shot' ? 'arrow' : 'spark'
        f.actor.position = { x: 82, y: 60 }
        const bystander = f.enemy(82)
        bystander.position.y = 90
        expect(attemptAttack(f.attack())[0]?.target).toEqual(f.reference)
        const [release, hit] = resolvePendingAttackHit(f.attack(2200))
        expect(release?.projectile?.endpoint).toEqual({ x: 112, y: 100 })
        expect(hit?.kind).toBe('world_damage')
        expect(bystander.hp).toBe(bystander.maxHp)
    })

    it('stops short of the selected grave when a wall blocks the angle during windup', () => {
        const f = graveCombatFixture()
        f.actor.abilities.known.add(id)
        f.actor.config.basicAttackKind = id === 'shot' ? 'arrow' : 'spark'
        f.actor.position = { x: 82, y: 60 }
        expect(attemptAttack(f.attack())[0]?.target).toEqual(f.reference)
        f.context.navigation.grid.solid[5 * 32 + 6] = true
        const [release, miss] = resolvePendingAttackHit(f.attack(2200))
        expect(release?.projectile?.endpoint.y).toBeLessThan(80)
        expect(miss?.kind).toBe('miss')
        expect(f.service.get(f.reference.id)?.hp).toBe(100)
    })

    it('fires a ranged basic attack toward the selection at the real flight limit', () => {
        const { actor, target, at } = bladeDuel('cleric')
        if (id === 'shot') {
            equipTestBow(actor)
        }
        actor.abilities.known.add(id)
        actor.config.basicAttackKind = id === 'shot' ? 'arrow' : 'spark'
        target.position = { ...distant }
        expect(attemptAttack(at(1000))[0]?.targetId).toBe(target.id)
        const [release, miss] = resolvePendingAttackHit(at(2200))
        expectDiagonal(
            release?.projectile?.endpoint,
            ABILITY_DEFINITIONS[id].range
        )
        expect(miss?.kind).toBe('miss')
    })

    it.each([true, false])(
        'approaches at the diagonal corner before spending resources (once %s)',
        (once) => {
            const f = autoActionFixture('ranger')
            f.actor.abilities.known.add(id)
            f.hostile()
            f.target.position = {
                x: 100 + ABILITY_DEFINITIONS[id].range,
                y: 110,
            }
            const action = {
                kind: 'ability',
                abilityId: id,
                targetId: f.target.id,
            } as const
            expect(f.enable(once ? { ...action, once: true } : action)).toBe(
                true
            )
            f.tick(1000)
            expect(snapshotControl(f.actor).waiting).toBe('range')
            expect(f.actor.hasPath()).toBe(true)
            expect(f.events).toEqual([])
            f.target.position.x -= 1
            f.tick(1050)
            expect(f.actor.pendingAttack?.targetId).toBe(f.target.id)
        }
    )
})
