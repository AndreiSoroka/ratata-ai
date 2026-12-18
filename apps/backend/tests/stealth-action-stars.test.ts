import {
    type ConstellationId,
    masteryTotalExperience,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { constellationWireId } from '../src/game/constellationNodes'
import { hasStar, snapshotConstellations } from '../src/game/constellations'
import { prepareConstellationLayout } from '../src/game/personalConstellationSky'
import {
    awardMasteryExperience,
    debitMasteryExperience,
} from '../src/game/skillProgression'
import { abilityHero } from './abilityTestHelpers'

function fixture() {
    const actor = abilityHero('vanguard')
    const gain = (id: ConstellationId, micros: bigint) =>
        awardMasteryExperience(actor, id, micros, {
            now: 1000,
            random: () => 0,
        })
    const train = (id: ConstellationId, level: number) =>
        gain(id, masteryTotalExperience(level))
    return { actor, gain, train }
}

it.each([
    ['weapon', 'arrow'],
    ['weapon', 'blade'],
    ['magic', 'magic'],
    ['prayer', 'prayer'],
    ['prayer', 'prayer_road'],
    ['prayer', 'prayer_lantern'],
    ['prayer', 'prayer_grave'],
] as const)(
    'guarantees shadow.%s for %s in either order without spending a random opening',
    (profile, path) => {
        for (const first of ['shadow', path]) {
            const { actor, train, gain } = fixture()
            const star = `shadow.${profile}`
            const shadowFirst = first === 'shadow'
            train(shadowFirst ? 'shadow' : path, shadowFirst ? 6 : 4)
            const second = shadowFirst ? path : 'shadow'
            gain(second, masteryTotalExperience(shadowFirst ? 4 : 6) - 1n)
            expect(hasStar(actor, star)).toBe(false)
            gain(second, 1n)
            expect(hasStar(actor, star)).toBe(true)
            const opened = [...actor.progression.constellations.opened].filter(
                (id) => id.startsWith('shadow.')
            )
            expect(opened).toHaveLength(8)
            expect(actor.movement.mode).toBe('walking')

            for (const mastery of [path, 'shadow'] as const) {
                expect(debitMasteryExperience(actor, mastery, 1n, true)).toBe(
                    true
                )
                expect(hasStar(actor, star)).toBe(false)
                expect(actor.progression.constellations.dormant.has(star)).toBe(
                    true
                )
                gain(mastery, 1n)
                expect(hasStar(actor, star)).toBe(true)
                expect(
                    [...actor.progression.constellations.opened].filter((id) =>
                        id.startsWith('shadow.')
                    )
                ).toEqual(opened)
            }
        }
    }
)

it('checks either weapon mastery separately and keeps the effect while one still qualifies', () => {
    const { actor, train, gain } = fixture()
    train('shadow', 6)
    train('arrow', 3)
    train('blade', 3)
    expect(hasStar(actor, 'shadow.weapon')).toBe(false)
    const remaining = masteryTotalExperience(4) - masteryTotalExperience(3)
    gain('arrow', remaining)
    gain('blade', remaining)
    expect(debitMasteryExperience(actor, 'arrow', 1n, true)).toBe(true)
    expect(hasStar(actor, 'shadow.weapon')).toBe(true)
    expect(hasStar(actor, 'shadow.magic')).toBe(false)
    expect(hasStar(actor, 'shadow.prayer')).toBe(false)
})

it('discloses requirements on the frontier and keeps effect text private until both levels qualify', () => {
    const { actor, train } = fixture()
    prepareConstellationLayout(actor)
    const card = () =>
        snapshotConstellations(actor).nodes.find(
            (node) => node.id === constellationWireId('shadow.magic')
        )
    expect(card()).toBeUndefined()
    train('shadow', 6)
    expect(card()).toMatchObject({
        unlocked: false,
        levelLocked: true,
        stealthProfile: 'magic',
        parents: [constellationWireId('shadow.root')],
    })
    expect(card()).not.toHaveProperty('name')
    expect(card()).not.toHaveProperty('description')
    train('magic', 4)
    expect(card()).toMatchObject({
        unlocked: true,
        stealthProfile: 'magic',
        name: 'Безмолвные чары',
        kind: 'passive',
    })
    expect(card()).not.toHaveProperty('levelLocked')
    expect(debitMasteryExperience(actor, 'magic', 1n, true)).toBe(true)
    expect(card()).toMatchObject({
        unlocked: false,
        levelLocked: true,
        stealthProfile: 'magic',
    })
})
