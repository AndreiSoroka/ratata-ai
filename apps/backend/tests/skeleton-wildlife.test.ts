import { getWorldLocationDefinition } from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { resolveCharacterDamage } from '../src/game/abilityDamage'
import {
    bindAshSkeleton,
    markAshSummon,
    setAshSkeletonOrder,
} from '../src/game/ashSkeletonState'
import type { GameCharacter } from '../src/game/character'
import { setCharacterControlSource } from '../src/game/characterSoul'
import { attemptAttack, resolvePendingAttackHit } from '../src/game/combat'
import { canAttackCharacter } from '../src/game/combatTargets'
import { isPveOpponent, isWildSkeleton } from '../src/game/factions'
import { lastHeardPoint, recordMovementNoise } from '../src/game/hearing'
import { setDeclaredHostility } from '../src/game/personalHostility'
import { findVisibleTarget } from '../src/game/queries'
import type { GameRoom } from '../src/game/room'
import { createSkeleton } from '../src/game/spawns'
import { undeadPhysicalDefense } from '../src/game/undeadCombat'
import { createWildAnimalAt } from '../src/game/wildlifeSpawns'
import { abilityHero } from './abilityTestHelpers'
import { required } from './containerTestHelpers'
import { graveNavigation } from './graveTestHelpers'

function encounter(species: 'wolf' | 'hare') {
    const navigation = graveNavigation('map-3-2')
    const location = required(getWorldLocationDefinition(navigation.grid.id))
    const actor = createSkeleton(navigation, '', { x: 8, y: 8 }).character
    const target = createWildAnimalAt(location, species, 1, {
        x: actor.position.x + 16,
        y: actor.position.y,
    }).character
    return { actor, target, navigation }
}

it.each(['wolf', 'hare'] as const)(
    'lets a wild skeleton find, hit and receive credit for a %s once',
    (species) => {
        const { actor, target, navigation } = encounter(species)
        const now = 1000
        const targets = [actor, target]
        expect(findVisibleTarget(targets, navigation, actor, 112, now)).toBe(
            target
        )
        expect(isPveOpponent(actor, target)).toBe(true)
        expect(isPveOpponent(target, actor)).toBe(species === 'wolf')
        target.hp = 1
        const context = {
            actor,
            now,
            targets,
            targetId: target.id,
            navigation,
            tileSize: 16,
            respawnDelayMsFor: () => 0,
            random: () => 0.9,
        }
        const mastery = actor.progression.masteries.undead
        const before = mastery.experience
        attemptAttack(context)
        const hit = { ...context, now: required(actor.pendingAttack).hitAt }
        expect(resolvePendingAttackHit(hit)).toContainEqual(
            expect.objectContaining({ kind: 'death', targetId: target.id })
        )
        const after = mastery.experience
        expect(after).toBeGreaterThan(before)
        expect(resolvePendingAttackHit(hit)).toEqual([])
        expect(mastery.experience).toBe(after)
    }
)

it('applies normal defensive stars against a wolf bite despite shared monster allegiance', () => {
    const { actor, target } = encounter('wolf')
    actor.progression.constellations.opened.add('undead.dense_bone')
    expect(
        undeadPhysicalDefense(target, actor, 'melee_physical', 1000)
    ).toBeLessThan(1)
})

it('keeps hares safe from player and controlled skeletons even on a stray hit', () => {
    const owner = abilityHero('cleric', 'undead')
    const { actor: bound, target } = encounter('hare')
    owner.locationId = target.locationId
    bindAshSkeleton(bound, owner)
    const { actor: summoned } = encounter('hare')
    markAshSummon(summoned, owner.id)
    const { actor: ordered } = encounter('hare')
    setAshSkeletonOrder(ordered, {
        ownerId: owner.id,
        ownerFaction: owner.faction,
        ownerAshPact: true,
        kind: 'guard',
        locationId: target.locationId,
        anchor: target.position,
    })
    const { actor: possessed } = encounter('hare')
    setCharacterControlSource(possessed, 'human')
    for (const actor of [owner, bound, summoned, ordered, possessed]) {
        expect(isWildSkeleton(actor)).toBe(false)
        setDeclaredHostility(actor, target, true)
        expect(canAttackCharacter(actor, target, 1000)).toBe(false)
        expect(
            resolveCharacterDamage({
                actor,
                target,
                now: 1000,
                damageKind: 'physical',
                amount: 10,
                respawnDelayMs: 0,
            }).hpDamage
        ).toBe(0)
    }
    expect(target.hp).toBe(target.maxHp)
})

it('lets a skeleton investigate hare footsteps without drawing a wolf to the skeleton', () => {
    const { actor: skeleton, target: hare, navigation } = encounter('hare')
    const { target: wolf } = encounter('wolf')
    const animals = [skeleton, hare, wolf]
    const room = {
        navigationFor: () => navigation,
        getCharacter: (id: string) => animals.find((actor) => actor.id === id),
    } as unknown as GameRoom
    const step = (actor: GameCharacter) =>
        recordMovementNoise(
            room,
            {
                actorId: actor.id,
                locationId: actor.locationId,
                position: actor.position,
                emittedAt: 100,
                radius: 64,
                surface: 'grass',
            },
            animals
        )
    step(hare)
    step(skeleton)
    expect(lastHeardPoint(skeleton, room, 110)).toEqual(hare.position)
    expect(lastHeardPoint(wolf, room, 110)).toBeUndefined()
})
