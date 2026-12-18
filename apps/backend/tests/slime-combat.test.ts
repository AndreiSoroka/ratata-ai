import { masteryTotalExperience } from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { resolveCharacterDamage } from '../src/game/abilityDamage'
import { GameCharacter } from '../src/game/character'
import { applyCharacterDamage } from '../src/game/characterDamage'
import { regenerateCharacter } from '../src/game/characterRecovery'
import { resolveContactBatch } from '../src/game/combatContacts'
import { advanceCharacter } from '../src/game/movement'
import { NavigationService } from '../src/game/navigation'
import {
    advanceSlimePoison,
    applySlimeMeleeEffects,
} from '../src/game/slimePoison'
import {
    creditSlimeHerb,
    initializeSlimeStars,
} from '../src/game/slimeProgression'

function actor(id: string, archetype: 'slime' | 'human') {
    return new GameCharacter({
        archetype,
        controllerKind: 'mob1',
        faction: archetype === 'slime' ? 'monsters' : 'peaceful',
        id,
        nickname: id,
        spawnPosition: { x: 80, y: 80 },
    })
}

function attack(
    source: GameCharacter,
    targets: GameCharacter[],
    id: string,
    now: number
) {
    return resolveContactBatch(
        {
            actor: source,
            targets,
            tileSize: 16,
            now,
            random: () => 0.25,
            respawnDelayMsFor: () => 15_000,
        },
        {
            actionId: id,
            hitAt: now,
            canStun: false,
            damageMultiplier: 1,
            targetEnergyDrain: 0,
        },
        targets
    )
}

function experience(slime: GameCharacter) {
    const { level, experience } = slime.progression.masteries.slime
    return masteryTotalExperience(level) + experience
}

it('resists 40% of physical damage at spawn and learns only arcane resistance from magical grass', () => {
    const slime = actor('slime', 'slime')
    const source = actor('hero', 'human')
    const hit = (damageKind: 'physical' | 'arcane' | 'holy', now: number) =>
        resolveCharacterDamage({
            actor: source,
            target: slime,
            amount: 10,
            damageKind,
            now,
            roundFinal: true,
            respawnDelayMs: 15_000,
        }).hpDamage

    expect(slime.maxHp).toBe(50)
    expect(hit('physical', 1_000)).toBe(6)
    expect(hit('arcane', 2_000)).toBe(10)
    for (let count = 0; count < 16; count++) {
        creditSlimeHerb(slime, 'magical', `magical-${String(count)}`, 3_000)
    }
    expect(hit('arcane', 4_000)).toBe(5)
    expect(hit('holy', 5_000)).toBe(10)
    expect(hit('physical', 6_000)).toBe(6)
})

it('awards useful attack practice once and applies the same sticky slow to path and manual motion', () => {
    const slime = actor('sticky', 'slime')
    const walking = actor('walking', 'human')
    const pathing = actor('pathing', 'human')
    const navigation = new NavigationService({
        id: walking.locationId,
        width: 20,
        height: 20,
        tileWidth: 16,
        tileHeight: 16,
        solid: new Array<boolean>(400).fill(false),
        solidLayerNames: [],
    })

    initializeSlimeStars(slime, 2)
    attack(slime, [walking, pathing], 'one-attack', 1_000)
    expect(experience(slime)).toBe(10_000_000n)
    attack(slime, [pathing], 'one-attack', 1_000)
    expect(experience(slime)).toBe(10_000_000n)
    walking.setMoveInput({ x: 1, y: 0 })
    pathing.setPath([{ x: 200, y: 80 }])
    for (const character of [walking, pathing]) {
        advanceCharacter({ character, navigation, now: 1_500, deltaMs: 100 })
        expect(character.position.x - 80).toBeCloseTo(
            character.config.moveSpeed * 0.1 * 0.9
        )
        const before = character.position.x
        advanceCharacter({ character, navigation, now: 2_500, deltaMs: 100 })
        expect(character.position.x - before).toBeCloseTo(
            character.config.moveSpeed * 0.1
        )
    }
})

it('starts bonus recovery three seconds after either side of a damaging contact', () => {
    const slime = actor('recovering', 'slime')
    const target = actor('target', 'human')
    initializeSlimeStars(slime, 3)
    slime.hp = 10
    const base = slime.config.hpRegenIdlePerSec

    attack(slime, [target], 'damage-dealt', 1_000)
    regenerateCharacter(slime, 1_000, false, true, 4_000)
    expect(slime.hp).toBeCloseTo(10 + base)
    regenerateCharacter(slime, 1_000, false, true, 5_000)
    expect(slime.hp).toBeCloseTo(10 + 2 * base + 0.2)

    applyCharacterDamage(slime, 1, 5_100, 'periodic')
    expect(slime.combat.hpDamageSequence).toBe(1)
    const before = slime.hp
    regenerateCharacter(slime, 1_000, false, true, 8_600)
    expect(slime.hp - before).toBeCloseTo(base + 0.1)
})

it('gives three poison ticks, credits a lethal tick, and awards practice only for the initial attack', () => {
    const slime = actor('poisonous', 'slime')
    const target = actor('victim', 'human')
    target.hp = 21
    creditSlimeHerb(slime, 'poisonous', 'first', 500)
    const before = experience(slime)

    attack(slime, [target], 'poisoning-attack', 1_000)
    expect(target.hp).toBe(3)
    expect(experience(slime) - before).toBe(10_000_000n)
    expect(advanceSlimePoison(target, 1_999)).toEqual([])
    expect(advanceSlimePoison(target, 2_000)).toEqual([
        expect.objectContaining({
            kind: 'damage',
            damageKind: 'poison',
            amount: 1,
        }),
    ])
    advanceSlimePoison(target, 3_000)
    expect(advanceSlimePoison(target, 4_000)).toContainEqual(
        expect.objectContaining({ kind: 'death', actorId: slime.id })
    )
    expect(target.alive).toBe(false)
    expect(experience(slime) - before).toBe(50_000_000n)
    expect(advanceSlimePoison(target, 5_000)).toEqual([])
})

it('replaces an active poison only with a stronger dose', () => {
    const weak = actor('weak', 'slime')
    const strong = actor('strong', 'slime')
    const target = actor('survivor', 'human')
    creditSlimeHerb(weak, 'poisonous', 'weak', 500)
    for (let count = 0; count < 4; count++) {
        creditSlimeHerb(strong, 'poisonous', `strong-${String(count)}`, 500)
    }
    const before = target.hp
    applySlimeMeleeEffects(weak, target, 1_000)
    advanceSlimePoison(target, 2_000)
    applySlimeMeleeEffects(weak, target, 2_100)
    applySlimeMeleeEffects(strong, target, 2_500)
    expect(advanceSlimePoison(target, 3_000)).toEqual([])
    expect(advanceSlimePoison(target, 3_500)).toEqual([
        expect.objectContaining({
            kind: 'damage',
            actorId: strong.id,
            amount: 2,
        }),
    ])
    applySlimeMeleeEffects(weak, target, 3_600)
    applySlimeMeleeEffects(strong, target, 5_400)
    advanceSlimePoison(target, 5_500)
    expect(target.hp).toBe(before - 7)
    expect(advanceSlimePoison(target, 8_400)).toEqual([])
})
