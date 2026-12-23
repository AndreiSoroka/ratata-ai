import {
    ASTRAL_SATIETY_STAR,
    BAKED_ITEM_IDS,
    BAKED_SATIETY_DURATION_MS,
    CENTER_LOCATION_ID,
    ITEM_DEFINITIONS,
    MAX_SATIETY,
    SATIETY_DURATION_MS,
} from '@my-game-ratata/contracts'
import { afterEach, expect, it, vi } from 'vitest'

import { GameCharacter } from '../src/game/character'
import {
    advanceCharacterSatiety,
    bakedSatietyUntil,
    refreshAstralSatiety,
    restoreSatiety,
    satietyNeedsFood,
    satietyPoints,
} from '../src/game/characterHunger'
import { restoreCharacter } from '../src/game/characterRecovery'
import { canAwardDefeatTrophy } from '../src/game/damageEvents'
import { applyEnvironmentalPoisonDamage } from '../src/game/environmentalPoisonDamage'
import { eatInventoryItem } from '../src/game/foodRecovery'
import { herbContact } from '../src/game/herbPoison'
import { createItemInstance } from '../src/game/inventory'
import { npcLootIntention } from '../src/game/npcLootPolicy'
import { tryPondPoison } from '../src/game/pondPoison'
import { applySlimeMeleeEffects } from '../src/game/slimePoison'
import { creditSlimeHerb } from '../src/game/slimeProgression'
import { abilityContext } from './abilityTestHelpers'
import { createCityTestRoom } from './cityRoomFixture'
import { joinScenarioRoom } from './scenarioRoomHelpers'

const pointMs = SATIETY_DURATION_MS / MAX_SATIETY
const navigation = abilityContext([]).navigation

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

it('freezes the gameplay clock while empty and preserves the same reserve on rejoin', () => {
    vi.stubGlobal('Bun', { env: {} })
    vi.useFakeTimers()
    let wallNow = 1000
    const room = createCityTestRoom(undefined, {
        worldClock: () => wallNow,
        emptyWorldMode: 'paused_when_empty',
    })
    room.start()
    try {
        const owner = joinScenarioRoom(room, 'Hungry Traveler')
        wallNow += pointMs * 50
        vi.advanceTimersByTime(50)
        const snapshot = () =>
            room.snapshot(
                room.gameplayNow(),
                CENTER_LOCATION_ID,
                owner.actor.id
            )
        expect(
            snapshot().characters.find(({ id }) => id === owner.actor.id)
                ?.resources.satiety
        ).toBe(50)
        expect(
            room
                .snapshot(room.gameplayNow(), CENTER_LOCATION_ID)
                .characters.find(({ id }) => id === owner.actor.id)?.resources
        ).not.toHaveProperty('satiety')

        room.handleClose(owner.socket)
        wallNow += SATIETY_DURATION_MS * 2
        vi.advanceTimersByTime(50)
        expect(owner.actor.alive).toBe(true)
        const resumed = joinScenarioRoom(room, 'Hungry Traveler')
        expect(resumed.actor).toBe(owner.actor)
        expect(satietyPoints(resumed.actor)).toBe(50)

        wallNow += pointMs * 50 - 1
        vi.advanceTimersByTime(50)
        expect(satietyPoints(resumed.actor)).toBe(1)
        expect(resumed.actor.alive).toBe(true)
        wallNow++
        vi.advanceTimersByTime(50)
        expect(satietyPoints(resumed.actor)).toBe(0)
        expect(resumed.actor.alive).toBe(false)
        expect(canAwardDefeatTrophy(resumed.actor)).toBe(false)

        wallNow += 50
        vi.advanceTimersByTime(50)
        const deaths = resumed.sent.filter(
            (message) =>
                message.type === 'event' &&
                message.event.kind === 'death' &&
                message.event.targetId === resumed.actor.id
        )
        expect(deaths).toHaveLength(1)
        expect(resumed.actor.deathSequence).toBe(1)
    } finally {
        room.stop()
    }
})

it('keeps an Echo vulnerable to starvation while the empty world is running', () => {
    vi.stubGlobal('Bun', { env: {} })
    vi.useFakeTimers()
    let wallNow = 1000
    const room = createCityTestRoom(undefined, {
        worldClock: () => wallNow,
        emptyWorldMode: 'online_ai',
    })
    room.start()
    try {
        const owner = joinScenarioRoom(room, 'Hungry Echo')
        room.handleClose(owner.socket)
        const echo = owner.actor
        expect(echo.connected).toBe(false)
        expect(echo.soul.kind).toBe('echo')

        wallNow += SATIETY_DURATION_MS - pointMs
        vi.advanceTimersByTime(50)
        expect(satietyPoints(echo)).toBe(1)
        expect(echo.alive).toBe(true)

        wallNow += pointMs
        vi.advanceTimersByTime(50)
        expect(satietyPoints(echo)).toBe(0)
        expect(echo.alive).toBe(false)
        expect(echo.deathSequence).toBe(1)
    } finally {
        room.stop()
    }
})

it('uses a one-hour wolf reserve for hunger, meals and delayed starvation', () => {
    const wolf = character('hunter', 'wolf')
    const world = hungerWorld(wolf)
    const minute = 60_000
    expect(satietyPoints(wolf)).toBe(100)
    advanceCharacterSatiety(wolf, 45 * minute - 1, world)
    expect(satietyNeedsFood(wolf)).toBe(false)
    advanceCharacterSatiety(wolf, 45 * minute, world)
    expect(satietyPoints(wolf)).toBe(25)
    expect(satietyNeedsFood(wolf)).toBe(true)
    expect(restoreSatiety(wolf, 100)).toBe(true)
    expect(satietyPoints(wolf)).toBe(100)
    advanceCharacterSatiety(wolf, 105 * minute - 1, world)
    expect(wolf.alive).toBe(true)
    advanceCharacterSatiety(wolf, 105 * minute, world)
    expect(wolf.alive).toBe(false)
    expect(canAwardDefeatTrophy(wolf)).toBe(false)
})

it('resets even a full stomach to one minute of food on revival', () => {
    const actor = character('full')
    const world = hungerWorld(actor)
    restoreCharacter(actor, 1000, false)
    expect(satietyPoints(actor)).toBe(5)
    advanceCharacterSatiety(actor, 60_999, world)
    expect(actor.alive).toBe(true)
    advanceCharacterSatiety(actor, 61_000, world)
    expect(actor.alive).toBe(false)
})

it('restores a positive reserve on revival and fills it on a spawn reset', () => {
    const actor = character('hungry-slime', 'slime')
    const world = hungerWorld(actor)
    advanceCharacterSatiety(actor, SATIETY_DURATION_MS, world)
    expect(actor.alive).toBe(false)
    const now = SATIETY_DURATION_MS + 1000
    restoreCharacter(actor, now, false)
    expect(satietyPoints(actor)).toBe(5)
    advanceCharacterSatiety(actor, now + pointMs, world)
    expect(satietyPoints(actor)).toBe(4)
    restoreCharacter(actor, now + pointMs, true)
    expect(satietyPoints(actor)).toBe(100)
})

it('pauses Astral Satiety at the inclusive range boundary and resumes across travel and skeleton death', () => {
    const actor = character('astral-holder')
    const skeleton = character('unbound-skeleton', 'skeleton')
    const world = hungerWorld(actor, skeleton)
    actor.progression.constellations.opened.add(ASTRAL_SATIETY_STAR)
    skeleton.position.x += navigation.grid.tileWidth * 5 + 1
    advanceCharacterSatiety(actor, pointMs, world)
    expect(satietyPoints(actor)).toBe(99)

    skeleton.position.x--
    refreshAstralSatiety(actor, world)
    advanceCharacterSatiety(actor, pointMs * 2, world)
    expect(satietyPoints(actor)).toBe(99)
    skeleton.locationId = 'map-2-3'
    refreshAstralSatiety(actor, world)
    advanceCharacterSatiety(actor, pointMs * 3, world)
    expect(satietyPoints(actor)).toBe(98)

    actor.locationId = skeleton.locationId
    refreshAstralSatiety(actor, world)
    advanceCharacterSatiety(actor, pointMs * 4, world)
    expect(satietyPoints(actor)).toBe(98)
    skeleton.applyDamage(skeleton.hp, pointMs * 4)
    refreshAstralSatiety(actor, world)
    advanceCharacterSatiety(actor, pointMs * 5, world)
    expect(satietyPoints(actor)).toBe(97)
    expect(skeleton.snapshot(pointMs * 5).resources).not.toHaveProperty(
        'satiety'
    )
})

it('lets an autonomous actor conserve food until hunger alone justifies eating', () => {
    const actor = character('scripted-resident')
    actor.inventory.push(createItemInstance('food'))
    const world = hungerWorld(actor)
    advanceCharacterSatiety(actor, pointMs * 75 - 1, world)
    expect(npcLootIntention(actor)).toBeUndefined()
    advanceCharacterSatiety(actor, pointMs * 75, world)
    expect(npcLootIntention(actor)).toMatchObject({ action: 'eat' })
})

it.each(BAKED_ITEM_IDS)(
    'grants owner-only Satiety from fresh %s at full reserves',
    (itemId) => {
        const actor = character('full-resident')
        const at = 100
        const pastry = createItemInstance(itemId)
        actor.inventory.push(pastry)
        expect(satietyPoints(actor)).toBe(MAX_SATIETY)
        expect(eatInventoryItem(actor, pastry.instanceId, at)).toContainEqual(
            expect.objectContaining({ kind: 'item_eat', itemId, amount: 0 })
        )
        expect(actor.inventory).toHaveLength(0)
        expect(actor.snapshot(at)).toHaveProperty(
            'bakedSatietyUntil',
            at + BAKED_SATIETY_DURATION_MS
        )
        expect(actor.snapshot(at, false)).not.toHaveProperty(
            'bakedSatietyUntil'
        )
        expect(actor.snapshot(at, false)).not.toHaveProperty(
            'canGainBakedSatiety'
        )
    }
)

it('preserves elapsed protection through refresh and resumes charging at its exact deadline', () => {
    const actor = character('refreshed-resident')
    const world = hungerWorld(actor)
    const bread = createItemInstance('bread')
    const rusks = createItemInstance('rusks')
    actor.inventory.push(bread, rusks)
    advanceCharacterSatiety(actor, 1000, world)
    eatInventoryItem(actor, bread.instanceId, 1000)
    eatInventoryItem(actor, rusks.instanceId, 100_000)
    const expiresAt = 100_000 + BAKED_SATIETY_DURATION_MS
    expect(bakedSatietyUntil(actor, expiresAt - 1)).toBe(expiresAt)
    expect(bakedSatietyUntil(actor, expiresAt)).toBeUndefined()
    expect(advanceCharacterSatiety(actor, expiresAt + 500, world)).toEqual([])
    expect(actor.satietyReserveMs).toBe(SATIETY_DURATION_MS - 500)
})

it('charges elapsed hunger before restoring the reserve from a meal between ticks', () => {
    const actor = character('between-ticks')
    const world = hungerWorld(actor)
    const bread = createItemInstance('bread')
    actor.inventory.push(bread)

    advanceCharacterSatiety(actor, 100, world)
    eatInventoryItem(actor, bread.instanceId, 120)
    advanceCharacterSatiety(actor, 150, world)

    expect(actor.satietyReserveMs).toBe(SATIETY_DURATION_MS)
})

it('does not grant pastry protection from apples, spoiled or expired items', () => {
    const actor = character('fresh-food-only')
    const apple = createItemInstance('food')
    const spoiled = createItemInstance('spoiled_food')
    const expired = { ...createItemInstance('bread'), expiresAt: 10 }
    actor.hp -= 10
    actor.inventory.push(apple, spoiled, expired)
    expect(eatInventoryItem(actor, apple.instanceId, 10)).not.toHaveLength(0)
    expect(eatInventoryItem(actor, spoiled.instanceId, 10)).toHaveLength(0)
    expect(eatInventoryItem(actor, expired.instanceId, 10)).toHaveLength(0)
    expect(bakedSatietyUntil(actor, 10)).toBeUndefined()
})

it.each(['pond', 'herb', 'slime'] as const)(
    'ends protection on confirmed %s poison',
    (source) => {
        const actor = character('poisoned-resident')
        const world = hungerWorld(actor)
        const at = 100
        const poisonAt = 1000
        const pastry = createItemInstance('bread')
        actor.inventory.push(pastry)
        eatInventoryItem(actor, pastry.instanceId, at)
        if (source === 'pond') {
            expect(tryPondPoison(actor, true, poisonAt, () => 1)).toBe(false)
            expect(bakedSatietyUntil(actor, poisonAt)).toBe(
                at + BAKED_SATIETY_DURATION_MS
            )
            expect(tryPondPoison(actor, true, poisonAt, () => 0)).toBe(true)
        } else if (source === 'herb') {
            herbContact(actor, poisonAt, 0)
        } else {
            const slime = character('venom', 'slime')
            creditSlimeHerb(slime, 'poisonous', 'herb', 0)
            applySlimeMeleeEffects(slime, actor, poisonAt)
        }
        expect(bakedSatietyUntil(actor, poisonAt)).toBeUndefined()
        expect(actor.snapshot(poisonAt)).not.toHaveProperty(
            'canGainBakedSatiety'
        )
        advanceCharacterSatiety(actor, poisonAt + 500, world)
        expect(actor.satietyReserveMs).toBe(SATIETY_DURATION_MS - at - 500)
    }
)

it.each([true, false])(
    'lets poison win at the same instant (meal first: %s)',
    (foodFirst) => {
        const actor = character('poisoned-at-meal')
        const pastry = createItemInstance('bread')
        actor.inventory.push(pastry)
        const eat = () => eatInventoryItem(actor, pastry.instanceId, 50)
        const poison = () => applyEnvironmentalPoisonDamage(actor, 1, 50, 'hit')
        if (foodFirst) {
            eat()
            poison()
        } else {
            poison()
            eat()
        }
        expect(bakedSatietyUntil(actor, 50)).toBeUndefined()
        expect(actor.inventory).toHaveLength(0)
        const next = createItemInstance('bread')
        actor.inventory.push(next)
        eatInventoryItem(actor, next.instanceId, 51)
        expect(bakedSatietyUntil(actor, 51)).toBe(
            51 + BAKED_SATIETY_DURATION_MS
        )
    }
)

it('charges the rest of a delayed hunger tick after consuming a real emergency meal', () => {
    const actor = character('hungry-resident')
    const world = hungerWorld(actor)
    const apple = createItemInstance('food')
    actor.satietyReserveMs = pointMs * 2
    actor.inventory.push(apple)
    const restored = (ITEM_DEFINITIONS.food.restoreSatiety ?? 0) * pointMs
    const rescue = vi.fn((at: number) =>
        eatInventoryItem(actor, apple.instanceId, at)
    )

    const events = advanceCharacterSatiety(
        actor,
        restored + 2 * pointMs,
        world,
        rescue
    )
    expect(rescue.mock.calls).toEqual([[pointMs], [restored + pointMs]])
    expect(events.map(({ kind }) => kind)).toEqual([
        'item_eat',
        'death',
        'notice',
    ])
    expect(actor.inventory).toHaveLength(0)
    expect(actor.satietyReserveMs).toBe(0)
})

function character(
    id: string,
    archetype: GameCharacter['archetype'] = 'human'
): GameCharacter {
    return new GameCharacter({
        id,
        nickname: id,
        archetype,
        controllerKind: 'scripted',
        spawnPosition: { x: 100, y: 100 },
        spawnedAt: 0,
    })
}

function hungerWorld(...actors: GameCharacter[]) {
    return {
        charactersFor: () => actors,
        navigationFor: () => navigation,
    }
}
