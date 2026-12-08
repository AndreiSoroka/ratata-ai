import {
    INVENTORY_CAPACITY,
    MASTERY_XP_SCALE,
    masteryTotalExperience,
    SATIETY_DURATION_MS,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { GameCharacter } from '../src/game/character'
import { satietyPoints } from '../src/game/characterHunger'
import { advanceRevive, beginRevive } from '../src/game/characterLife'
import { syncAbilityConstellations } from '../src/game/constellations'
import { countInventoryItem, createItemInstance } from '../src/game/inventory'
import { lastEatenSlimeAlly } from '../src/game/slimeMealMemory'
import { roomLifeFixture } from './graveTestHelpers'

const now = 10_000

function fixture() {
    const f = roomLifeFixture()
    const inventory = f.world.get(f.hero.locationId).inventory
    const kaplya = new GameCharacter({
        archetype: 'slime',
        controllerKind: 'scripted',
        faction: 'peaceful',
        id: 'npc_magic_slime_1',
        locationId: f.hero.locationId,
        nickname: 'Капля',
        spawnPosition: f.hero.position,
    })
    f.characters.set(kaplya.id, kaplya)
    return { ...f, inventory, kaplya }
}

function fall(f: ReturnType<typeof fixture>, target = f.hero, ally = true) {
    target.applyDamage(target.hp, now)
    f.inventory.dropLootForDeaths(
        [{ kind: 'death', targetId: target.id }],
        () => target,
        () => ally
    )
    return `corpse:${target.id}:1`
}

it('ends a revivable ally, moves real loot once and retains blocked items on the ground', () => {
    const f = fixture()
    f.kaplya.satietyReserveMs = SATIETY_DURATION_MS / 4
    f.kaplya.inventory.push(
        ...Array.from({ length: INVENTORY_CAPACITY - 1 }, () =>
            createItemInstance('food')
        )
    )
    const boots = createItemInstance('boots')
    const sword = createItemInstance('old_sword')
    f.hero.inventory.push(boots)
    f.hero.equipment.weapon = sword
    f.hero.progression.masteries.blade.level = 3
    f.hero.progression.masteries.blade.experience = 23n

    const corpse = fall(f)
    expect(f.hero.reviveUntil).toBeGreaterThan(now + 5_000)
    expect(lastEatenSlimeAlly(f.kaplya)).toBeUndefined()
    expect(f.life.slimeCorpses(f.kaplya)).toEqual([
        { id: corpse, position: f.hero.position },
    ])
    expect(f.life.eatSlimeCorpse(f.kaplya, corpse, now + 5_000)).toBeDefined()
    expect(satietyPoints(f.kaplya)).toBe(75)

    expect(f.hero.reviveUntil).toBe(0)
    expect(f.hero.respawnAt).toBe(0)
    expect(f.characters.has(f.hero.id)).toBe(false)
    expect(f.connections.get(f.socket)).toBeUndefined()
    expect(f.events).toContainEqual({
        kind: 'permadeath',
        actorId: f.hero.id,
    })
    expect(f.kaplya.inventory.at(-1)?.instanceId).toBe(boots.instanceId)
    expect(f.inventory.snapshotItems()).toContainEqual(
        expect.objectContaining({ itemId: sword.itemId })
    )
    expect(f.gold.get(f.kaplya.id)).toBe(37)
    expect(f.gold.get(f.hero.id)).toBe(0)
    const mastery = f.kaplya.progression.masteries.slime
    expect(masteryTotalExperience(mastery.level) + mastery.experience).toBe(
        masteryTotalExperience(3) + 23n + 150n * MASTERY_XP_SCALE
    )
    expect(lastEatenSlimeAlly(f.kaplya)).toEqual({
        victimId: f.hero.id,
        victimName: f.hero.nickname,
        eatenAt: now + 5_000,
    })
    expect(f.life.eatSlimeCorpse(f.kaplya, corpse, now + 5_000)).toBeUndefined()
    expect(satietyPoints(f.kaplya)).toBe(75)
    expect(f.inventory.snapshotItems()).toHaveLength(1)
})

it('loses the meal when resurrection resolves first', () => {
    const f = fixture()
    const caster = new GameCharacter({
        archetype: 'human',
        controllerKind: 'network_player',
        faction: 'peaceful',
        heroClass: 'cleric',
        id: 'cleric',
        locationId: f.hero.locationId,
        nickname: 'cleric',
        spawnPosition: f.hero.position,
    })
    f.characters.set(caster.id, caster)
    const corpse = fall(f)
    expect(
        beginRevive(caster, f.hero, now + 1_000, f.context(caster, now + 1_000))
    ).toBe(true)
    advanceRevive(
        caster,
        () => f.hero,
        now + 5_000,
        () => 0
    )
    expect(f.hero.alive).toBe(true)
    expect(f.life.eatSlimeCorpse(f.kaplya, corpse, now + 5_000)).toBeUndefined()
    expect(lastEatenSlimeAlly(f.kaplya)).toBeUndefined()
    expect(f.gold.get(f.hero.id)).toBe(37)
})

it('settles an existing skeleton body and cancels its pending return', () => {
    const f = fixture()
    const skeleton = new GameCharacter({
        archetype: 'skeleton',
        controllerKind: 'mob1',
        faction: 'monsters',
        id: 'skeleton',
        locationId: f.hero.locationId,
        nickname: 'skeleton',
        spawnPosition: f.hero.position,
    })
    f.characters.set(skeleton.id, skeleton)
    const corpse = fall(f, skeleton, false)
    expect(f.inventory.corpseAwaitingReturn(corpse)).toBe(true)
    expect(f.life.eatSlimeCorpse(f.kaplya, corpse, now + 5_000)).toBeDefined()
    expect(f.inventory.corpseAwaitingReturn(corpse)).toBe(false)
    expect(f.kaplya.inventory.map(({ itemId }) => itemId)).toEqual(['bone'])
    expect(f.inventory.advanceCorpseReturns(now + 60_000)).toEqual([])
    expect(skeleton.alive).toBe(false)
    expect(f.characters.has(skeleton.id)).toBe(false)
    expect(lastEatenSlimeAlly(f.kaplya)).toBeUndefined()
})

it('allows a spring slime corpse to be eaten without resetting its scheduled respawn', () => {
    const f = fixture()
    const slime = new GameCharacter({
        archetype: 'slime',
        controllerKind: 'mob1',
        id: 'spring-slime',
        nickname: 'Spring slime',
        locationId: f.hero.locationId,
        spawnPosition: f.hero.position,
        dungeonSpringHome: { sourceId: 'spring', dungeonId: 'cave', floor: 1 },
        revivable: false,
    })
    f.characters.set(slime.id, slime)
    const corpse = fall(f, slime, false)
    slime.queueRespawn(now, 15_000)
    expect(f.life.eatSlimeCorpse(f.kaplya, corpse, now + 5_000)).toBeDefined()
    expect(f.life.eatSlimeCorpse(f.kaplya, corpse, now + 5_000)).toBeUndefined()
    expect(f.characters.get(slime.id)).toBe(slime)
    expect(slime.respawnAt).toBe(now + 600_000)
    slime.tickTimedState(now + 600_000)
    expect(slime.alive).toBe(true)
})

it('breaks a bound heart even after ordinary death loot has settled', () => {
    const f = fixture()
    const chest = f.inventory.containers.ritualChest('chest_forest_1')
    if (chest === undefined) {
        throw new Error('Expected the ritual chest')
    }
    f.hero.position = { x: chest.position.x + 16, y: chest.position.y }
    f.kaplya.position = { ...f.hero.position }
    f.hero.progression.masteries.prayer_grave.level = 9
    f.hero.abilities.known.add('pray_grave')
    syncAbilityConstellations(f.hero)
    f.life.useHeart(f.hero, chest.id, f.context(f.hero, now))
    expect(f.hero.lichHeartBound).toBe(true)

    const corpse = fall(f)
    f.advance(now + 60_000)
    expect(f.hero.lichReturnAt).toBe(now + 600_000)
    expect(f.inventory.snapshotChests()).toContainEqual(
        expect.objectContaining({ id: corpse })
    )
    expect(f.life.eatSlimeCorpse(f.kaplya, corpse, now + 60_000)).toBeDefined()
    expect(f.inventory.snapshotChests()).not.toContainEqual(
        expect.objectContaining({ id: corpse })
    )
    expect(f.hero.lichHeartBound).toBe(false)
    expect(f.hero.lichReturnAt).toBeUndefined()
    f.advance(now + 600_000)
    expect(f.characters.has(f.hero.id)).toBe(false)
    expect(f.events).not.toContainEqual(
        expect.objectContaining({ kind: 'revive', targetId: f.hero.id })
    )
})

it('keeps the part of a stack that fits and leaves the rest by the eaten body', () => {
    const f = fixture()
    f.kaplya.inventory.push(
        ...Array.from({ length: INVENTORY_CAPACITY - 1 }, () =>
            createItemInstance('food')
        )
    )
    f.hero.inventory.push(createItemInstance('herbs', 3))
    const corpse = fall(f)
    expect(f.life.eatSlimeCorpse(f.kaplya, corpse, now + 5_000)).toBeDefined()
    expect(countInventoryItem(f.kaplya.inventory, 'herbs')).toBe(1)
    expect(f.inventory.snapshotItems()).toContainEqual(
        expect.objectContaining({ itemId: 'herbs', quantity: 2 })
    )
})
