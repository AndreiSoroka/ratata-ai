import { ABILITY_DEFINITIONS } from '@my-game-ratata/contracts'
import { describe, expect, it, vi } from 'vitest'

import { characterFixture } from '../testing/characterFixture'
import { channelEnded, combatEffectCues, eventCaption } from './combatEffectPlan'
import { SPARK_COLOR } from './effectGraphics'

vi.mock('excalibur', () => ({ Canvas: class {} }))

it('shows the wolf bite without a weapon slash', () => {
    const wolf = characterFixture('wolf', { archetype: 'wolf', creatureType: 'beast' })
    expect(
        combatEffectCues({ kind: 'attack', actorId: wolf.id, delivery: 'melee_physical' }, wolf)
    ).toEqual([])
})

describe('authoritative combat presentation', () => {
    it('lets the punch animation show an unarmed skeleton attack without a weapon slash', () => {
        const skeleton = characterFixture('skeleton', { archetype: 'skeleton' })
        const swing = { kind: 'attack', actorId: skeleton.id, delivery: 'melee_physical' } as const
        expect(combatEffectCues(swing, skeleton)).toEqual([])
        const armed = {
            ...skeleton,
            equipment: { weapon: { instanceId: 'sword', itemId: 'old_sword' as const } },
        }
        expect(combatEffectCues(swing, armed)[0]).toMatchObject({ kind: 'slash' })
    })

    it('renders learned shot and spark independently of starting class, at their real windup', () => {
        const warrior = characterFixture('warrior', { basicAttackKind: 'melee' })
        const shot = combatEffectCues(
            { kind: 'attack', abilityId: 'shot', actorId: warrior.id, targetId: 'victim' },
            warrior
        )
        expect(shot[0]).toMatchObject({
            kind: 'arrow',
            targetId: 'victim',
            travel: true,
            duration: ABILITY_DEFINITIONS.shot.windupMs,
        })
        const spark = combatEffectCues(
            { kind: 'attack', abilityId: 'spark', actorId: warrior.id, targetId: 'victim' },
            warrior
        )
        expect(spark[0]).toMatchObject({
            kind: 'spark',
            color: SPARK_COLOR,
            duration: ABILITY_DEFINITIONS.spark.windupMs,
        })
    })
    it('shows a holy impact on a confirmed hit and keeps fully absorbed hits on the barrier', () => {
        const actor = characterFixture('priest')
        const smite = { abilityId: 'pray', damageKind: 'holy', targetId: 'victim' } as const
        expect(
            combatEffectCues({ ...smite, kind: 'cast', phase: 'completed' }, actor).map(
                (cue) => cue.kind
            )
        ).toEqual(['devotion'])
        expect(combatEffectCues({ ...smite, kind: 'damage', amount: 0 }, actor)).toEqual([])
        expect(combatEffectCues({ ...smite, kind: 'miss' }, actor)).toEqual([])
        expect(
            combatEffectCues({ ...smite, kind: 'heal', amount: 5 }, actor).map((cue) => cue.kind)
        ).toEqual(['restore'])
        const hit = combatEffectCues({ ...smite, kind: 'damage', amount: 5 }, actor)
        expect(hit.map((cue) => [cue.kind, cue.targetId])).toEqual([
            ['wave', actor.id],
            ['holy_impact', 'victim'],
        ])
        const absorbed = combatEffectCues({ ...smite, kind: 'absorb', amount: 5 }, actor)
        expect(absorbed.map((cue) => [cue.kind, cue.targetId])).toEqual([
            ['barrier', 'victim'],
            ['wave', actor.id],
        ])
    })
    it.each([undefined, 'ally'])(
        'keeps a completed prayer to %s cosmetic and on the caster',
        (targetId) => {
            const actor = characterFixture('priest')
            const event = { kind: 'cast', abilityId: 'pray', phase: 'completed', targetId } as const
            expect(combatEffectCues(event, actor)).toEqual([
                {
                    kind: 'devotion',
                    fromId: actor.id,
                    targetId: actor.id,
                    deity: 'hearth',
                    color: '#f9d37b',
                    duration: 600,
                    count: 4,
                },
            ])
            expect(eventCaption(event)).toBe('Молитва')
        }
    )
    it('keeps channel actor distinct from the body and labels resource and preparation states', () => {
        const actor = characterFixture('priest')
        const [channel] = combatEffectCues(
            { kind: 'cast', abilityId: 'pray', phase: 'started', targetId: 'body' },
            actor
        )
        expect(channel).toMatchObject({
            fromId: actor.id,
            targetId: 'body',
            channel: true,
            duration: 3000,
        })
        expect(eventCaption({ kind: 'heal', text: 'energy', amount: 7 })).toBe('Энергия +7')
        expect(eventCaption({ kind: 'heal', text: 'mana', amount: 8 })).toBe('Мана +8')
        expect(eventCaption({ kind: 'cast', phase: 'started', abilityId: 'skeleton_strike' })).toBe(
            'Костяной удар…'
        )
        expect(eventCaption({ kind: 'cast', phase: 'interrupted' })).toBe('Прервано')
    })
    it('fades a refusal mark only for an authoritative failed prayer notice', () => {
        const actor = characterFixture('priest')
        expect(
            combatEffectCues(
                {
                    kind: 'notice',
                    noticeKind: 'prayer_unanswered',
                    abilityId: 'pray',
                    text: 'Божество не ответило',
                    actorId: actor.id,
                },
                actor
            )[0]
        ).toMatchObject({ kind: 'refused', count: 0, targetId: actor.id })
        expect(
            combatEffectCues(
                { kind: 'notice', abilityId: 'pray', text: 'Обычное уведомление' },
                actor
            )
        ).toEqual([])
    })
})

it('retains the Ash prayer impact treatment', () => {
    expect(
        combatEffectCues(
            {
                kind: 'damage',
                abilityId: 'pray_grave',
                damageKind: 'unholy',
                targetId: 'victim',
                amount: 5,
            },
            characterFixture('ash')
        ).map((cue) => cue.kind)
    ).toEqual(['wave', 'prayer_hit'])
})

it('follows the caster during an Ash rite and renders taming success at the skeleton', () => {
    const actor = characterFixture('savva', {
        abilities: {
            known: ['ash_tame'],
            cooldowns: {},
            casting: null,
            barrier: null,
            ashCasting: {
                abilityId: 'ash_tame',
                targetId: 'skeleton',
                startedAt: 0,
                completesAt: 2000,
            },
        },
    })
    const cast = { kind: 'cast', abilityId: 'ash_tame', targetId: 'skeleton' } as const
    const [cue] = combatEffectCues({ ...cast, phase: 'started' }, actor)
    expect(cue).toMatchObject({
        kind: 'casting',
        deity: 'grave',
        fromId: actor.id,
        targetId: actor.id,
        duration: 2000,
        channel: true,
    })
    expect(channelEnded(cue, () => actor)).toBe(false)
    expect(channelEnded(cue, () => undefined)).toBe(true)
    expect(combatEffectCues({ ...cast, phase: 'interrupted' }, actor)).toEqual([])
    expect(combatEffectCues({ ...cast, phase: 'completed' }, actor)).toMatchObject([
        { kind: 'devotion', deity: 'grave', fromId: 'skeleton', targetId: 'skeleton' },
    ])
    expect(
        combatEffectCues({ kind: 'attack', abilityId: 'ash_exhaustion', delivery: 'magic' }, actor)
    ).toEqual([])
})

it('uses the resolved prayer radius for cosmetic waves without changing their budget', () => {
    const actor = characterFixture('priest', {
        abilities: {
            known: ['pray'],
            cooldowns: {},
            casting: null,
            barrier: null,
            prayer: { radius: 96, durationMs: 2700, manaCost: 5, area: true, harm: true },
        },
    })
    const cues = combatEffectCues({ kind: 'damage', abilityId: 'pray', targetId: 'victim' }, actor)
    expect(cues[0]).toMatchObject({ kind: 'wave', radius: 96, count: 12 })
})

it.each([
    ['pebble', 'pebble'],
    ['wooden_arrow', 'wooden_arrow'],
    ['iron_arrow', 'arrow'],
] as const)('renders the released %s even if the shooter changes gear', (ammunition, kind) => {
    const projectile = { ammunition, origin: { x: 5, y: 1 }, endpoint: { x: 45, y: 1 } }
    const actor = characterFixture('ranger')
    expect(
        combatEffectCues(
            {
                kind: 'attack',
                abilityId: 'shot',
                actorId: actor.id,
                phase: 'completed',
                projectile,
            },
            actor
        )
    ).toMatchObject([{ kind, projectile, travel: true }])
})

it.each(['shot', 'sniper_shot'] as const)(
    'renders %s aim and launch only in their authoritative arrow phases',
    (abilityId) => {
        const actor = characterFixture('ranger')
        const event = {
            kind: 'attack',
            actorId: actor.id,
            actionId: 'aim:1',
            targetId: 'dummy',
        } as const
        const projectile = { origin: { x: 3, y: 5 }, endpoint: { x: 43, y: 45 } }
        const durationMs = ABILITY_DEFINITIONS[abilityId].windupMs - 25
        expect(
            combatEffectCues({ ...event, abilityId, phase: 'started', durationMs }, actor)
        ).toMatchObject([
            { kind: 'aim', aimActionId: 'aim:1', targetId: actor.id, duration: durationMs },
        ])
        expect(combatEffectCues({ ...event, abilityId, phase: 'started' }, actor)).toMatchObject([
            { kind: 'aim', duration: ABILITY_DEFINITIONS[abilityId].windupMs },
        ])
        expect(combatEffectCues({ ...event, abilityId, phase: 'interrupted' }, actor)).toEqual([])
        expect(
            combatEffectCues({ ...event, abilityId, phase: 'completed', projectile }, actor)
        ).toMatchObject([{ kind: 'arrow', projectile, travel: true }])
    }
)
