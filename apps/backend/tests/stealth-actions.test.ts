import { describe, expect, it } from 'vitest'

import { handleAbilityCommand } from '../src/game/abilityCommands'
import { applyAgentDecision } from '../src/game/agentDecisions'
import {
    attemptAbilityAttack,
    attemptAttack,
    resolvePendingAttackHit,
} from '../src/game/combat'
import { cancelSniperAimForMovement } from '../src/game/combatArchery'
import { resolveCounterAttack } from '../src/game/combatCounter'
import { advanceCharacter } from '../src/game/movement'
import { handleMovementCommand } from '../src/game/movementActions'
import { setDeclaredHostility } from '../src/game/personalHostility'
import { beginPrayerCast } from '../src/game/prayerCastStart'
import { abilityContext, abilityHero } from './abilityTestHelpers'
import { bladeDuel } from './bladeCombatFixture'
import { theftFixture } from './theftFixtures'

const sneak = { type: 'movement_mode', mode: 'sneaking' } as const

describe('noise at the irreversible phase', () => {
    it.each([
        ['shot', 200],
        ['sniper_shot', 700],
    ] as const)('reveals a missed %s only on release', (abilityId, delay) => {
        const { actor, at } = bladeDuel('ranger')
        actor.movement.mode = 'sneaking'
        actor.abilities.known.add(abilityId)
        const aim = (now: number) => ({
            ...at(now),
            targets: [actor],
            targetId: undefined,
        })
        expect(attemptAbilityAttack(aim(1000), abilityId)[0]?.phase).toBe(
            'started'
        )
        expect(resolvePendingAttackHit(aim(999 + delay))).toEqual([])
        expect(actor.movement.mode).toBe('sneaking')
        const events = resolvePendingAttackHit(aim(1000 + delay))
        expect(events[0]?.projectile).toBeDefined()
        expect(events.some((e) => e.kind === 'damage')).toBe(false)
        expect(actor.movement.mode).toBe('walking')
        expect(resolvePendingAttackHit(aim(3000))).toEqual([])
        expect(actor.movement.mode).toBe('walking')
    })
    it('keeps stealth when movement cancels a sniper aim', () => {
        const { actor, at } = bladeDuel('ranger')
        actor.abilities.known.add('sniper_shot')
        actor.movement.mode = 'sneaking'
        expect(attemptAbilityAttack(at(1000), 'sniper_shot')[0]?.phase).toBe(
            'started'
        )
        expect(
            cancelSniperAimForMovement(actor, { x: 1, y: 0 }, 1699)[0]?.phase
        ).toBe('interrupted')
        expect(resolvePendingAttackHit(at(1700))).toEqual([])
        expect(actor.movement.mode).toBe('sneaking')
    })
    it('checks protection anew on each release, including a loss during the draw', () => {
        const { actor, at } = bladeDuel('ranger')
        actor.movement.mode = 'sneaking'
        const { opened, dormant } = actor.progression.constellations
        for (const now of [1000, 1550, 2100]) {
            expect(attemptAbilityAttack(at(now), 'shot')[0]?.phase).toBe(
                'started'
            )
            opened.add('shadow.weapon')
            if (now === 2100) {
                dormant.add('shadow.weapon')
            }
            expect(
                resolvePendingAttackHit(at(now + 200))[0]?.projectile
            ).toBeDefined()
            expect(actor.movement.mode).toBe(
                now === 2100 ? 'walking' : 'sneaking'
            )
        }
    })
    it.each([false, true])(
        'handles swings, counterattacks and offensive magic separately (protected %s)',
        (protectedAction) => {
            for (const action of ['melee', 'counter', 'spark'] as const) {
                const { actor, attack, target } = bladeDuel(
                    action === 'spark' ? 'arcanist' : 'cleric'
                )
                actor.movement.mode = 'sneaking'
                const { opened } = actor.progression.constellations
                opened.add('blade.counterattack')
                opened.add('shadow.prayer')
                if (protectedAction) {
                    opened.add(
                        action === 'spark' ? 'shadow.magic' : 'shadow.weapon'
                    )
                }
                const events =
                    action === 'counter'
                        ? resolveCounterAttack(attack, actor, target)
                        : action === 'melee'
                          ? attemptAttack(attack)
                          : attemptAbilityAttack(attack, 'spark')
                expect(events[0]?.kind).toBe('attack')
                expect(actor.movement.mode).toBe(
                    protectedAction ? 'sneaking' : 'walking'
                )
            }
        }
    )
})

describe('other noisy actions', () => {
    it.each([false, true])(
        'reveals only accepted prayer starts and respects the walking prayer star (%s)',
        (protectedAction) => {
            const actor = abilityHero()
            actor.movement.mode = 'sneaking'
            const context = abilityContext([actor])
            const intent = { mode: 'restore', targetId: actor.id } as const
            actor.abilities.known.delete('pray_road')
            expect(
                beginPrayerCast(actor, intent, context, 'pray_road')[0]?.kind
            ).toBe('notice')
            expect(actor.movement.mode).toBe('sneaking')
            actor.energy = 5
            actor.abilities.known.add('pray_road')
            const { opened } = actor.progression.constellations
            opened.add('prayer_road.walk')
            opened.add('shadow.magic')
            if (protectedAction) {
                opened.add('shadow.prayer')
            }
            expect(
                beginPrayerCast(actor, intent, context, 'pray_road')[0]?.phase
            ).toBe('started')
            handleMovementCommand(actor, sneak, 1001, context)
            expect(actor.abilities.casting).toMatchObject({
                walkWhileCasting: true,
            })
            expect(actor.movement.mode).toBe(
                protectedAction ? 'sneaking' : 'walking'
            )
            actor.setMoveInput({ x: 1, y: 0 })
            advanceCharacter({
                character: actor,
                navigation: context.navigation,
                now: 1100,
                deltaMs: 100,
            })
            expect(actor.position.x).toBeGreaterThan(100)
            if (protectedAction) {
                expect(actor.position.x).toBeLessThan(109)
            }
        }
    )
    it('reveals even a trained mage using a defensive barrier and a trained thief when caught', () => {
        const actor = abilityHero('arcanist')
        actor.abilities.known.add('barrier')
        actor.progression.constellations.opened.add('shadow.magic')
        actor.movement.mode = 'sneaking'
        expect(
            handleAbilityCommand(
                actor,
                { type: 'use_ability', abilityId: 'barrier' },
                abilityContext([actor])
            )[0]?.kind
        ).toBe('status')
        expect(actor.movement.mode).toBe('walking')
        for (const [rolls, expected] of [
            [[0], 'walking'],
            [[0.99, 0.99], 'sneaking'],
            [[0.99, 0], 'sneaking'],
        ] as const) {
            const f = theftFixture()
            f.attempt([...rolls])
            expect(f.actor.movement.mode).toBe(expected)
        }
    })
})

describe('return to stealth', () => {
    it('requires an authoritative scene and checks each hostile observer, including a declared enemy', () => {
        const actor = abilityHero()
        const foe = abilityHero()
        const other = abilityHero()
        const scene = abilityContext([actor, other, foe])
        setDeclaredHostility(foe, actor, true)
        handleMovementCommand(actor, sneak, 1000, scene)
        expect(actor.movement.mode).toBe('walking')
        foe.tags.add('offline')
        handleMovementCommand(actor, sneak, 1001)
        expect(actor.movement.mode).toBe('walking')
        handleMovementCommand(actor, sneak, 1001, scene)
        expect(actor.movement.mode).toBe('sneaking')
    })
    it('requires a new command after the action, without waiting out the cooldown', () => {
        const actor = abilityHero()
        actor.movement.mode = 'sneaking'
        const context = abilityContext([actor])
        expect(
            handleAbilityCommand(
                actor,
                {
                    type: 'use_ability',
                    abilityId: 'pray',
                    intent: { mode: 'devotion' },
                },
                context
            )[0]?.kind
        ).toBe('cast')
        handleMovementCommand(actor, sneak, 1399, context)
        expect(actor.movement.mode).toBe('walking')
        handleMovementCommand(actor, sneak, 1400, context)
        expect(actor.movement.mode).toBe('sneaking')
        expect(
            handleMovementCommand(actor, { type: 'dash' }, 1500)[0]?.kind
        ).toBe('dash')
        handleMovementCommand(actor, sneak, 1501, context)
        expect(actor.movement.mode).toBe('walking')
    })
    it('blocks entry in enemy sight for a player and an agent, then accepts it behind cover', () => {
        const { actor, target, navigation } = bladeDuel('ranger', 'scripted')
        target.position = { x: 212, y: 100 }
        const other = abilityHero()
        const scene = { characters: [actor, other, target], navigation }
        const world = {
            charactersFor: () => scene.characters,
            navigationFor: () => navigation,
            getCharacter: () => target,
            findVisibleTarget: () => undefined,
            requestAttack: () => undefined,
        }
        handleMovementCommand(actor, sneak, 1000, scene)
        expect(actor.movement.mode).toBe('walking')
        expect(applyAgentDecision(actor, sneak, world, 1000).accepted).toBe(
            false
        )
        navigation.grid.solid[6 * 32 + 9] = true
        expect(actor.movement.mode).toBe('walking')
        expect(applyAgentDecision(actor, sneak, world, 1001).accepted).toBe(
            true
        )
        expect(actor.movement.mode).toBe('sneaking')
        navigation.grid.solid[6 * 32 + 9] = false
        handleMovementCommand(actor, sneak, 1002, scene)
        expect(actor.movement.mode).toBe('sneaking')
        handleMovementCommand(actor, { ...sneak, mode: 'walking' }, 1003, scene)
        target.position.x++
        handleMovementCommand(actor, sneak, 1004, scene)
        expect(actor.movement.mode).toBe('sneaking')
    })
})
