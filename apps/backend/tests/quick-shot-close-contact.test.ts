import { describe, expect, it } from 'vitest'

import { GameCharacter } from '../src/game/character'
import { snapshotControl } from '../src/game/characterControl'
import {
    attemptAbilityAttack,
    resolvePendingAttackHit,
} from '../src/game/combat'
import { advanceCharacter } from '../src/game/movement'
import { autoActionFixture } from './autoActionTestFixture'
import { bladeDuel } from './bladeCombatFixture'

function closeShot(dx: number, dy = 0) {
    const { actor, navigation, at } = bladeDuel('ranger')
    const skeleton = new GameCharacter({
        id: 'close-shot-skeleton',
        nickname: 'Skeleton',
        archetype: 'skeleton',
        faction: 'monsters',
        controllerKind: 'mob1',
        spawnPosition: { x: actor.position.x + dx, y: actor.position.y + dy },
    })
    const context = (now: number) => ({
        ...at(now),
        targetId: skeleton.id,
        targets: [actor, skeleton],
    })
    return { actor, skeleton, navigation, context }
}

describe('Quick Shot in close contact', () => {
    it('hits a selected skeleton at a 12 px diagonal and shows the actual contact path', () => {
        const { actor, skeleton, context } = closeShot(12, 12)
        const energy = actor.energy
        const [start] = attemptAbilityAttack(context(1000), 'shot')
        expect(start).toMatchObject({
            kind: 'attack',
            phase: 'started',
            targetId: skeleton.id,
        })
        expect(start?.actionId).toBeTypeOf('string')
        expect(actor.energy).toBe(energy - 10)
        expect(resolvePendingAttackHit(context(1200))).toMatchObject([
            {
                phase: 'completed',
                actionId: start?.actionId,
                projectile: {
                    origin: actor.position,
                    endpoint: skeleton.position,
                },
            },
            {
                kind: 'damage',
                targetId: skeleton.id,
                actionId: start?.actionId,
            },
        ])
        expect(resolvePendingAttackHit(context(1200))).toEqual([])
        expect(actor.energy).toBe(energy - 10)
    })

    it.each([
        { start: 2, end: -2, outcome: 'damage' },
        { start: 5, end: -2, outcome: 'miss' },
        { start: 2, end: -5, outcome: 'miss' },
    ])(
        'requires the selected target to stay within contact distance ($start to $end px)',
        ({ start, end, outcome }) => {
            const { actor, skeleton, context } = closeShot(start)
            expect(attemptAbilityAttack(context(1000), 'shot')[0]?.phase).toBe(
                'started'
            )
            skeleton.position.x = actor.position.x + end
            const [release, hit] = resolvePendingAttackHit(context(1200))
            expect(hit).toMatchObject({ kind: outcome, targetId: skeleton.id })
            if (outcome === 'damage') {
                expect(release?.projectile).toEqual({
                    ammunition: 'wooden_arrow',
                    origin: actor.position,
                    endpoint: actor.position,
                })
            }
        }
    )

    it('keeps the normal facing corridor without a selected target', () => {
        const { actor, context } = closeShot(12, 12)
        actor.facing = 'right'
        const at = (now: number) => ({ ...context(now), targetId: undefined })
        expect(attemptAbilityAttack(at(1000), 'shot')[0]?.phase).toBe('started')
        expect(resolvePendingAttackHit(at(1200))).toMatchObject([
            {
                phase: 'completed',
                projectile: { endpoint: { x: 164, y: 100 } },
            },
            { kind: 'miss' },
        ])
    })

    it('keeps the diagonal bonus within one cell of the shooter along each axis', () => {
        const { actor, context } = closeShot(17, 17)
        const energy = actor.energy
        expect(attemptAbilityAttack(context(1000), 'shot')).toEqual([])
        expect(actor.energy).toBe(energy)
    })

    it.each([true, false])(
        'checks the wall at start and release (blocks start: %s)',
        (blocksStart) => {
            const { actor, skeleton, navigation, context } = closeShot(12, 12)
            actor.position.x += 6
            skeleton.position.x += 6
            const { x, y } = navigation.worldToTile({
                x: skeleton.position.x,
                y: actor.position.y,
            })
            const tileIndex = y * navigation.grid.width + x
            navigation.grid.solid[tileIndex] = blocksStart

            const energy = actor.energy
            const start = attemptAbilityAttack(context(1000), 'shot')
            if (blocksStart) {
                expect(start).toEqual([])
                expect(actor.energy).toBe(energy)
                return
            }
            expect(start[0]?.phase).toBe('started')
            navigation.grid.solid[tileIndex] = true
            const events = resolvePendingAttackHit(context(1200))
            expect(events).toMatchObject([
                { phase: 'completed', actionId: start[0]?.actionId },
                { kind: 'miss', targetId: skeleton.id },
            ])
            expect(events[0]?.projectile?.endpoint.x).toBeLessThan(112)
        }
    )
})

describe('Targeted Quick Shot movement', () => {
    it('retains the selected close reach when recomputing a moving shot from its release origin', () => {
        const { actor, skeleton, navigation, context } = closeShot(12, 12)
        actor.progression.constellations.opened.add('arrow.moving_shot')
        actor.setMoveInput({ x: -1, y: 0 })
        const [start] = attemptAbilityAttack(context(1000), 'shot')
        expect(start?.phase).toBe('started')
        advanceCharacter({
            character: actor,
            navigation,
            now: 1030,
            deltaMs: 30,
        })
        expect(actor.facing).toBe('left')
        expect(actor.position.x).toBeLessThan(100)
        expect(resolvePendingAttackHit(context(1200))).toMatchObject([
            {
                phase: 'completed',
                projectile: {
                    origin: actor.position,
                    endpoint: skeleton.position,
                },
            },
            { kind: 'damage', targetId: skeleton.id },
        ])
    })

    it('starts auto-repeat at a close diagonal without taking an approach step', () => {
        const f = autoActionFixture('ranger')
        f.target.position = { x: 112, y: 112 }
        f.target.config.combat.dodgeChance = 0
        f.hostile()
        expect(
            f.enable({
                kind: 'ability',
                abilityId: 'shot',
                targetId: f.target.id,
            })
        ).toBe(true)
        f.tick(1000)
        expect(f.actor.hasPath()).toBe(false)
        expect(snapshotControl(f.actor).waiting).toBeNull()
        expect(f.actor.pendingAttack?.targetId).toBe(f.target.id)
        f.resolveHit(1200)
        expect(f.events).toContainEqual(
            expect.objectContaining({ kind: 'damage', targetId: f.target.id })
        )
    })
})
