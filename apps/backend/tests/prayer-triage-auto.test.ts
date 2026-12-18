import { describe, expect, it } from 'vitest'

import { parseAbilityCommand } from '../src/game/abilityCommands'
import {
    parseControlCommand,
    setCharacterControl,
    snapshotControl,
} from '../src/game/characterControl'
import { resolvePriorityPrayer } from '../src/game/prayerSelection'
import { abilityHero } from './abilityTestHelpers'
import { autoActionFixture } from './autoActionTestFixture'
import { gravePrayerFixture } from './gravePrayerTestHelpers'

const triage = {
    kind: 'prayer',
    abilityId: 'pray',
    targeting: { mode: 'triage' },
} as const

function finishCast(fixture: ReturnType<typeof autoActionFixture>): number {
    const cast = fixture.actor.abilities.casting
    if (cast?.mode !== 'prayer' && cast?.mode !== 'purify_grave') {
        throw new Error('Expected a prayer channel')
    }
    fixture.completePrayer(cast.completesAt)
    return cast.completesAt + 1
}

describe('adaptive Mother prayer control', () => {
    it('revives, heals, punishes, waits and resumes through the same active slot', () => {
        const f = autoActionFixture()
        const other = abilityHero('vanguard')
        const fourth = abilityHero('vanguard')
        const undead = abilityHero('vanguard', 'undead')
        undead.position.x = 160
        undead.hp = 1
        f.characters.push(other, fourth, undead)
        const party = new Set([f.actor.id, f.target.id, other.id, fourth.id])
        f.context.sameParty = (first, second) =>
            party.has(first) && party.has(second)
        f.target.applyDamage(f.target.hp, 100)
        other.hp -= 1
        f.actor.progression.constellations.opened.add('prayer.harm')

        expect(f.enable(triage)).toBe(true)
        f.tick(1000)
        expect(f.actor.abilities.casting).toMatchObject({
            intent: { mode: 'revive', targetId: f.target.id },
        })
        let now = finishCast(f)
        expect(f.target.alive).toBe(true)

        // Use a small remaining wound on each survivor to exercise two complete heals.
        f.target.hp = f.target.maxHp - 1
        for (const target of [other, f.target]) {
            f.tick(now)
            expect(f.actor.abilities.casting).toMatchObject({
                intent: { mode: 'restore', targetId: target.id },
            })
            now = finishCast(f)
        }
        expect(other.hp).toBe(other.maxHp)
        expect(f.target.hp).toBe(f.target.maxHp)

        undead.position.x = 105
        f.tick(now)
        expect(f.actor.abilities.casting).toMatchObject({
            intent: { mode: 'harm' },
        })
        now = finishCast(f)
        expect(undead.alive).toBe(false)

        const spentMana = f.actor.mana
        f.tick(now)
        f.tick(now + 1000)
        expect(snapshotControl(f.actor)).toMatchObject({
            mode: 'action',
            waiting: 'target',
            action: triage,
        })
        expect(f.actor.abilities.casting).toBeNull()
        expect(f.actor.mana).toBe(spentMana)

        fourth.hp -= 1
        f.tick(now + 1001)
        expect(f.actor.abilities.casting).toMatchObject({
            intent: { mode: 'restore', targetId: fourth.id },
        })
    })

    it('updates the next cast while a channel is active and waits for mana afterwards', () => {
        const f = autoActionFixture()
        f.actor.hp -= 1
        f.target.hp -= 1
        f.actor.mana = 5
        expect(
            f.enable({
                ...triage,
                targeting: { mode: 'triage', preferredTargetId: f.target.id },
            })
        ).toBe(true)
        f.tick(1000)
        setCharacterControl(
            f.actor,
            { type: 'set_prayer_focus', targetId: f.actor.id },
            f.world,
            1001
        )
        expect(f.actor.abilities.casting).toMatchObject({
            intent: { mode: 'restore', targetId: f.target.id },
        })
        const now = finishCast(f)
        f.tick(now)
        expect(snapshotControl(f.actor).waiting).toBe('resources')
        f.actor.mana = 5
        f.tick(now + 1)
        expect(f.actor.abilities.casting).toMatchObject({
            intent: { mode: 'restore', targetId: f.actor.id },
        })
        setCharacterControl(
            f.actor,
            { type: 'cancel_control' },
            f.world,
            now + 2
        )
        setCharacterControl(
            f.actor,
            { type: 'set_prayer_focus', targetId: f.target.id },
            f.world,
            now + 3
        )
        expect(snapshotControl(f.actor)).toEqual({
            mode: 'none',
            targetId: null,
        })
    })
})

it.each([
    ['pray_road', 'energy', 'humanoid'],
    ['pray_lantern', 'mana', 'humanoid'],
    ['pray_grave', 'hp', 'undead'],
] as const)(
    'waits and reselects for %s without changing an active channel',
    (abilityId, resource, creature) => {
        const f = autoActionFixture()
        const near = abilityHero('cleric', creature)
        const next = abilityHero('cleric', creature)
        near.position.x += 8
        next.position.x += 16
        f.characters.push(next, near)
        f.actor.abilities.known.add(abilityId)
        f.hostile()
        expect(
            f.enable({
                kind: 'prayer',
                abilityId,
                targeting: { mode: 'triage', preferredTargetId: f.target.id },
            })
        ).toBe(true)
        f.tick(1000)
        expect(snapshotControl(f.actor).waiting).toBe('target')
        expect(f.actor.abilities.casting).toBeNull()
        near[resource] -= 2
        next[resource] -= 2
        f.tick(1001)
        expect(f.actor.abilities.casting).toMatchObject({
            intent: { mode: 'restore', targetId: near.id },
        })
        setCharacterControl(
            f.actor,
            { type: 'set_prayer_focus', targetId: next.id },
            f.world,
            1002
        )
        expect(f.actor.abilities.casting).toMatchObject({
            intent: { mode: 'restore', targetId: near.id },
        })
        f.tick(finishCast(f))
        expect(f.actor.abilities.casting).toMatchObject({
            intent: { mode: 'restore', targetId: next.id },
        })
    }
)

it('applies a grave focus to the next cast and resumes helping when the grave is purified', () => {
    const f = autoActionFixture()
    const grave = {
        id: 'grave-behind',
        locationId: f.actor.locationId,
        position: { x: 84, y: 100 },
    }
    const graves = gravePrayerFixture()
    graves.service.register(grave, [], 1000, 30_000)
    const graveContext = graves.context(1000)
    if (graveContext.graves === undefined) {
        throw new Error('Expected grave rules')
    }
    f.context.graves = graveContext.graves
    f.actor.facing = 'right'
    f.target.hp -= 1
    f.actor.hp -= 1
    const preference = { kind: 'grave', id: grave.id } as const
    expect(
        f.enable({
            ...triage,
            targeting: { mode: 'triage', preferredTargetId: f.target.id },
        })
    ).toBe(true)
    f.tick(1000)
    setCharacterControl(
        f.actor,
        { type: 'set_prayer_focus', target: preference },
        f.world,
        1001
    )
    expect(f.actor.abilities.casting).toMatchObject({
        intent: { mode: 'restore', targetId: f.target.id },
    })
    let now = finishCast(f)
    f.tick(now)
    expect(f.actor.abilities.casting).toMatchObject({
        intent: { mode: 'purify_grave', target: preference },
    })
    now = finishCast(f)
    expect(f.events).toContainEqual(
        expect.objectContaining({
            kind: 'grave_purification_progress',
            target: preference,
        })
    )
    graves.service.purify(grave.id, now)
    f.tick(now)
    expect(f.actor.abilities.casting).toMatchObject({
        intent: { mode: 'restore', targetId: f.actor.id },
    })
})

it('repeats at full energy only with an active hunger star and enough mana', () => {
    const f = autoActionFixture()
    f.actor.abilities.known.add('pray_road')
    const stars = f.actor.progression.constellations
    stars.opened.add('prayer_road.satiety')
    stars.dormant.add('prayer_road.satiety')
    expect(f.enable({ ...triage, abilityId: 'pray_road' })).toBe(true)
    f.tick(1000)
    expect(snapshotControl(f.actor).waiting).toBe('target')
    stars.dormant.clear()
    f.actor.mana = 10
    f.tick(1001)
    expect(f.actor.mana).toBe(5)
    expect(f.actor.abilities.casting).toMatchObject({
        road: { satietyProtection: 'self' },
    })
    f.tick(finishCast(f))
    expect(f.actor.mana).toBe(0)
    f.tick(finishCast(f))
    expect(f.actor.abilities.casting).toBeNull()
    expect(f.actor.mana).toBe(0)
})

it('resumes the Road Song for a Bard-range ally who is outside the closing gift range', () => {
    const f = autoActionFixture()
    f.actor.abilities.known.add('pray_road')
    f.target.position.x = f.actor.position.x + 60
    f.target.energy -= 0.5
    expect(f.enable({ ...triage, abilityId: 'pray_road' })).toBe(true)
    f.tick(1000)
    expect(snapshotControl(f.actor).waiting).toBe('target')
    f.actor.progression.constellations.opened.add('prayer_road.bard')
    f.tick(1001)
    expect(f.actor.abilities.casting).toMatchObject({
        intent: { mode: 'restore', targetId: f.actor.id },
        road: { recoveryRadius: 48 * Math.sqrt(2) },
    })
})

it('gives Ash a focused Brand target, otherwise prioritizing revival over nearby healing', () => {
    const f = autoActionFixture()
    f.actor.abilities.known.add('pray_grave')
    f.actor.progression.masteries.prayer_grave.level = 5
    f.actor.progression.constellations.opened.add('prayer_grave.brand')
    const wounded = abilityHero('vanguard', 'undead')
    const fallen = abilityHero('vanguard', 'undead')
    wounded.hp -= 1
    fallen.position.x += 32
    fallen.applyDamage(fallen.hp, 100)
    f.characters.push(wounded, fallen)
    f.hostile()
    expect(
        resolvePriorityPrayer(f.actor, f.context, 'pray_grave', {
            mode: 'triage',
            preferredTargetId: f.target.id,
        })
    ).toEqual({ mode: 'harm', targetId: f.target.id })
    expect(
        resolvePriorityPrayer(
            f.actor,
            f.context,
            'pray_grave',
            triage.targeting
        )
    ).toEqual({
        mode: 'revive',
        targetId: fallen.id,
    })
})

describe('adaptive prayer request validation', () => {
    it('keeps waiting when a repeat for the default prayer is sent with an explicit ability id', () => {
        const f = autoActionFixture()
        const intent = { mode: 'devotion' } as const
        f.actor.combat.readyAt = 1500
        expect(f.enable({ kind: 'prayer', intent })).toBe(true)
        f.tick(1000)
        const control = snapshotControl(f.actor)
        expect(control).toMatchObject({ waiting: 'cooldown' })

        expect(
            f.enable({ intent, abilityId: 'pray', kind: 'prayer' }, 1001)
        ).toBe(true)
        expect(snapshotControl(f.actor)).toEqual(control)
    })

    it('keeps repeat active when the current target leaves mid-channel', () => {
        const f = autoActionFixture()
        f.target.hp -= 1
        f.actor.hp -= 1
        f.enable({
            ...triage,
            targeting: { mode: 'triage', preferredTargetId: f.target.id },
        })
        f.tick(1000)
        f.target.position.x = 200
        f.completePrayer(1001)
        expect(f.events).toContainEqual(
            expect.objectContaining({ kind: 'cast', phase: 'interrupted' })
        )
        expect(f.actor.mana).toBe(35)
        f.tick(1002)
        expect(f.actor.abilities.casting).toMatchObject({
            intent: { mode: 'restore', targetId: f.actor.id },
        })
    })

    it('parses triage for all prayers, with grave preferences only for Mother prayers', () => {
        const command = {
            type: 'use_ability',
            abilityId: 'pray',
            targeting: { mode: 'triage', preferredTargetId: 'ally' },
        }
        expect(parseAbilityCommand(command)).toEqual(command)
        expect(
            parseControlCommand({ type: 'auto_action', action: triage })
        ).toEqual({
            type: 'auto_action',
            action: triage,
        })
        for (const abilityId of ['pray_road', 'pray_lantern', 'pray_grave']) {
            const cast = { ...command, abilityId }
            const repeat = {
                type: 'auto_action',
                action: { ...triage, abilityId },
            }
            expect(parseAbilityCommand(cast)).toEqual(cast)
            expect(parseControlCommand(repeat)).toEqual(repeat)
        }
        expect(
            parseAbilityCommand({ ...command, intent: { mode: 'devotion' } })
        ).toBeUndefined()
        expect(
            parseAbilityCommand({
                ...command,
                targeting: { mode: 'triage', preferredTargetId: '' },
            })
        ).toBeUndefined()
        expect(
            parseControlCommand({ type: 'set_prayer_focus', targetId: '' })
        ).toBeUndefined()
        const grave = { kind: 'grave', id: 'behind' } as const
        const preferredGrave = { mode: 'triage', preferredGrave: grave }
        const focusCommand = { type: 'set_prayer_focus', target: grave }
        expect(
            parseAbilityCommand({ ...command, targeting: preferredGrave })
        ).toMatchObject({
            targeting: preferredGrave,
        })
        expect(parseControlCommand(focusCommand)).toEqual(focusCommand)
        expect(
            parseAbilityCommand({
                ...command,
                abilityId: 'pray_road',
                targeting: preferredGrave,
            })
        ).toBeUndefined()
        expect(
            parseAbilityCommand({
                ...command,
                targeting: { ...preferredGrave, preferredTargetId: 'ally' },
            })
        ).toBeUndefined()
        expect(
            parseControlCommand({ ...focusCommand, targetId: null })
        ).toBeUndefined()
        expect(
            parseControlCommand({
                ...focusCommand,
                target: { ...grave, kind: 'chest' },
            })
        ).toBeUndefined()
    })
})
