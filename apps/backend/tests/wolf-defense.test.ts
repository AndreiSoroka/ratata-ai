import { afterEach, expect, it, vi } from 'vitest'

import { resolveCharacterDamage } from '../src/game/abilityDamage'
import { bindAshSkeleton } from '../src/game/ashSkeletonState'
import type { GameCharacter } from '../src/game/character'
import { attemptAttack, resolvePendingAttackHit } from '../src/game/combat'
import { isWildSkeleton } from '../src/game/factions'
import { pursuits } from '../src/game/pursuitState'
import { GameRoom } from '../src/game/room'
import { wildlifeBehavior } from '../src/game/wildlifeBehavior'
import {
    createWildlifeController,
    prepareWildlifePerception,
} from '../src/game/wildlifeController'
import { wildlifeView } from '../src/game/wildlifePerception'
import { required } from './containerTestHelpers'

const start = 10_000
const rooms: GameRoom[] = []
afterEach(() => {
    for (const room of rooms.splice(0)) {
        room.stop()
    }
    vi.unstubAllGlobals()
})

function encounter() {
    vi.stubGlobal('Bun', { env: {} })
    let now = start
    const room = new GameRoom(undefined, {
        worldClock: () => now,
        emptyWorldMode: 'always',
    })
    rooms.push(room)
    const actors = [...room.characterIds()].map((id) =>
        required(room.getCharacter(id))
    )
    const locals = actors.filter((actor) => actor.locationId === 'map-3-2')
    const wolves = locals.filter((actor) => actor.archetype === 'wolf')
    const wolf = required(wolves[0])
    const mate = required(wolves[1])
    const hare = required(locals.find((actor) => actor.archetype === 'hare'))
    const skeleton = required(actors.find(isWildSkeleton))
    const navigation = room.navigationFor(wolf)
    const point = (dx: number) => ({ x: 48 * 16 + 8 + dx, y: 40 * 16 + 8 })
    skeleton.locationId = wolf.locationId
    skeleton.position = point(0)
    wolf.position = point(16)
    mate.position = point(64)
    hare.position = point(-32)
    const animals = [wolf, mate, hare]
    const controllers = animals.map((actor, index) =>
        createWildlifeController(actor === hare ? 'hare' : 'wolf', index + 1)
    )
    const decide = (at = start) => {
        now = at
        prepareWildlifePerception(room, [...animals, skeleton], now)
        animals.forEach((actor, index) =>
            required(controllers[index]).update(actor, room, now)
        )
    }
    const strike = (target: GameCharacter = wolf, amount = 1) => {
        const hit = resolveCharacterDamage({
            actor: skeleton,
            target,
            amount,
            damageKind: 'physical',
            now,
            respawnDelayMs: 0,
        })
        room.publishEvents(hit.events)
        return hit
    }
    return {
        room,
        wolf,
        mate,
        hare,
        skeleton,
        point,
        navigation,
        decide,
        strike,
    }
}

it('flees a visible skeleton on both sides, even during a hunt, windup and miss', () => {
    const { room, wolf, mate, hare, skeleton, point, decide, navigation } =
        encounter()
    skeleton.tags.add('offline')
    wolf.satietyReserveMs = 1
    decide()
    expect(pursuits.get(wolf)?.targetId).toBe(hare.id)
    skeleton.tags.delete('offline')
    const context = {
        actor: skeleton,
        targetId: wolf.id,
        targets: [wolf],
        now: start + 50,
        navigation,
        tileSize: 16,
        random: () => 0.9,
        respawnDelayMsFor: () => 0,
    }
    room.publishEvents(attemptAttack(context))
    const hitAt = required(skeleton.pendingAttack).hitAt
    decide(context.now)
    expect(hare.path.at(-1)?.x).toBeLessThan(hare.position.x)
    for (const runner of [wolf, mate]) {
        expect(pursuits.get(runner)).toBeUndefined()
        expect(runner.path.at(-1)?.x).toBeGreaterThan(runner.position.x)
        expect(runner.pendingAttack).toBeUndefined()
    }
    wolf.position = point(80)
    const miss = resolvePendingAttackHit({ ...context, now: hitAt })
    expect(miss).toContainEqual(expect.objectContaining({ kind: 'miss' }))
    room.publishEvents(miss)
    decide(hitAt + 50)
    expect(wildlifeView(wolf, hitAt + 50)?.escapeFrom).toBe(skeleton)
    expect(wildlifeView(mate, hitAt + 50)?.escapeFrom).toBe(skeleton)
})

it('turns the pack from flight to biting the attacker, then stops defending against a bound skeleton', () => {
    const { wolf, mate, skeleton, hare, point, decide, strike } = encounter()
    mate.position = point(-16)
    decide()
    expect(strike().hpDamage).toBeGreaterThan(0)
    decide(start + 50)
    for (const defender of [wolf, mate]) {
        expect(pursuits.get(defender)?.targetId).toBe(skeleton.id)
        expect(defender.pendingAttack?.targetId).toBe(skeleton.id)
    }
    expect(hare.pendingAttack).toBeUndefined()
    bindAshSkeleton(skeleton, wolf)
    decide(start + 100)
    expect(wildlifeView(mate, start + 100)?.call?.defense).toBeUndefined()
    expect(wildlifeView(wolf, start + 100)?.escapeFrom).toBeUndefined()
})

it('alerts a packmate at the call limit on a lethal hit and remembers only the reported position', () => {
    const { wolf, mate, skeleton, point, decide, strike } = encounter()
    mate.position = point(16 + wildlifeBehavior.callTiles * 16)
    strike(wolf, 1000)
    expect(wolf.alive).toBe(false)
    skeleton.position = point(-64)
    decide(start + 50)
    expect(wildlifeView(mate, start + 50)?.visible).toBeUndefined()
    expect(wildlifeView(mate, start + 50)?.call?.point).toEqual(point(0))
    expect(pursuits.get(mate)).toBeUndefined()
    decide(start + wildlifeBehavior.callDurationMs)
    expect(
        wildlifeView(mate, start + wildlifeBehavior.callDurationMs)?.call
    ).toBeUndefined()
})

it('counts a blocked blow but excludes other packs and wolves outside call range', () => {
    const { wolf, mate, skeleton, point, decide, strike, room } = encounter()
    const outsider = required(
        [...room.characterIds()]
            .map(room.getCharacter)
            .find(
                (actor) =>
                    actor?.archetype === 'wolf' &&
                    actor.spawnLocationId !== wolf.spawnLocationId
            )
    )
    outsider.locationId = wolf.locationId
    outsider.position = point(32)
    mate.position = point(17 + wildlifeBehavior.callTiles * 16)
    wolf.mana = 10
    wolf.abilities.barrier = { expiresAt: start + 5000, practiced: false }
    expect(strike()).toMatchObject({ hpDamage: 0, absorbed: 1 })
    mate.position = point(48)
    decide(start + 50)
    expect(wildlifeView(wolf, start + 50)?.visible).toBe(skeleton)
    expect(wildlifeView(mate, start + 50)?.escapeFrom).toBe(skeleton)
    prepareWildlifePerception(room, [outsider, skeleton], start + 50)
    expect(wildlifeView(outsider, start + 50)?.escapeFrom).toBe(skeleton)
})

it('does not turn a hare kill into a defense call or feed a nearby wolf', () => {
    const { wolf, mate, hare, skeleton, decide, strike } = encounter()
    wolf.satietyReserveMs = 1
    strike(hare, 1000)
    decide()
    expect(hare.alive).toBe(false)
    expect(wolf.satietyReserveMs).toBe(1)
    expect(wildlifeView(mate, start)?.escapeFrom).toBe(skeleton)
})
