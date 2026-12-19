import type {
    CharacterControllerKind,
    HeroClass,
    ProgressionClientMessage,
} from '@my-game-ratata/contracts'
import { describe, expect, it } from 'vitest'

import { GameCharacter } from '../src/game/character'
import { advanceRevive } from '../src/game/characterLife'
import { syncAbilityConstellations } from '../src/game/constellations'
import { NavigationService } from '../src/game/navigation'
import { handleProgressionCommand } from '../src/game/progressionCommands'
import { NPC_OBSERVATION_RADIUS } from '../src/game/queries'
import { castSpell } from '../src/game/spellCasting'
import { resolveTestSpells } from './abilityTestHelpers'

describe('shared prayers and learning', () => {
    it.each(['network_player', 'scripted'] as const)(
        'heals and practices only useful prayers through the same service for %s',
        (controllerKind) => {
            const actor = hero('cleric', controllerKind)
            const startMana = actor.mana
            expect(command(actor, { type: 'pray' }, [], 1_000)).toMatchObject([
                { kind: 'cast', abilityId: 'pray', phase: 'completed' },
            ])
            expect(actor.mana).toBe(startMana)
            expect(actor.progression.masteries.prayer.experience).toBe(0n)
            expect(actor.progression.masteries.prayer.experience).toBe(0n)
            actor.hp -= 15
            command(actor, { type: 'pray' }, [], 4_000)
            const events = advanceRevive(
                actor,
                () => actor,
                7_000,
                () => 0,
                {
                    characters: [actor],
                    navigation: openMap(),
                    now: 7_000,
                    random: () => 0,
                }
            )
            const restored =
                events.find((event) => event.kind === 'heal')?.amount ?? 0
            expect(restored).toBeGreaterThan(0)
            expect(actor.progression.masteries.prayer.experience).toBe(
                36_000_000n
            )
            expect(actor.hp).toBe(actor.maxHp - 15 + restored)
            expect(actor.mana).toBe(startMana - 5)
            expect(command(actor, { type: 'pray' }, [], 6_999)).toEqual([])
            expect(actor.progression.masteries.prayer.experience).toBe(
                36_000_000n
            )
            command(actor, { type: 'pray' }, [], 7_000)
            advanceRevive(
                actor,
                () => actor,
                10_000,
                () => 0,
                {
                    characters: [actor],
                    navigation: openMap(),
                    now: 10_000,
                    random: () => 0,
                }
            )
            expect(actor.progression.masteries.prayer.experience).toBe(
                72_000_000n
            )
            actor.mana = 4
            expect(command(actor, { type: 'pray' }, [], 10_000)).toMatchObject([
                { kind: 'notice' },
            ])
        }
    )

    it.each(['vanguard', 'ranger', 'arcanist'] as const)(
        'teaches fireball to %s only near a living friendly scholar',
        (heroClass) => {
            const actor = hero(heroClass)
            actor.progression.masteries.magic.level = 3
            const scholar = hero()
            scholar.tags.add('scholar')
            scholar.position.x += 65
            expect(
                command(
                    actor,
                    {
                        type: 'learn_skill',
                        skillId: 'fireball',
                        targetId: scholar.id,
                    },
                    [scholar]
                )
            ).toEqual([])
            expect(actor.abilities.known.has('fireball')).toBe(false)
            scholar.position.x -= 1
            expect(
                command(
                    actor,
                    {
                        type: 'learn_skill',
                        skillId: 'fireball',
                        targetId: scholar.id,
                    },
                    [scholar]
                )
            ).toMatchObject([{ kind: 'notice' }])
            expect(actor.abilities.known.has('fireball')).toBe(true)
            expect(actor.abilities.known.has('greater_fireball')).toBe(false)
        }
    )
})

describe('authoritative ranged spells', () => {
    it('damages an enemy, spends mana, observes cooldown, and trains on successful hits', () => {
        const actor = hero()
        actor.abilities.known.add('fireball')
        const target = enemy()
        target.position.x += 100
        const started = command(
            actor,
            { type: 'cast_spell', skillId: 'fireball', targetId: target.id },
            [target],
            1_000
        )
        expect(started).toMatchObject([{ kind: 'attack' }])
        expect(target.hp).toBe(target.maxHp)
        const context = {
            characters: [target],
            navigation: openMap(),
            now: 1_000,
        }
        expect(resolveTestSpells(actor, context)).toMatchObject([
            { kind: 'damage', amount: 10 },
        ])
        expect(target.hp).toBe(target.maxHp - 10)
        expect(actor.mana).toBe(25)
        expect(actor.progression.masteries.magic.experience).toBe(40_000_000n)
        expect(
            command(
                actor,
                {
                    type: 'cast_spell',
                    skillId: 'fireball',
                    targetId: target.id,
                },
                [target],
                5_999
            )
        ).toEqual([])
        expect(actor.mana).toBe(25)
        target.hp = 3
        expect(
            command(
                actor,
                {
                    type: 'cast_spell',
                    skillId: 'fireball',
                    targetId: target.id,
                },
                [target],
                6_000
            )
        ).toMatchObject([{ kind: 'attack' }])
        expect(resolveTestSpells(actor, context, 7_000)).toMatchObject([
            { kind: 'damage', amount: 3 },
            { kind: 'death' },
        ])
        expect(target.alive).toBe(false)
        expect(target.respawnAt).toBe(22_000)
        expect(actor.progression.masteries.magic.experience).toBe(80_000_000n)
        expect(
            command(
                actor,
                {
                    type: 'cast_spell',
                    skillId: 'fireball',
                    targetId: target.id,
                },
                [target],
                12_000
            )
        ).toEqual([])
    })
})

describe('spell validation', () => {
    it('rejects locked knowledge, offline or remote targets, walls, lost visibility, stun and insufficient mana without practice', () => {
        const actor = hero()
        const target = enemy()
        const message: ProgressionClientMessage = {
            type: 'cast_spell',
            skillId: 'fireball',
            targetId: target.id,
        }
        const check = (): void => {
            expect(command(actor, message, [target])).toEqual([])
        }
        check()
        actor.abilities.known.add('fireball')
        target.tags.add('offline')
        check()
        target.tags.delete('offline')
        target.locationId = 'map-0-0'
        check()
        target.locationId = actor.locationId
        target.position.x += NPC_OBSERVATION_RADIUS + 1
        check()
        target.position.x -= NPC_OBSERVATION_RADIUS + 1
        actor.stunUntil = 2_000
        check()
        actor.stunUntil = 0
        actor.mana = 11
        check()
        actor.mana = 40
        const navigation = openMap()
        navigation.grid.solid[7 * 32 + 6] = true
        expect(
            handleProgressionCommand(actor, message, {
                characters: [target],
                navigation,
                now: 1_000,
            })
        ).toEqual([])
        expect(actor.mana).toBe(40)
        expect(actor.progression.masteries.magic.experience).toBe(0n)
    })

    it('requires greater fireball mastery and validates the caster even at the shared spell entry point', () => {
        const actor = hero()
        const target = enemy()
        target.position.y = 220
        const message = {
            type: 'cast_spell',
            skillId: 'greater_fireball',
            targetId: target.id,
        } as const
        expect(command(actor, message, [target])).toEqual([])
        actor.abilities.known.add('fireball')
        actor.progression.masteries.magic.level = 10
        syncAbilityConstellations(actor)
        const context = {
            characters: [target],
            navigation: openMap(),
            now: 1_000,
        }
        actor.stunUntil = 2_000
        expect(castSpell(actor, message, context)).toEqual([])
        actor.stunUntil = 0
        actor.actionLockUntil = 2_000
        expect(castSpell(actor, message, context)).toEqual([])
        actor.actionLockUntil = 0
        expect(castSpell(actor, message, context)).toMatchObject([
            { kind: 'attack' },
        ])
        expect(resolveTestSpells(actor, context)[0]).toMatchObject({
            kind: 'damage',
            amount: target.maxHp,
        })
        expect(actor.mana).toBe(0)
        expect(actor.progression.masteries.magic.experience).toBe(70_000_000n)
        actor.applyDamage(actor.hp, 2_000)
        expect(castSpell(actor, message, { ...context, now: 4_000 })).toEqual(
            []
        )
    })
})

let nextId = 0
function hero(
    heroClass: HeroClass = 'vanguard',
    controllerKind: CharacterControllerKind = 'network_player'
): GameCharacter {
    return new GameCharacter({
        archetype: 'human',
        controllerKind,
        heroClass,
        faction: 'peaceful',
        id: `hero-${String(nextId++)}`,
        nickname: 'Hero',
        spawnPosition: { x: 100, y: 100 },
    })
}
function enemy(): GameCharacter {
    return new GameCharacter({
        archetype: 'slime',
        controllerKind: 'mob1',
        id: `enemy-${String(nextId++)}`,
        nickname: 'Enemy',
        spawnPosition: { x: 100, y: 112 },
    })
}
function openMap(): NavigationService {
    return new NavigationService({
        id: 'test',
        width: 32,
        height: 32,
        tileWidth: 16,
        tileHeight: 16,
        solid: new Array<boolean>(32 * 32).fill(false),
        solidLayerNames: [],
    })
}
function command(
    actor: GameCharacter,
    message: ProgressionClientMessage,
    characters: GameCharacter[],
    now = 1_000
) {
    return handleProgressionCommand(actor, message, {
        characters,
        navigation: openMap(),
        now,
        random: () => 0,
    })
}
