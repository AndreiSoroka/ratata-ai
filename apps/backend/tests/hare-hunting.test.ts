import { getWorldLocationDefinition } from '@my-game-ratata/contracts'
import { describe, expect, it, vi } from 'vitest'

import { handleAbilityCommand } from '../src/game/abilityCommands'
import { resolveCharacterDamage } from '../src/game/abilityDamage'
import { autoActionStatus } from '../src/game/autoActionRules'
import {
    advanceCharacterControl,
    setCharacterControl,
    snapshotControl,
} from '../src/game/characterControl'
import {
    attemptAbilityAttack,
    attemptAttack,
    resolvePendingAttackHit,
} from '../src/game/combat'
import {
    damageRetaliation,
    hasRetaliationRight,
} from '../src/game/crimeRelations'
import { canAwardDefeatTrophy, creditsDefeat } from '../src/game/damageEvents'
import { corpsePossessions } from '../src/game/edibleCorpses'
import { createItemInstance } from '../src/game/inventory'
import { hasDeclaredHostility } from '../src/game/personalHostility'
import { findVisibleTarget } from '../src/game/queries'
import type { GameRoom } from '../src/game/room'
import { createTrainingTarget } from '../src/game/trainingTargets'
import {
    prepareWildlifePerception,
    wildlifeView,
} from '../src/game/wildlifePerception'
import { createWildAnimalAt } from '../src/game/wildlifeSpawns'
import { abilityHero, resolveTestSpells } from './abilityTestHelpers'
import { required } from './containerTestHelpers'
import { graveNavigation } from './graveTestHelpers'
import { joinScenarioRoom, openScenarioRoom } from './scenarioRoomHelpers'

function huntingGround(actor = abilityHero('vanguard')) {
    const navigation = graveNavigation('map-3-2')
    const location = required(getWorldLocationDefinition(navigation.grid.id))
    actor.locationId = location.id
    const { character: hare, controller } = createWildAnimalAt(
        location,
        'hare',
        1,
        { x: 100, y: 112 },
        0
    )
    const targets = [actor, hare]
    const now = 1000
    const random = () => 0.5
    const context = { characters: targets, navigation, now, random }
    const attack = {
        actor,
        targets,
        navigation,
        now,
        random,
        targetId: hare.id,
        tileSize: 16,
        respawnDelayMsFor: () => 0,
    }
    const hit = () =>
        resolvePendingAttackHit({
            ...attack,
            now: required(actor.pendingAttack).hitAt,
        })
    return { actor, hare, location, targets, context, attack, hit, controller }
}

describe('human hunting', () => {
    it.each(['network_player', 'scripted'] as const)(
        'allows a %s human to kill a hare once without combat practice, defeat credit or feeding wolves',
        (kind) => {
            const { actor, hare, location, attack, targets } = huntingGround(
                abilityHero('vanguard', 'humanoid', kind)
            )
            const { character: wolf } = createWildAnimalAt(
                location,
                'wolf',
                1,
                { x: 108, y: 112 }
            )
            wolf.satietyReserveMs = 1
            targets.push(wolf)
            const before = structuredClone(actor.progression)
            const energy = actor.energy
            expect(attemptAttack(attack)).toHaveLength(1)
            const now = required(actor.pendingAttack).hitAt
            const events = resolvePendingAttackHit({ ...attack, now })
            const deaths = events.filter(({ kind }) => kind === 'death')
            expect(deaths).toMatchObject([
                { actorId: actor.id, targetId: hare.id },
            ])
            expect(creditsDefeat(required(deaths[0]))).toBe(false)
            expect(canAwardDefeatTrophy(hare)).toBe(false)
            expect(corpsePossessions(hare).trophy).toBeUndefined()
            expect(resolvePendingAttackHit({ ...attack, now })).toEqual([])
            expect(hare.deathSequence).toBe(1)
            expect(actor.energy).toBeLessThan(energy)
            expect(
                actor.resourcePractice.energy.some((loss) => loss.useful)
            ).toBe(false)
            expect(actor.progression).toEqual(before)
            expect(actor.xp).toBe(0)
            expect(wolf.satietyReserveMs).toBe(1)
        }
    )

    it.each(['shot', 'spark'] as const)(
        'uses ordinary %s against visible prey without practice',
        (id) => {
            const { actor, hare, attack, hit } = huntingGround(
                abilityHero(id === 'shot' ? 'ranger' : 'arcanist')
            )
            hare.position.y = 148
            const before = structuredClone(actor.progression)
            expect(attemptAbilityAttack(attack, id)).toHaveLength(1)
            expect(hit()).toContainEqual(
                expect.objectContaining({ kind: 'damage', targetId: hare.id })
            )
            expect(actor.progression).toEqual(before)
        }
    )

    it.each(['attack', 'wide_swing'] as const)(
        'hits a hare in the path of an unaimed %s',
        (id) => {
            const { actor, hare, attack, hit } = huntingGround()
            actor.equipment.weapon = createItemInstance('simple_sword')
            actor.abilities.known.add('wide_swing')
            const forward = { ...attack, targetId: undefined }
            expect(
                id === 'attack'
                    ? attemptAttack(forward)
                    : attemptAbilityAttack(forward, id)
            ).toHaveLength(1)
            expect(hit()).toContainEqual(
                expect.objectContaining({ kind: 'damage', targetId: hare.id })
            )
        }
    )

    it('allows collateral damage from a fireball without granting magic practice', () => {
        const { actor, hare, targets, location, context } = huntingGround(
            abilityHero('arcanist')
        )
        actor.abilities.known.add('fireball')
        actor.progression.masteries.magic.level = 3
        const before = structuredClone(actor.progression)
        hare.position.y = 220
        const { character: other } = createWildAnimalAt(location, 'hare', 2, {
            x: 112,
            y: 220,
        })
        targets.push(other)
        expect(
            handleAbilityCommand(
                actor,
                {
                    type: 'use_ability',
                    abilityId: 'fireball',
                    targetId: hare.id,
                },
                context
            )
        ).toHaveLength(1)
        const events = resolveTestSpells(actor, context)
        for (const target of [hare, other]) {
            expect(events).toContainEqual(
                expect.objectContaining({ kind: 'damage', targetId: target.id })
            )
        }
        expect(actor.progression.masteries).toEqual(before.masteries)
    })
})

describe('hunt targeting and interruption', () => {
    it('misses when the hare escapes during windup', () => {
        const { hare, attack, hit } = huntingGround()
        expect(attemptAttack(attack)).toHaveLength(1)
        hare.position.y += 64
        expect(hit()).toMatchObject([{ kind: 'miss' }])
        expect(hare.hp).toBe(hare.maxHp)
    })

    it('cancels contact when the hunter is stunned', () => {
        const { actor, hare, attack, hit } = huntingGround()
        expect(attemptAttack(attack)).toHaveLength(1)
        actor.stunUntil = required(actor.pendingAttack).hitAt + 1
        expect(hit()).toEqual([])
        expect(hare.hp).toBe(hare.maxHp)
    })

    it('rejects shots through a wall, across locations and at offline or dead prey before spending resources', () => {
        const { actor, hare, attack } = huntingGround(abilityHero('ranger'))
        const { grid } = attack.navigation
        const energy = actor.energy
        hare.position.y = 148
        grid.solid[7 * grid.width + 6] = true
        expect(attemptAbilityAttack(attack, 'shot')).toEqual([])
        grid.solid[7 * grid.width + 6] = false
        hare.locationId = 'map-2-2'
        expect(attemptAbilityAttack(attack, 'shot')).toEqual([])
        hare.locationId = actor.locationId
        hare.tags.add('offline')
        expect(attemptAbilityAttack(attack, 'shot')).toEqual([])
        hare.tags.delete('offline')
        hare.applyDamage(hare.hp, attack.now)
        expect(attemptAbilityAttack(attack, 'shot')).toEqual([])
        expect(actor.energy).toBe(energy)
        expect(actor.pendingAttack).toBeUndefined()
    })

    it('approaches and attacks only on an explicit order, stopping when prey dies', () => {
        const { actor, hare, targets, context } = huntingGround()
        const { navigation, now } = context
        const world = {
            getCharacter: (id: string) =>
                targets.find((target) => target.id === id),
            navigationFor: () => navigation,
            requestAttack: vi.fn(),
        }
        expect(
            findVisibleTarget(targets, navigation, actor, 240, now)
        ).toBeUndefined()
        expect(
            autoActionStatus(
                actor,
                { kind: 'attack', targetId: hare.id },
                context
            )
        ).toBe('ready')
        hare.position.y = 180
        expect(
            setCharacterControl(
                actor,
                { type: 'auto_attack', targetId: hare.id },
                world,
                now
            )
        ).toBe(true)
        advanceCharacterControl(actor, world, now)
        expect(actor.path.length).toBeGreaterThan(0)
        expect(world.requestAttack).not.toHaveBeenCalled()
        hare.position.y = 112
        advanceCharacterControl(actor, world, now + 100)
        expect(world.requestAttack).toHaveBeenCalledWith(
            actor,
            now + 100,
            hare.id
        )
        hare.applyDamage(hare.hp, now + 200)
        advanceCharacterControl(actor, world, now + 200)
        expect(snapshotControl(actor).mode).toBe('none')
        expect(world.requestAttack).toHaveBeenCalledTimes(1)
    })
})

it('keeps a witnessed wound neutral in the room snapshot and social history', () => {
    const game = openScenarioRoom()
    try {
        const { actor, send } = joinScenarioRoom(game, 'Hunter')
        actor.locationId = 'map-3-2'
        const hare = required(
            game
                .charactersFor(actor)
                .find((candidate) => candidate.archetype === 'hare')
        )
        const witness = required(game.getCharacter('npc_farmer_1'))
        actor.position = { ...hare.position }
        witness.locationId = hare.locationId
        witness.position = { ...hare.position }
        const now = game.gameplayNow()
        send({
            type: 'set_personal_hostility',
            targetId: hare.id,
            hostile: true,
        })
        expect(hasDeclaredHostility(actor, hare)).toBe(false)
        const result = resolveCharacterDamage({
            actor,
            target: hare,
            amount: 1,
            damageKind: 'arcane',
            now,
            respawnDelayMs: 0,
        })
        expect(result).toMatchObject({ hpDamage: 1, trainableDamage: 0 })
        expect(
            damageRetaliation(
                required(result.events.find(({ kind }) => kind === 'damage'))
            )
        ).toBeUndefined()
        game.publishEvents(result.events)
        expect(hare.alive).toBe(true)
        expect(hasRetaliationRight(actor, hare, now)).toBe(false)
        expect(
            game.social.society.history.knownIncidents(
                witness.id,
                witness.locationId,
                actor.id
            )
        ).toEqual([])
        const view = required(
            game
                .snapshot(now, actor.locationId, actor.id)
                .characters.find(({ id }) => id === hare.id)
        )
        expect(view.relationship).toBe('friendly')
        expect(view.personalHostile).toBeUndefined()
    } finally {
        game.stop()
        vi.useRealTimers()
        vi.unstubAllGlobals()
    }
})

describe('hare sight', () => {
    function clearing() {
        const { actor, hare, targets, attack, location, controller } =
            huntingGround()
        actor.position = { x: 104, y: 104 }
        hare.position = { x: 104, y: 168 }
        const room = {
            navigationFor: () => attack.navigation,
        } as unknown as GameRoom
        const visible = (now = 1000) => {
            prepareWildlifePerception(room, targets, now)
            return wildlifeView(hare, now)?.visible
        }
        return {
            actor,
            hare,
            targets,
            location,
            controller,
            visible,
            room,
            grid: attack.navigation.grid,
        }
    }

    it('flees the closest visible threat among a player, a wolf and a resident', () => {
        const { actor, hare, targets, location, controller, visible, room } =
            clearing()
        const { character: wolf } = createWildAnimalAt(location, 'wolf', 1, {
            x: 104,
            y: 120,
        })
        const worker = abilityHero('vanguard', 'humanoid', 'scripted')
        worker.locationId = location.id
        worker.position = { x: 104, y: 200 }
        targets.push(wolf, worker)
        expect(visible()).toBe(worker)
        controller.update(hare, room, 1000)
        expect(hare.path.at(-1)?.y).toBeLessThan(hare.position.y)
        worker.tags.add('offline')
        expect(visible(1100)).toBe(wolf)
        actor.position.y = 136
        expect(visible(1200)).toBe(actor)
    })

    it('respects the four-tile boundary, stealth and walls', () => {
        const { actor, visible, grid } = clearing()
        expect(visible()).toBe(actor)
        actor.position.y--
        expect(visible()).toBeUndefined()
        actor.position.y++
        grid.solid[8 * grid.width + 6] = true
        expect(visible()).toBeUndefined()
        grid.solid[8 * grid.width + 6] = false
        actor.movement.mode = 'sneaking'
        expect(visible()).toBeUndefined()
        actor.position.y = 152
        expect(visible()).toBe(actor)
    })

    it('ignores a dummy, lich, retired, dead, disconnected or distant human on another map', () => {
        const { actor, targets, location, visible } = clearing()
        const dummy = createTrainingTarget({
            id: 'dummy',
            areaId: 'yard',
            visualId: 'training_dummy',
            locationId: location.id,
            position: { x: 104, y: 152 },
        })
        targets.push(dummy)
        actor.locationId = 'map-2-2'
        expect(visible()).toBeUndefined()
        actor.locationId = location.id
        actor.tags.add('state.retired')
        expect(visible()).toBeUndefined()
        actor.tags.delete('state.retired')
        actor.tags.add('offline')
        expect(visible()).toBeUndefined()
        actor.tags.delete('offline')
        actor.lich = true
        expect(visible()).toBeUndefined()
        actor.lich = false
        expect(visible()).toBe(actor)
        actor.applyDamage(actor.hp, 1000)
        expect(visible()).toBeUndefined()
    })
})
