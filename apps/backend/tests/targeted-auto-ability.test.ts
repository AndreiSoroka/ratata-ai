import {
    type AttackAbilityId,
    type CharacterAutoAction,
    isArrowAbility,
} from '@my-game-ratata/contracts'
import { describe, expect, it, vi } from 'vitest'

import {
    parseControlCommand,
    snapshotControl,
} from '../src/game/characterControl'
import { enqueueCharacterRoute } from '../src/game/characterRoute'
import { createItemInstance } from '../src/game/inventory'
import { advanceCharacter } from '../src/game/movement'
import { equipTestBow } from './abilityTestHelpers'
import { autoActionFixture } from './autoActionTestFixture'

const offensiveAbilities: readonly AttackAbilityId[] = [
    'spark',
    'shot',
    'sniper_shot',
    'skeleton_strike',
    'wide_swing',
    'circular_swing',
    'lunge',
    'pommel_strike',
]

function armed(abilityId: AttackAbilityId) {
    const f = autoActionFixture('arcanist')
    f.hostile()
    if (isArrowAbility(abilityId)) {
        equipTestBow(f.actor)
    } else {
        f.actor.equipment.weapon = createItemInstance('simple_sword')
    }
    f.actor.abilities.known.add(abilityId)
    f.actor.facing = 'left'
    const repeat = {
        kind: 'ability',
        abilityId,
        targetId: f.target.id,
    } as const
    return { ...f, repeat, once: { ...repeat, once: true } as const }
}

function simulate(
    f: ReturnType<typeof armed>,
    until: number,
    done: () => boolean
): void {
    for (let now = 1000; now <= until && !done(); now += 25) {
        f.tick(now)
        advanceCharacter({
            character: f.actor,
            navigation: f.context.navigation,
            now,
            deltaMs: 25,
        })
        f.resolveHit(now)
    }
}

describe.each([false, true])('selected abilities with once %s', (once) => {
    it.each(offensiveAbilities)(
        'approaches a visible target behind and off-axis before starting %s',
        (id) => {
            const f = armed(id)
            f.target.position = { x: 275, y: 145 }
            const mana = f.actor.mana
            const energy = f.actor.energy
            expect(f.enable(once ? f.once : f.repeat)).toBe(true)
            f.tick(1000)
            expect(snapshotControl(f.actor).waiting).toBe('range')
            expect(f.actor.hasPath()).toBe(true)
            expect(f.actor.mana).toBe(mana)
            expect(f.actor.energy).toBe(energy)
            expect(f.events).toEqual([])

            simulate(f, 5000, () =>
                f.events.some((event) => event.kind === 'damage')
            )
            const attacks = f.events.filter(
                ({ kind, phase }) => kind === 'attack' && phase !== 'completed'
            )
            expect(attacks).toHaveLength(1)
            expect(attacks[0]).toMatchObject({
                abilityId: id,
                targetId: f.target.id,
            })
            expect(f.events).toContainEqual(
                expect.objectContaining({
                    kind: 'damage',
                    targetId: f.target.id,
                })
            )
            expect(f.actor.position.x).toBeGreaterThan(100)
            expect(snapshotControl(f.actor).mode).toBe(once ? 'none' : 'action')
        }
    )
})

it('starts selected Moving Quick Shot immediately and preserves the walking route', () => {
    const f = armed('shot')
    f.actor.progression.constellations.opened.add('arrow.moving_shot')
    f.actor.movement.mode = 'walking'
    const route = enqueueCharacterRoute(
        f.actor,
        { x: 150, y: 100 },
        false,
        f.context.navigation,
        1000
    )
    expect(route.accepted).toBe(true)
    expect(f.enable(f.once)).toBe(true)
    expect(f.actor.pendingAttack?.arrow?.mobile).toBe(true)
    expect(f.actor.hasPath()).toBe(true)
    expect(snapshotControl(f.actor).mode).toBe('route')
    expect(f.events).toContainEqual(
        expect.objectContaining({
            kind: 'attack',
            abilityId: 'shot',
            targetId: f.target.id,
        })
    )
})

it('upgrades a queued single action to a repeat without casting twice at arrival', () => {
    const f = armed('spark')
    f.target.position = { x: 195, y: 126 }
    expect(f.enable(f.once)).toBe(true)
    f.tick(1000)
    expect(snapshotControl(f.actor).action).toEqual(f.once)
    expect(f.enable(f.repeat, 1050)).toBe(true)
    expect(snapshotControl(f.actor).action).toEqual(f.repeat)
    simulate(f, 3500, () => f.events.some(({ kind }) => kind === 'attack'))
    expect(f.events.filter(({ kind }) => kind === 'attack')).toHaveLength(1)
    expect(snapshotControl(f.actor).action).toEqual(f.repeat)
})

it('waits for a due selected shot before starting the next one', () => {
    const f = armed('shot')
    expect(f.enable(f.once)).toBe(true)
    const paid = f.actor.pendingAttack
    expect(paid).toBeDefined()
    expect(f.enable(f.repeat, 1050)).toBe(true)
    const due = f.actor.abilities.availableAt.shot
    expect(due).toBeTypeOf('number')
    if (due === undefined) {
        throw new Error('Expected the shot to spend its cooldown')
    }
    f.tick(due)
    expect(snapshotControl(f.actor).waiting).toBe('action')
    expect(f.actor.pendingAttack).toBe(paid)
    expect(f.events.filter(({ kind }) => kind === 'attack')).toHaveLength(1)
    f.resolveHit(due)
    f.tick(due + 25)
    expect(
        f.events.filter(
            ({ kind, phase }) => kind === 'attack' && phase === 'started'
        )
    ).toHaveLength(2)
    expect(f.actor.pendingAttack?.actionId).not.toBe(paid?.actionId)
})

it.each([
    ['mana', 'combat.lowSpellMana'],
    ['energy', 'combat.lowAbilityEnergy'],
] as const)(
    'cancels a single cast for missing %s only after checking reach',
    (resource, textKey) => {
        const f = armed('spark')
        f.actor[resource] = 0
        f.target.position = { x: 200, y: 100 }
        expect(f.enable(f.once)).toBe(true)
        f.tick(1000)
        expect(snapshotControl(f.actor).waiting).toBe('range')
        f.target.position.x = 150
        f.tick(1025)
        expect(snapshotControl(f.actor).mode).toBe('none')
        expect(f.actor.hasPath()).toBe(false)
        expect(f.events).toMatchObject([
            {
                kind: 'notice',
                textMessage: {
                    key: `authored.${textKey}`,
                    params: {
                        requestedAbilityId: 'spark',
                        requestedTargetId: f.target.id,
                        requestedOnce: 1,
                    },
                },
            },
        ])
    }
)

it.each([false, true])(
    'ends an unreachable pinned action with once %s',
    (once) => {
        const f = armed('spark')
        f.target.position = { x: 200, y: 130 }
        vi.spyOn(f.context.navigation, 'findPathWorld').mockReturnValue([])
        expect(f.enable(once ? f.once : f.repeat)).toBe(true)
        expect(f.tick(1000)).toBe(false)
        expect(snapshotControl(f.actor).mode).toBe('none')
        expect(f.actor.hasPath()).toBe(false)
        expect(f.events).toMatchObject([
            {
                kind: 'notice',
                textMessage: {
                    key: 'authored.combat.actionTargetUnavailable',
                    params: {
                        requestedAbilityId: 'spark',
                        requestedTargetId: f.target.id,
                        ...(once ? { requestedOnce: 1 } : {}),
                    },
                },
            },
        ])
    }
)

it('ends an unreachable ordinary melee repeat', () => {
    const f = autoActionFixture()
    f.hostile()
    f.target.position.x = 200
    vi.spyOn(f.context.navigation, 'findPathWorld').mockReturnValue([])
    expect(f.enable({ kind: 'attack', targetId: f.target.id })).toBe(true)
    expect(f.tick(1000)).toBe(false)
    expect(snapshotControl(f.actor).mode).toBe('none')
    expect(f.events).toMatchObject([
        {
            kind: 'notice',
            textMessage: { params: { requestedTargetId: f.target.id } },
        },
    ])
})

it('ends a successful repeat silently when its chosen enemy dies', () => {
    const f = armed('spark')
    f.target.hp = 1
    expect(f.enable(f.repeat)).toBe(true)
    f.tick(1000)
    f.resolveHit(2200)
    expect(f.target.alive).toBe(false)
    expect(f.tick(2225)).toBe(false)
    expect(snapshotControl(f.actor).mode).toBe('none')
    expect(f.events.some(({ kind }) => kind === 'notice')).toBe(false)
})

it('approaches until the real Pommel Strike footprint can reach', () => {
    const f = armed('pommel_strike')
    f.target.position.x = 118
    expect(f.enable(f.once)).toBe(true)
    f.tick(1000)
    expect(snapshotControl(f.actor).waiting).toBe('range')
    expect(f.events).toEqual([])
    simulate(f, 1500, () => f.events.some(({ kind }) => kind === 'damage'))
    expect(f.events).toContainEqual(
        expect.objectContaining({ kind: 'damage', targetId: f.target.id })
    )
})

it('caps a selected lunge at a nearby target, retaining actual contact checks', () => {
    const f = armed('lunge')
    expect(f.enable(f.once)).toBe(true)
    simulate(f, 1300, () => f.events.some(({ kind }) => kind === 'damage'))
    expect(f.actor.position.x).toBeLessThanOrEqual(f.target.position.x)
    expect(f.events).toContainEqual(
        expect.objectContaining({ kind: 'damage', targetId: f.target.id })
    )
})

it('parses only an offensive once ability with one supported explicit target', () => {
    const target = { kind: 'grave', id: 'grave-1' } as const
    const actions: CharacterAutoAction[] = [
        { kind: 'ability', abilityId: 'spark', target, once: true },
        {
            kind: 'ability',
            abilityId: 'sniper_shot',
            targetId: 'enemy',
            once: true,
        },
        { kind: 'ability', abilityId: 'shot' },
    ]
    for (const action of actions) {
        const command = { type: 'auto_action', action }
        expect(parseControlCommand(command)).toEqual(command)
    }
    for (const action of [
        { abilityId: 'spark', once: true },
        { abilityId: 'spark', target, targetId: 'enemy', once: true },
        { abilityId: 'spark', targetId: 'enemy', once: false },
        { abilityId: 'sniper_shot', target, once: true },
        { abilityId: 'barrier', targetId: 'enemy', once: true },
    ]) {
        expect(
            parseControlCommand({
                type: 'auto_action',
                action: { ...action, kind: 'ability' },
            })
        ).toBeUndefined()
    }
})
