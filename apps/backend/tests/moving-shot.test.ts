import { expect, it } from 'vitest'

import {
    attemptAbilityAttack,
    resolvePendingAttackHit,
} from '../src/game/combat'
import { combatMovementTime } from '../src/game/combatMovement'
import { resolveConstellationCardEffectRows } from '../src/game/constellationCardEffects'
import { advanceCharacter } from '../src/game/movement'
import { equipTestBow } from './abilityTestHelpers'
import { bladeDuel } from './bladeCombatFixture'
import { pursuitFixture } from './pursuitTestHelpers'

it.each(['manual', 'path'])(
    'slows only the 200 ms draw and multiplies the overlapping step bonus on a late %s tick',
    (mode) => {
        const { actor, navigation, at } = bladeDuel('ranger')
        actor.progression.constellations.opened.add('arrow.moving_shot')
        if (mode === 'manual') {
            actor.setMoveInput({ x: 1, y: 0 }, 975)
        } else {
            actor.setPath([{ x: 180, y: 100 }])
        }
        actor.combat.arrowStep = { until: 1050, multiplier: 1.1 }
        expect(attemptAbilityAttack(at(1000), 'shot')).toHaveLength(1)
        const walk = (now: number, deltaMs: number) =>
            advanceCharacter({ character: actor, navigation, now, deltaMs })
        walk(1225, 250)
        // 25 ms before the draw, 50 boosted and 150 ordinary during it, 25 after.
        const seconds = (0.025 + 0.05 * 0.4) * 1.1 + 0.15 * 0.4 + 0.025
        expect(actor.position.x).toBeCloseTo(100 + 90 * seconds)
        expect(actor.combat.arrowStep).toBeUndefined()
        expect(resolvePendingAttackHit(at(1225))[0]?.phase).toBe('completed')
        const releasedAt = actor.position.x
        walk(1275, 50)
        expect(actor.position.x - releasedAt).toBeCloseTo(4.5)
    }
)

it.each([0, 1, 2])(
    'lets a skeleton close in on repeated shots even with %i step upgrades, then lose ground during a pause',
    (upgrades) => {
        const f = pursuitFixture()
        const { actor: skeleton, target: archer, characters, room, now } = f
        skeleton.position.x = 104
        archer.position.x = 168
        archer.abilities.known.add('shot')
        equipTestBow(archer)
        const { opened } = archer.progression.constellations
        opened.add('arrow.moving_shot')
        for (let i = 1; i <= upgrades; i++) {
            opened.add('arrow.moving_speed' + String(i))
        }
        archer.setMoveInput({ x: 1, y: 0 })
        const gap = () => archer.position.x - skeleton.position.x
        const cycle = () => {
            for (let elapsed = 0; elapsed < 550; elapsed += 50) {
                f.step()
            }
        }
        for (let shot = 0; shot < 3; shot++) {
            const before = gap()
            const start = attemptAbilityAttack(
                {
                    actor: archer,
                    targets: characters,
                    targetId: skeleton.id,
                    tileSize: 16,
                    now: now(),
                    navigation: room.navigationFor(archer),
                    respawnDelayMsFor: () => 15_000,
                },
                'shot'
            )
            expect(start[0]?.phase).toBe('started')
            cycle()
            expect(gap()).toBeLessThan(before)
            if (upgrades > 0) {
                expect(archer.combat.arrowStep?.multiplier).toBeCloseTo(
                    1 + upgrades * 0.05
                )
            }
        }
        expect(
            f.events.filter((event) => event.kind === 'damage')
        ).toHaveLength(3)
        const before = gap()
        cycle()
        expect(gap()).toBeGreaterThan(before)
        expect(f.events.some((event) => event.kind === 'dash')).toBe(false)
    }
)

it('describes the learned walking speed on the star and the Quick shot card in both languages', () => {
    const learned = new Set(['arrow.root', 'arrow.moving_shot'])
    const rows = resolveConstellationCardEffectRows(
        'arrow.moving_shot',
        learned
    )
    expect(rows?.[0]?.[0]).toContain('40%')
    expect(rows?.[0]?.[1]).toContain('40%')
    expect(
        resolveConstellationCardEffectRows('arrow.root', learned)
    ).toContainEqual(rows?.[0])
})

it('multiplies a concurrent slow only where it overlaps the draw', () => {
    const { actor, at } = bladeDuel('ranger')
    actor.progression.constellations.opened.add('arrow.moving_shot')
    expect(attemptAbilityAttack(at(1000), 'shot')).toHaveLength(1)
    actor.combat.slowMovementUntil = 1250
    actor.combat.movementFraction = 0.5
    expect(combatMovementTime(actor, 1100, 100)).toBeCloseTo(20)
    expect(combatMovementTime(actor, 1300, 300)).toBeCloseTo(40 + 25 + 50)
    expect(combatMovementTime(actor, 1300, 50)).toBe(50)
})
