import { SATIETY_DURATION_MS } from '@my-game-ratata/contracts'
import { expect, it, vi } from 'vitest'

import { GameCharacter } from '../src/game/character'
import {
    advanceCharacterSatiety,
    refreshBakedSatiety,
    settleSatietyBeforeMeal,
} from '../src/game/characterHunger'
import { advancePrayerCast, beginPrayerCast } from '../src/game/prayer'
import { cancelPrayerCast } from '../src/game/prayerCancellation'
import { hasRoadPrayerRecovery } from '../src/game/roadPrayerRecovery'
import {
    accrueRoadSatiety,
    hasRoadSatiety,
} from '../src/game/roadPrayerSatiety'
import { abilityContext, abilityHero } from './abilityTestHelpers'

function fixture() {
    const caster = abilityHero()
    const ally = abilityHero()
    const enemy = new GameCharacter({
        id: 'enemy',
        nickname: 'Hostile',
        archetype: 'human',
        controllerKind: 'scripted',
        faction: 'monsters',
        spawnPosition: { ...caster.position },
    })
    const group = [caster, ally, enemy]
    const context = abilityContext(group, 1_000)
    const world = {
        charactersFor: () => group,
        navigationFor: () => context.navigation,
    }
    const tick = (now: number) => {
        for (const actor of group) {
            accrueRoadSatiety(actor, now)
        }
        for (const actor of group) {
            advanceCharacterSatiety(actor, now, world)
        }
    }
    const start = (shared: boolean, source = caster) => {
        source.abilities.known.add('pray_road')
        source.progression.constellations.opened.add('prayer_road.satiety')
        if (shared) {
            source.progression.constellations.opened.add(
                'prayer_road.shared_satiety'
            )
        }
        const result = beginPrayerCast(
            source,
            { mode: 'restore', targetId: source.id },
            context,
            'pray_road'
        )
        expect(result[0]?.phase).toBe('started')
    }
    for (const actor of group) {
        actor.lifeStartedAt = 0
    }
    const elapsed = () =>
        group.map((actor) => SATIETY_DURATION_MS - actor.satietyReserveMs)
    return { caster, ally, enemy, context, tick, start, elapsed }
}

it('protects the caster only during the paid channel, even after a refused gift', () => {
    const f = fixture()
    f.start(false)
    f.caster.progression.constellations.opened.add('prayer_road.shared_satiety')
    f.tick(1500)
    expect(f.elapsed()).toEqual([1000, 1500, 1500])
    expect(hasRoadSatiety(f.caster, f.context.navigation, 1500)).toBe(true)
    expect(hasRoadSatiety(f.ally, f.context.navigation, 1500)).toBe(false)
    advancePrayerCast(f.caster, 4200, f.context, () => 0.999)
    f.tick(4500)
    expect(f.elapsed()).toEqual([1500, 4500, 4500])
    expect(hasRoadSatiety(f.caster, f.context.navigation, 4500)).toBe(false)
})

it('shares without sharing energy, observes sight and radius and stops on interruption', () => {
    const f = fixture()
    f.ally.position.x += 49
    f.enemy.position.x += 48
    f.start(true)
    expect(hasRoadSatiety(f.enemy, f.context.navigation, 1000)).toBe(true)
    expect(hasRoadPrayerRecovery(f.enemy, f.context.navigation, 1000)).toBe(
        false
    )
    f.tick(1200)
    expect(f.elapsed()).toEqual([1000, 1200, 1000])
    f.ally.position.x -= 2
    f.enemy.position.x += 1
    f.tick(1500)
    expect(f.elapsed()).toEqual([1000, 1200, 1300])
    vi.spyOn(f.context.navigation, 'hasLineOfSight').mockReturnValue(false)
    cancelPrayerCast(f.caster, 1700)
    f.tick(2000)
    expect(f.elapsed()).toEqual([1300, 1700, 1800])
})

it('does not count the same time twice across two songs, baking and a meal', () => {
    const f = fixture()
    f.caster.progression.constellations.opened.add('prayer_road.bard')
    f.enemy.position.x += 65
    f.start(true)
    f.start(true, f.ally)
    f.tick(1200)
    expect(f.elapsed()).toEqual([1000, 1000, 1000])
    f.enemy.position.x -= 65
    expect(settleSatietyBeforeMeal(f.enemy, 1300)).toBe(true)
    refreshBakedSatiety(f.ally, 1400)
    cancelPrayerCast(f.ally, 1600)
    f.tick(4500)
    expect(f.elapsed()).toEqual([1500, 1000, 1500])
})

it('never protects without mana, after death or across locations', () => {
    const f = fixture()
    f.ally.abilities.known.add('pray_road')
    f.ally.progression.constellations.opened.add('prayer_road.satiety')
    f.ally.mana = 0
    beginPrayerCast(
        f.ally,
        { mode: 'restore', targetId: f.ally.id },
        f.context,
        'pray_road'
    )
    expect(f.ally.abilities.casting).toBeNull()
    f.start(true)
    f.ally.locationId = 'map-2-3'
    f.caster.applyDamage(f.caster.hp, 1400)
    f.tick(1600)
    expect(f.elapsed().slice(1)).toEqual([1600, 1200])
    expect(hasRoadSatiety(f.enemy, f.context.navigation, 1600)).toBe(false)
})
