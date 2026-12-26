import {
    type CharacterArchetype,
    type GameEventPayload,
    MOVEMENT_RULES,
    WILDERNESS_AGGRO_POLICY,
} from '@my-game-ratata/contracts'
import { describe, expect, it } from 'vitest'

import { resolveCharacterDamage } from '../src/game/abilityDamage'
import { GameCharacter } from '../src/game/character'
import { satietyPoints } from '../src/game/characterHunger'
import { attemptAttack, resolvePendingAttackHit } from '../src/game/combat'
import { canAttackCharacter } from '../src/game/combatTargets'
import { canTargetByFaction, isPveOpponent } from '../src/game/factions'
import { lastHeardPoint, recordMovementNoise } from '../src/game/hearing'
import { distance } from '../src/game/math'
import { advanceCharacter } from '../src/game/movement'
import { NavigationService } from '../src/game/navigation'
import {
    grantPersonalHostility,
    setDeclaredHostility,
} from '../src/game/personalHostility'
import { pursuits } from '../src/game/pursuitState'
import { rememberPursuitExit } from '../src/game/pursuitTravel'
import { findVisibleTarget } from '../src/game/queries'
import type { GameRoom } from '../src/game/room'
import {
    createWildlifeController,
    prepareWildlifePerception,
} from '../src/game/wildlifeController'
import { wildlifeView } from '../src/game/wildlifePerception'
import { unsafeWorkPoint } from '../src/game/workerRequestSafety'
import { roomTickMs } from '../src/game/worldClock'
import { abilityHero } from './abilityTestHelpers'

const locationId = 'map-3-2'
const tileSize = 16
function make(
    archetype: CharacterArchetype,
    id: string,
    x: number,
    y = 200,
    home = locationId
) {
    return new GameCharacter({
        archetype,
        id,
        nickname: id,
        controllerKind: archetype === 'human' ? 'network_player' : 'mob1',
        faction:
            archetype === 'human'
                ? 'peaceful'
                : archetype === 'hare'
                  ? 'wildlife'
                  : 'monsters',
        spawnPosition: { x, y },
        locationId: home,
        mortal: true,
        revivable: false,
        respawnPolicy: 'none',
        spawnedAt: 0,
    })
}

function fixture(...actors: GameCharacter[]) {
    return arena(80, ...actors)
}

function arena(width: number, ...actors: GameCharacter[]) {
    const navigation = new NavigationService({
        id: locationId,
        width,
        height: 40,
        tileWidth: tileSize,
        tileHeight: tileSize,
        solidLayerNames: [],
        solid: Array<boolean>(width * 40).fill(false),
    })
    const controllers = actors.map(({ archetype }, i) =>
        archetype === 'wolf' || archetype === 'hare'
            ? createWildlifeController(archetype, i + 1)
            : undefined
    )
    const events: GameEventPayload[] = []
    const context = (actor: GameCharacter, now: number) => ({
        actor,
        now,
        targets: actors,
        navigation,
        tileSize,
        random: () => 0.9,
        respawnDelayMsFor: () => 15_000,
    })
    const room = {
        navigationFor: () => navigation,
        getCharacter: (id: string) => actors.find((actor) => actor.id === id),
        findVisibleTarget: (
            actor: GameCharacter,
            radius: number,
            now: number
        ) => findVisibleTarget(actors, navigation, actor, radius, now),
        publishEvents: (batch: GameEventPayload[]) => events.push(...batch),
        requestAttack: (
            actor: GameCharacter,
            now: number,
            targetId: string
        ) => {
            events.push(...attemptAttack({ ...context(actor, now), targetId }))
        },
    } as unknown as GameRoom
    const prepare = (now: number) =>
        prepareWildlifePerception(room, actors, now)
    const decide = (now: number) => {
        prepare(now)
        actors.forEach((actor, i) => controllers[i]?.update(actor, room, now))
    }
    const step = (now: number) => {
        decide(now)
        for (const character of actors) {
            advanceCharacter({
                character,
                navigation,
                now,
                deltaMs: roomTickMs,
            })
        }
        for (const actor of actors) {
            events.push(...resolvePendingAttackHit(context(actor, now)))
        }
    }
    return { room, navigation, prepare, decide, step, events, context }
}

describe('wildlife speed', () => {
    it('lets a hare outrun a human while a wolf gains five pixels per second on the hare', () => {
        const { navigation } = fixture()
        const run = (archetype: CharacterArchetype) => {
            const character = make(archetype, archetype, 200)
            character.setMoveInput({ x: 1, y: 0 })
            advanceCharacter({
                character,
                navigation,
                now: 1000,
                deltaMs: 1000,
            })
            return character.position.x - 200
        }
        expect(run('human')).toBeCloseTo(90)
        expect(run('hare')).toBeCloseTo(100)
        expect(run('wolf')).toBeCloseTo(105)
    })

    it('can dash at the edge of sight and stop short of the target', () => {
        const wolf = make('wolf', 'wolf', 200)
        const hero = make(
            'human',
            'hero',
            200 + WILDERNESS_AGGRO_POLICY.sightRadius
        )
        const { decide, navigation, events } = fixture(wolf, hero)
        decide(5000)
        expect(events).toContainEqual({ kind: 'dash', actorId: wolf.id })
        const deltaMs = MOVEMENT_RULES.dashDurationMs
        advanceCharacter({
            character: wolf,
            navigation,
            now: 5000 + deltaMs,
            deltaMs,
        })
        expect(wolf.position.x - 200).toBeCloseTo(100.8)
        expect(hero.position.x - wolf.position.x).toBeGreaterThanOrEqual(
            tileSize / 2
        )
    })

    it('closes on foot without spending energy if the dash would leave less than half a tile', () => {
        const wolf = make('wolf', 'wolf', 200)
        const hero = make('human', 'hero', 308)
        const { step } = fixture(wolf, hero)
        const energy = wolf.energy
        step(5000)
        expect(wolf.movement.dashUntil).toBe(0)
        expect(wolf.energy).toBe(energy)
        expect(wolf.position.x).toBeGreaterThan(200)
    })
})

describe('wolf pack calls', () => {
    it('checks each listener’s own right to pursue the reported target', () => {
        const scout = make('wolf', 'scout', 392)
        const listener = make('wolf', 'listener', 232)
        const target = make('fat_zombie', 'zombie', 456)
        grantPersonalHostility(scout, target, 'threat', 1000)
        const { prepare } = fixture(scout, listener, target)
        prepare(100)
        expect(wildlifeView(scout, 100)?.visible).toBe(target)
        expect(wildlifeView(listener, 100)?.call).toBeUndefined()
    })

    it('reaches up to ten tiles on the first tick in either update order, without repeating hearsay', () => {
        const scout = make('wolf', 'scout', 392)
        const listener = make('wolf', 'listener', 232)
        const distant = make('wolf', 'distant', 72)
        const prey = make('human', 'hero', 456)
        const other = make('wolf', 'other', 216, 200, 'map-4-2')
        other.locationId = locationId
        const { decide } = fixture(distant, listener, other, scout, prey)
        decide(100)
        expect(wildlifeView(listener, 100)?.call?.point).toEqual(prey.position)
        expect(wildlifeView(listener, 100)?.visible).toBeUndefined()
        expect(listener.path.at(-1)).toEqual(prey.position)
        expect(wildlifeView(distant, 100)?.call).toBeUndefined()
        expect(wildlifeView(other, 100)?.call).toBeUndefined()
        expect(pursuits.get(listener)).toBeUndefined()
        expect(pursuits.get(scout)?.targetId).toBe(prey.id)
    })

    it('refreshes only from a witness, investigates a frozen point for four seconds and then stops', () => {
        const scout = make('wolf', 'scout', 392)
        const viewer = make('wolf', 'listener', 232)
        const target = make('human', 'hero', 456)
        const { decide, navigation } = fixture(scout, viewer, target)
        decide(100)
        target.position.x += 16
        decide(1000)
        const point = { ...target.position }
        navigation.grid.solid[12 * 80 + 26] = true
        target.position.x += 16
        decide(4999)
        expect(viewer.path.at(-1)).toEqual(point)
        expect(wildlifeView(scout, 4999)?.visible).toBeUndefined()
        decide(5000)
        expect(wildlifeView(viewer, 5000)?.call).toBeUndefined()
        expect(viewer.path.at(-1)).not.toEqual(point)
    })

    it('maintains distinct attack positions and switches from a hare to an enemy', () => {
        const first = make('wolf', 'first', 200)
        const second = make('wolf', 'second', 200, 232)
        const hare = make('hare', 'hare', 248)
        const target = make('human', 'human', 280, 216)
        target.tags.add('offline')
        first.satietyReserveMs = first.maxSatietyMs / 4
        const { decide } = fixture(first, second, hare, target)
        decide(100)
        expect(pursuits.get(first)?.targetId).toBe(hare.id)
        expect(pursuits.get(second)?.targetId).toBe(hare.id)
        target.tags.delete('offline')
        decide(150)
        expect(pursuits.get(first)?.targetId).toBe(target.id)
        expect(pursuits.get(second)?.targetId).toBe(target.id)
        expect(first.path.at(-1)).toBeDefined()
        expect(second.path.at(-1)).toBeDefined()
        expect(first.path.at(-1)).not.toEqual(second.path.at(-1))
    })

    it('allows only a direct witness of a crossing to follow the target', () => {
        const scout = make('wolf', 'scout', 1192)
        const listener = make('wolf', 'listener', 1032)
        const target = make('human', 'human', 1272)
        const { decide, navigation } = fixture(scout, listener, target)
        decide(500)
        target.locationId = 'map-4-2'
        rememberPursuitExit(
            target,
            locationId,
            { ...target.position },
            { x: 1, y: 0 },
            [scout, listener],
            navigation,
            500
        )
        decide(550)
        expect(pursuits.get(scout)?.crossing?.to).toBe(target.locationId)
        expect(pursuits.get(listener)).toBeUndefined()
        expect(wildlifeView(listener, 550)?.call).toBeUndefined()
    })
})

describe('hungry and full packmates', () => {
    it('lets the hungry wolf reach prey in a narrow lane already occupied by a helper', () => {
        const helper = make('wolf', 'helper', 200)
        const hunter = make('wolf', 'hunter', 184)
        const hare = make('hare', 'hare', 248)
        hunter.satietyReserveMs = hunter.maxSatietyMs / 4
        const { step, navigation } = fixture(helper, hunter, hare)
        navigation.grid.solid.fill(true)
        navigation.grid.solid.fill(false, 12 * 80 + 10, 12 * 80 + 16)
        for (let now = 50; now <= 5000 && hare.alive; now += roomTickMs) {
            step(now)
        }
        expect(hunter.position.x).toBeGreaterThan(184)
        expect(hare.alive).toBe(false)
        expect(satietyPoints(hunter)).toBe(100)
    })

    it('lets a full helper pursue immediately and bite only when the hungry packmate can feed', () => {
        const helper = make('wolf', 'helper', 200)
        const hunter = make('wolf', 'hunter', 64)
        const hare = make('hare', 'hare', 212)
        hunter.satietyReserveMs = hunter.maxSatietyMs / 4
        const { decide, context } = fixture(helper, hunter, hare)
        decide(100)
        expect(pursuits.get(helper)?.targetId).toBe(hare.id)
        expect(helper.pendingAttack).toBeUndefined()
        hunter.position = { x: 212, y: 228 }
        decide(250)
        expect(helper.pendingAttack).toBeDefined()
        resolvePendingAttackHit(context(helper, 350))
        expect(hare.alive).toBe(false)
        expect(satietyPoints(hunter)).toBe(100)
    })

    it('lets a full wolf bite an ordinary enemy immediately without a hungry packmate', () => {
        const wolf = make('wolf', 'wolf', 200)
        const human = make('human', 'human', 212)
        const { decide, context } = fixture(wolf, human)
        decide(100)
        expect(wolf.pendingAttack).toBeDefined()
        resolvePendingAttackHit(context(wolf, 200))
        expect(human.hp).toBeLessThan(human.maxHp)
    })

    it('investigates hare footsteps only when hungry and forgets them after eating', () => {
        const wolf = make('wolf', 'wolf', 200)
        const hare = make('hare', 'hare', 232)
        const { room } = fixture(wolf, hare)
        const noise = {
            actorId: hare.id,
            locationId,
            position: hare.position,
            emittedAt: 100,
            radius: 64,
            surface: 'grass' as const,
        }
        recordMovementNoise(room, noise, [wolf])
        expect(lastHeardPoint(wolf, room, 110)).toBeUndefined()
        wolf.satietyReserveMs = wolf.maxSatietyMs / 4
        recordMovementNoise(room, { ...noise, emittedAt: 120 }, [wolf])
        expect(lastHeardPoint(wolf, room, 130)).toEqual(hare.position)
        wolf.satietyReserveMs = wolf.maxSatietyMs
        expect(lastHeardPoint(wolf, room, 140)).toBeUndefined()
    })
})

describe('ordinary melee hunts', () => {
    it('waits for the hunger threshold, catches a fleeing hare by ordinary movement and feeds on the bite', () => {
        const wolf = make('wolf', 'wolf', 200)
        const hare = make('hare', 'hare', 296)
        wolf.satietyReserveMs = wolf.maxSatietyMs / 4 + 1
        // Leave enough open ground to catch the faster hare before it reaches a wall.
        const { events, step, prepare } = arena(128, wolf, hare)
        prepare(10)
        expect(wildlifeView(wolf, 10)?.call).toBeUndefined()
        wolf.satietyReserveMs -= 1
        for (let now = 50; now <= 15_000 && hare.alive; now += roomTickMs) {
            step(now)
        }
        expect(hare.position.x).toBeGreaterThan(296)
        expect(wolf.position.x).toBeGreaterThan(200)
        expect(hare.alive).toBe(false)
        expect(satietyPoints(wolf)).toBe(100)
        expect(events.filter(({ kind }) => kind === 'death')).toHaveLength(1)
        expect(events.find(({ kind }) => kind === 'attack')).toMatchObject({
            actorId: wolf.id,
            targetId: hare.id,
            delivery: 'melee_physical',
        })
    })

    it.each([true, false])(
        'feeds one nearby packmate by hunger then distance, tied=%s',
        (tied) => {
            const wolf = make('wolf', 'attacker', 200)
            const hare = make('hare', 'hare', 212)
            const other = make('wolf', 'other', 232)
            const far = make('wolf', 'far', 312)
            const foreign = make('wolf', 'foreign', 208, 200, 'map-4-2')
            foreign.locationId = locationId
            const offline = make('wolf', 'offline', 210)
            offline.tags.add('offline')
            const excluded = [far, foreign, offline]
            for (const actor of excluded) {
                actor.satietyReserveMs = 1
            }
            wolf.satietyReserveMs = wolf.maxSatietyMs / 4
            other.satietyReserveMs = wolf.satietyReserveMs / (tied ? 1 : 2)
            const { context } = fixture(wolf, hare, other, ...excluded)
            attemptAttack({ ...context(wolf, 500), targetId: hare.id })
            expect(satietyPoints(wolf)).toBe(25)
            const contact = context(wolf, 600)
            resolvePendingAttackHit(contact)
            expect(resolvePendingAttackHit(contact)).toEqual([])
            expect(hare.alive).toBe(false)
            expect(satietyPoints(wolf)).toBe(tied ? 100 : 25)
            expect(satietyPoints(other)).toBe(tied ? 25 : 100)
            expect(
                excluded.every((actor) => actor.satietyReserveMs === 1)
            ).toBe(true)
        }
    )

    it('rejects a stale bite if the prey moves out of range and never pays for a miss', () => {
        const wolf = make('wolf', 'wolf', 200)
        const hare = make('hare', 'hare', 212)
        wolf.satietyReserveMs = wolf.maxSatietyMs / 4
        const { context } = fixture(wolf, hare)
        attemptAttack({ ...context(wolf, 500), targetId: hare.id })
        hare.position.x += 50
        expect(resolvePendingAttackHit(context(wolf, 600))).toMatchObject([
            { kind: 'miss' },
        ])
        expect(hare.alive).toBe(true)
        expect(satietyPoints(wolf)).toBe(25)
    })

    it('retries a blocked search and chooses reachable grass without a visible hare', () => {
        const wolf = make('wolf', 'wolf', 408, 408)
        wolf.satietyReserveMs = wolf.maxSatietyMs / 5
        const { decide, navigation } = fixture(wolf)
        navigation.grid.solid.fill(true)
        navigation.grid.solid[25 * 80 + 25] = false
        decide(100)
        expect(wolf.path).toEqual([])
        navigation.grid.solid.fill(false)
        decide(600)
        const end = wolf.path.at(-1)
        expect(end).toBeDefined()
        expect(distance(end ?? wolf.position, wolf.position)).toBeGreaterThan(
            tileSize
        )
        expect(
            wolf.path.every((point) => navigation.surfaceAt(point) === 'grass')
        ).toBe(true)
    })
})

describe('hares', () => {
    it.each(['wolf', 'human'] as const)(
        'flees a visible %s, cancels grazing and eats again only after a quiet interval on grass',
        (species) => {
            const threat = make(species, 'threat', 168)
            const hare = make('hare', 'hare', 200)
            hare.satietyReserveMs = hare.maxSatietyMs / 4
            threat.tags.add('offline')
            const { decide, navigation, events } = fixture(threat, hare)
            navigation.grid.surfaces = Array<'stone' | 'grass'>(3200).fill(
                'stone'
            )
            decide(500)
            decide(2500)
            expect(satietyPoints(hare)).toBe(25)
            navigation.grid.surfaces.fill('grass')
            decide(3000)
            threat.tags.delete('offline')
            decide(4999)
            expect(hare.path.at(-1)?.x).toBeGreaterThan(200)
            threat.tags.add('offline')
            decide(5000)
            decide(6999)
            expect(satietyPoints(hare)).toBe(25)
            decide(7000)
            expect(satietyPoints(hare)).toBe(50)
            expect(events).toHaveLength(0)
            expect(hare.inventory).toEqual([])
        }
    )

    it('stays neutral to workers while remaining prey for wild predators', () => {
        const hare = make('hare', 'hare', 200)
        const wolf = make('wolf', 'wolf', 208)
        const worker = abilityHero('vanguard', 'humanoid', 'scripted')
        worker.locationId = locationId
        worker.position = { x: 208, y: 200 }
        const { room, context } = fixture(worker, hare)
        expect(room.findVisibleTarget(worker, 240, 100)).toBeUndefined()
        expect(
            unsafeWorkPoint(
                worker,
                worker,
                new Map([[hare.id, hare]]),
                room,
                100
            )
        ).toBe(false)
        expect(canTargetByFaction(hare, worker)).toBe(false)
        expect(canTargetByFaction(worker, hare)).toBe(false)
        expect(canAttackCharacter(worker, hare)).toBe(true)
        expect(isPveOpponent(worker, hare)).toBe(false)
        expect(
            canTargetByFaction(make('skeleton', 'skeleton', 184), hare)
        ).toBe(true)
        expect(isPveOpponent(wolf, hare)).toBe(true)
        expect(attemptAttack(context(hare, 500))).toEqual([])
    })

    it('cannot be hunted by a lich through declared hostility or collateral magic', () => {
        const hare = make('hare', 'hare', 200)
        const lich = make('human', 'lich', 208)
        lich.lich = true
        const { context } = fixture(lich, hare)
        setDeclaredHostility(lich, hare, true)
        expect(canAttackCharacter(lich, hare)).toBe(false)
        expect(
            attemptAttack({ ...context(lich, 500), targetId: hare.id })
        ).toEqual([])
        const result = resolveCharacterDamage({
            actor: lich,
            target: hare,
            now: 500,
            amount: 50,
            damageKind: 'arcane',
            respawnDelayMs: 0,
        })
        expect(result.hpDamage).toBe(0)
        expect(hare.alive).toBe(true)
    })
})
