import {
    ABILITY_DEFINITIONS,
    type GameEventPayload,
    type WorldCombatTarget,
} from '@my-game-ratata/contracts'
import { expect, it, vi } from 'vitest'

import { handleAbilityCommand } from '../src/game/abilityCommands'
import type { GameCharacter } from '../src/game/character'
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
import { GraveSpawns } from '../src/game/graveSpawns'
import { createItemInstance } from '../src/game/inventory'
import { advanceCharacter } from '../src/game/movement'
import { handleMovementCommand } from '../src/game/movementActions'
import {
    abilityContext,
    abilityHero,
    resolveTestSpells,
} from './abilityTestHelpers'

const sparkHitAt = 1000 + ABILITY_DEFINITIONS.spark.windupMs
const nextSparkAt = 1000 + ABILITY_DEFINITIONS.spark.cooldownMs

function setup() {
    const actor = abilityHero('arcanist'),
        target = abilityHero('vanguard')
    actor.facing = 'right'
    target.position = { x: 150, y: 100 }
    Object.assign(target, { faction: 'monsters' })
    const characters = [actor, target]
    const context = abilityContext(characters)
    const graves = new GraveSpawns()
    context.graves = {
        get: (id) => graves.get(id),
        list: (id) => graves.snapshot(id),
        damage: (id, amount, now) => graves.damage(id, amount, now),
        purify: (id, now) => graves.purify(id, now),
        contributePurification: (id: string, receiptId: string, at: number) =>
            graves.contributePurification(id, receiptId, at),
    }
    const attack = (
        now: number,
        targetId?: string,
        target?: WorldCombatTarget
    ) => ({
        actor,
        targets: characters,
        targetId,
        target,
        now,
        graves: context.graves,
        navigation: context.navigation,
        tileSize: 16,
        random: () => 0.5,
        respawnDelayMsFor: () => 15_000,
    })
    context.requestAbilityAttack = (_actor, targetId, id, now, target) =>
        attemptAbilityAttack(attack(now, targetId, target), id)
    const spark = (
        now = 1000,
        reference: { targetId?: string; target?: WorldCombatTarget } = {}
    ) =>
        handleAbilityCommand(
            actor,
            { type: 'use_ability', abilityId: 'spark', ...reference },
            { ...context, now }
        )
    return { actor, target, characters, context, graves, attack, spark }
}

it('uses a real melee weapon and no mana for the arcanist basic attack', () => {
    const f = setup(),
        sword = createItemInstance('simple_sword')
    f.actor.equipment.weapon = sword
    const mana = f.actor.mana,
        energy = f.actor.energy
    expect(f.actor.config.basicAttackKind).toBe('melee')
    expect(attemptAttack(f.attack(1000, f.target.id))).toEqual([])
    expect(f.actor.energy).toBe(energy)
    f.target.position.x = 112
    expect(attemptAttack(f.attack(1000, f.target.id))[0]).toMatchObject({
        kind: 'attack',
        targetId: f.target.id,
    })
    expect(f.actor.pendingAttack?.hitAt).toBe(1050)
    expect(f.actor.mana).toBe(mana)
    expect(resolvePendingAttackHit(f.attack(1050))).toContainEqual(
        expect.objectContaining({ kind: 'damage', damageKind: 'physical' })
    )
    expect(sword.durability).toBe(199)
    expect(f.actor.progression.masteries.blade.experience).toBeGreaterThan(0n)
})

it('casts forward Spark into empty space with its own costs and a server-pinned 80px trajectory', () => {
    const f = setup()
    f.target.position.x = 95
    const skills = structuredClone(f.actor.progression.masteries)
    const { actionId, ...event } = f.spark()[0] ?? {}
    expect(typeof actionId).toBe('string')
    expect(event).toEqual({
        kind: 'attack',
        phase: 'started',
        durationMs: 1200,
        actorId: f.actor.id,
        abilityId: 'spark',
        attackOrigin: 'ability',
        delivery: 'magic',
        attackGeometry: {
            kind: 'rectangles',
            zones: [
                {
                    minX: 100,
                    minY: 84,
                    maxX: 180,
                    maxY: 116,
                    ownerId: f.actor.id,
                },
            ],
        },
    })
    expect(f.actor.facing).toBe('right')
    expect(f.actor.mana).toBe(64)
    expect(f.actor.energy).toBe(95)
    expect(resolvePendingAttackHit(f.attack(sparkHitAt - 1))).toEqual([])
    expect(resolvePendingAttackHit(f.attack(sparkHitAt))).toEqual([
        expect.objectContaining({
            kind: 'attack',
            phase: 'completed',
            actionId,
            projectile: {
                origin: { x: 100, y: 100 },
                endpoint: { x: 180, y: 100 },
                halfWidth: 16,
            },
        }),
        expect.objectContaining({
            kind: 'miss',
            hitQuality: 'miss',
            abilityId: 'spark',
        }),
    ])
    expect(f.actor.progression.masteries).toEqual(skills)
})

it.each(['character', 'grave'] as const)(
    'caps a missed Spark using the last visible %s position at release',
    (kind) => {
        const f = setup()
        const aim = { x: 180, y: 116 }
        const grave = { kind: 'grave', id: 'aimed-grave' } as const
        const reference =
            kind === 'character' ? { targetId: f.target.id } : { target: grave }
        f.target.position = { ...aim }
        f.graves.register(
            { id: grave.id, locationId: f.actor.locationId, position: aim },
            [],
            0
        )
        expect(f.spark(1000, reference)[0]).toMatchObject({
            kind: 'attack',
            phase: 'started',
        })

        f.target.position.x = 225
        f.graves.damage(grave.id, 100, sparkHitAt - 1)

        const events = resolvePendingAttackHit(f.attack(sparkHitAt))
        const release = events.find((event) => event.phase === 'completed')
        if (release?.projectile === undefined) {
            throw new Error('Missing Spark release')
        }
        const { origin, endpoint } = release.projectile
        expect(origin).toEqual({ x: 100, y: 100 })
        expect(
            Math.hypot(endpoint.x - origin.x, endpoint.y - origin.y)
        ).toBeCloseTo(ABILITY_DEFINITIONS.spark.range)
        expect((endpoint.y - origin.y) / (endpoint.x - origin.x)).toBeCloseTo(
            kind === 'character' ? 16 / 125 : 16 / 80
        )
        expect(events).toContainEqual(expect.objectContaining({ kind: 'miss' }))
    }
)

it('holds the caster in place until Spark releases and rejects dash during the channel', () => {
    const f = setup()
    f.spark()
    f.actor.setMoveInput({ x: -1, y: 0 })
    const advance = (now: number) =>
        advanceCharacter({
            character: f.actor,
            now,
            deltaMs: 50,
            navigation: f.context.navigation,
        })
    advance(sparkHitAt - 25)
    expect(f.actor.position).toEqual({ x: 100, y: 100 })
    expect(
        handleMovementCommand(f.actor, { type: 'dash' }, sparkHitAt - 1)
    ).toEqual([])
    expect(f.actor.movement.dashUntil).toBe(0)
    advance(sparkHitAt)
    expect(f.actor.position).toEqual({ x: 100, y: 100 })
    resolvePendingAttackHit(f.attack(sparkHitAt))
    advance(sparkHitAt + 50)
    expect(f.actor.position.x).toBeLessThan(100)
})

it.each([
    { x: 180, y: 116, hit: true },
    { x: 180.01, y: 100, hit: false },
    { x: 150, y: 116.01, hit: false },
    { x: 99, y: 100, hit: false },
])('respects the untargeted Spark corridor at ($x,$y)', ({ x, y, hit }) => {
    const f = setup()
    f.target.position = { x, y }
    f.spark()
    const events = resolvePendingAttackHit(f.attack(sparkHitAt))
    expect(events.some((event) => event.kind === 'damage')).toBe(hit)
    expect(events[0]?.projectile?.endpoint).toEqual({ x: 180, y: 100 })
})

it('stops Spark at walls and rejects missing resources before costs', () => {
    const f = setup()
    vi.spyOn(f.context.navigation, 'hasLineOfSight').mockReturnValue(false)
    expect(f.spark()[0]?.kind).toBe('attack')
    expect(resolvePendingAttackHit(f.attack(sparkHitAt))).toContainEqual(
        expect.objectContaining({
            kind: 'miss',
            hitQuality: 'miss',
            abilityId: 'spark',
        })
    )
    const mana = f.actor.mana
    f.actor.energy = 0
    expect(f.spark(nextSparkAt).every((event) => event.kind === 'notice')).toBe(
        true
    )
    expect(f.actor.mana).toBe(mana)
    expect(f.actor.pendingAttack).toBeUndefined()
})

it('hits only the nearest legal world or character target and never trains on stone', () => {
    const f = setup()
    f.graves.register(
        {
            id: 'near-grave',
            locationId: f.actor.locationId,
            position: { x: 120, y: 100 },
        },
        [],
        0
    )
    const skills = structuredClone(f.actor.progression.masteries)
    f.spark()
    expect(resolvePendingAttackHit(f.attack(sparkHitAt))).toContainEqual(
        expect.objectContaining({ kind: 'world_damage', amount: 1.25 })
    )
    expect(f.target.hp).toBe(f.target.maxHp)
    expect(f.actor.progression.masteries).toEqual(skills)
    f.target.position.x = 110
    f.spark(nextSparkAt)
    const events = resolvePendingAttackHit(
        f.attack(nextSparkAt + ABILITY_DEFINITIONS.spark.windupMs)
    )
    expect(events.filter((event) => event.kind === 'damage')).toHaveLength(1)
    expect(events.some((event) => event.kind === 'world_damage')).toBe(false)
    expect(f.graves.get('near-grave')?.hp).toBe(98.75)
})

it('keeps magic usable with a broken weapon while basic attacks require repair', () => {
    const f = setup(),
        sword = createItemInstance('simple_sword')
    sword.durability = 0
    f.actor.equipment.weapon = sword
    f.target.position.x = 112
    expect(attemptAttack(f.attack(1000, f.target.id))).toEqual([])
    expect(f.spark(1000, { targetId: f.target.id })[0]?.kind).toBe('attack')
    expect(resolvePendingAttackHit(f.attack(sparkHitAt))).toContainEqual(
        expect.objectContaining({ kind: 'damage' })
    )
    expect(sword.durability).toBe(0)
})

it('waits for the later of Spark and the shared fire cooldown without adding the pauses', () => {
    const f = setup()
    f.actor.abilities.known.add('fireball')
    f.target.position.x = 280
    handleAbilityCommand(
        f.actor,
        { type: 'use_ability', abilityId: 'fireball' },
        f.context
    )
    resolveTestSpells(f.actor, f.context, 2000)
    expect(f.actor.progression.spellAvailableAt).toBe(6000)
    expect(f.spark(2000)[0]?.kind).toBe('attack')
    resolvePendingAttackHit(f.attack(3200))
    const afterFirst = f.actor.mana
    f.actor.applyRegen(2300, false, true, 5500)
    expect(f.actor.mana).toBe(afterFirst)
    expect(f.spark(5500)[0]?.kind).toBe('attack')
    resolvePendingAttackHit(f.attack(6700))
    const afterSecond = f.actor.mana
    f.actor.applyRegen(1200, false, true, 6700)
    expect(f.actor.mana).toBe(afterSecond)
    f.actor.applyRegen(1000, false, true, 7700)
    expect(f.actor.mana).toBe(afterSecond + 2)
})

it('repeats untargeted Spark and waits silently for mana without gaining practice', () => {
    const f = setup(),
        events: GameEventPayload[] = []
    f.target.position.x = 95
    const skills = structuredClone(f.actor.progression.masteries)
    const world = {
        getCharacter: (id: string) =>
            f.characters.find((actor) => actor.id === id),
        navigationFor: () => f.context.navigation,
        abilityContextFor: (_actor: GameCharacter, now: number) => ({
            ...f.context,
            now,
        }),
        publishEvents: (next: GameEventPayload[]) => events.push(...next),
        requestAttack: () => undefined,
    }
    expect(
        setCharacterControl(
            f.actor,
            {
                type: 'auto_action',
                action: { kind: 'ability', abilityId: 'spark' },
            },
            world,
            1000
        )
    ).toBe(true)
    const { cooldownMs, energy } = ABILITY_DEFINITIONS.spark
    let now = 1000
    for (let shot = 0; shot < 11; shot++) {
        advanceCharacterControl(f.actor, world, now)
        now += cooldownMs
        f.actor.applyRegen(cooldownMs, false, true, now)
        resolvePendingAttackHit(f.attack(now))
    }
    expect(events.filter((event) => event.kind === 'attack')).toHaveLength(11)
    expect(f.actor.mana).toBe(4)
    expect(f.actor.energy).toBeCloseTo(100 - 11 * (energy - 1.2))
    advanceCharacterControl(f.actor, world, now)
    expect(snapshotControl(f.actor).waiting).toBe('resources')
    expect(events.filter((event) => event.kind === 'notice')).toHaveLength(0)
    expect(f.actor.progression.masteries).toEqual(skills)
    f.actor.applyRegen(1000, false, true, now + 1000)
    advanceCharacterControl(f.actor, world, now + 1000)
    expect(events.filter((event) => event.kind === 'attack')).toHaveLength(12)
    expect(f.actor.mana).toBe(0)
})
