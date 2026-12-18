import {
    CENTER_LOCATION_ID,
    GRAVE_PURIFY_STEPS,
    HERO_REVIVAL_WINDOW_MS,
    type MarketClientMessage,
} from '@my-game-ratata/contracts'
import { afterEach, expect, it, vi } from 'vitest'

import { handleAbilityCommand } from '../src/game/abilityCommands'
import { GameCharacter } from '../src/game/character'
import { advanceRevive } from '../src/game/characterLife'
import { clericPatrolRules } from '../src/game/cityResidents'
import { ClericController } from '../src/game/clericController'
import { environmentalDeathEvent } from '../src/game/damageEvents'
import { advanceCharacter } from '../src/game/movement'
import type { GameRoom } from '../src/game/room'
import { abilityHero } from './abilityTestHelpers'
import { createCityTestRoom } from './cityRoomFixture'
import { required } from './containerTestHelpers'
import { graveCombatFixture } from './graveCombatFixture'
import { joinScenarioRoom } from './scenarioRoomHelpers'

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

it('uses the entire rescue window for city NPCs, with no free returns or trade from a dead merchant', () => {
    vi.stubGlobal('Bun', { env: {} })
    vi.useFakeTimers()
    vi.setSystemTime(1000)
    let now = 1000
    const room = createCityTestRoom(undefined, {
        worldClock: () => now,
        initialBellState: 'active',
    })
    room.start()
    try {
        const { actor } = joinScenarioRoom(room, 'Witness')
        const people = [
            'npc_cleric_1',
            'npc_merchant_1',
            'npc_friendly_girl_1',
            'npc_scholar_1',
            'npc_veteran_1',
            'npc_farmer_1',
        ].map((id) => required(room.getCharacter(id)))
        const trader = required(people[1])
        actor.position = { ...trader.position }
        const adventure = room.adventureForWorkers()
        adventure.grantGoldOnce(actor.id, 100, 'test')
        const buy = (requestId: string) => {
            const row = required(
                adventure.economy
                    .snapshot(CENTER_LOCATION_ID, now)
                    ?.rows.find(({ itemId }) => itemId === 'torch')
            )
            const message: MarketClientMessage = {
                type: 'market_trade',
                npcId: trader.id,
                itemId: 'torch',
                side: 'buy',
                expectedTotal: required(row.buyPrice),
                quantity: 1,
                requestId,
            }
            return room.requestAdventure(actor, message, room.gameplayNow())
                .accepted
        }
        expect(buy('alive')).toBe(true)
        const start = room.gameplayNow()
        // Isolate normal expiry from the separate slime-consumes-a-corpse rule.
        required(room.getCharacter('npc_magic_slime_1')).lockAction(
            start,
            HERO_REVIVAL_WINDOW_MS + 1
        )
        for (const npc of people) {
            npc.applyDamage(npc.hp, start)
            room.publishEvents([environmentalDeathEvent(npc, start)])
            expect(npc.reviveUntil).toBe(start + HERO_REVIVAL_WINDOW_MS)
            expect(npc.respawnPolicy).toBe('none')
        }
        const tick = (elapsed: number) => {
            now += elapsed
            vi.advanceTimersByTime(50)
        }
        tick(15_000)
        expect(buy('fallen')).toBe(false)
        const bodies = () =>
            room
                .snapshot(room.gameplayNow(), CENTER_LOCATION_ID, actor.id)
                .chests.filter(
                    (chest) => chest.corpse?.characterId === trader.id
                )
        expect(bodies()).toHaveLength(0)
        tick(HERO_REVIVAL_WINDOW_MS - 15_001)
        for (const npc of people) {
            expect(room.getCharacter(npc.id)).toBe(npc)
            expect(npc.alive).toBe(false)
        }
        tick(1)
        expect(buy('retired')).toBe(false)
        expect(bodies()).toHaveLength(1)
        const view = room.snapshot(
            room.gameplayNow(),
            CENTER_LOCATION_ID,
            actor.id
        )
        for (const npc of people) {
            expect(room.getCharacter(npc.id)).toBeUndefined()
            expect(
                view.graves?.filter(({ id }) => id === `final:${npc.id}`)
            ).toHaveLength(1)
        }
    } finally {
        room.stop()
    }
})

it('walks an authored city circuit and rests at the chapel for a minute between rounds', () => {
    vi.stubGlobal('Bun', { env: {} })
    const room = createCityTestRoom()
    try {
        const actor = required(room.getCharacter('npc_cleric_1'))
        const controller = new ClericController()
        const navigation = room.navigationFor(actor)
        const anchors = required(navigation.grid.cityAnchors)
        let now = 1000
        const update = () => controller.update(actor, room, now)
        update()
        now += 59_999
        update()
        expect(actor.hasPath()).toBe(false)
        now += 1
        update()
        for (const dest of [
            ...clericPatrolRules.stops.map((id) => anchors[id]),
            actor.spawnPosition,
        ]) {
            expect(actor.path.at(-1)).toEqual(dest)
            const limit = now + 30_000
            while (actor.hasPath() && now < limit) {
                now += 50
                advanceCharacter({
                    character: actor,
                    navigation,
                    now,
                    deltaMs: 50,
                })
            }
            expect(actor.position).toEqual(dest)
            update()
        }
        expect(actor.hasPath()).toBe(false)
        now += 59_999
        update()
        expect(actor.hasPath()).toBe(false)
        now += 1
        update()
        expect(actor.path.at(-1)).toEqual(anchors[clericPatrolRules.stops[0]])
    } finally {
        room.stop()
    }
})

function fixture() {
    const f = graveCombatFixture('cleric')
    const vera = new GameCharacter({
        id: 'npc_cleric_1',
        nickname: 'Вера',
        archetype: 'human',
        controllerKind: 'scripted',
        heroClass: 'cleric',
        faction: 'peaceful',
        spawnPosition: { x: 100, y: 100 },
    })
    const patient = abilityHero('vanguard', 'humanoid', 'scripted')
    f.characters.push(vera, patient)
    const controller = new ClericController()
    const world = {
        ...f.world,
        requestAbility: (actor, message, now) =>
            handleAbilityCommand(actor, message, { ...f.context, now }),
    } satisfies Pick<GameRoom, 'requestAbility'> & typeof f.world
    const update = (now: number) =>
        controller.update(vera, world as unknown as GameRoom, now)
    const finish = (roll = 0) => {
        const now = required(vera.abilities.casting).completesAt
        f.events.push(
            ...advanceRevive(vera, world.getCharacter, now, () => roll, {
                ...f.context,
                now,
                random: () => roll,
            })
        )
        return now
    }
    const walk = (start: number) => {
        let now = start
        while (vera.hasPath() && now < start + 3000) {
            now += 50
            advanceCharacter({
                character: vera,
                navigation: f.context.navigation,
                now,
                deltaMs: 50,
            })
            update(now)
        }
    }
    return { ...f, vera, patient, update, finish, walk }
}

it('approaches the earliest visible rescue, retries a failed miracle and rescues the next player before healing', () => {
    const f = fixture()
    f.patient.position.x = 204
    f.patient.applyDamage(f.patient.hp, 1000)
    f.actor.applyDamage(f.actor.hp, 2000)
    f.update(2100)
    expect(f.vera.path.at(-1)).toEqual(f.patient.position)
    f.walk(2100)
    expect(f.vera.abilities.casting?.targetId).toBe(f.patient.id)
    const timeout = f.patient.reviveUntil
    f.update(f.finish(0.999) + 1)
    expect(f.patient.alive).toBe(false)
    expect(f.patient.reviveUntil).toBe(timeout)
    expect(f.vera.abilities.casting?.targetId).toBe(f.patient.id)
    const rescued = f.finish()
    expect(f.patient.alive).toBe(true)
    f.update(rescued + 1)
    f.walk(rescued + 1)
    expect(f.vera.abilities.casting?.targetId).toBe(f.actor.id)
    const restored = f.finish()
    f.update(restored + 1)
    f.walk(restored + 1)
    expect(f.actor.alive).toBe(true)
    expect(f.vera.abilities.casting).toMatchObject({
        intent: { mode: 'restore' },
    })
})

it('interrupts purification to save a fallen hero, waits for mana and resumes the shared grave progress', () => {
    const f = fixture()
    f.update(1000)
    expect(f.vera.mana).toBe(35)
    expect(f.vera.abilities.casting?.mode).toBe('purify_grave')
    f.actor.applyDamage(f.actor.hp, 1100)
    f.vera.mana = 4
    f.update(1100)
    expect(f.vera.abilities.casting).toBeNull()
    expect(f.events).toContainEqual(
        expect.objectContaining({ phase: 'interrupted' })
    )
    expect(f.service.get(f.reference.id)?.purification?.completed).toBe(0)
    f.vera.mana = 40
    f.update(1200)
    expect(f.vera.abilities.casting?.targetId).toBe(f.actor.id)
    let now = f.finish() + 1
    expect(f.actor.alive).toBe(true)
    f.actor.hp = f.actor.maxHp
    f.service.damage(f.reference.id, 100, now)
    for (let step = 0; step < GRAVE_PURIFY_STEPS; step++) {
        f.update(now)
        now = f.finish() + 1
    }
    expect(f.service.get(f.reference.id)?.phase).toBe('purified')
    f.update(now)
    expect(f.vera.abilities.casting).toBeNull()
})

it('abandons a lost rescue, respects walls, the city boundary and other movement orders', () => {
    const f = fixture()
    f.service.purify(f.reference.id, 0)
    f.patient.position.x = 196
    f.patient.applyDamage(f.patient.hp, 1000)
    const wall = vi
        .spyOn(f.context.navigation, 'hasLineOfSight')
        .mockReturnValue(false)
    f.update(1000)
    expect(f.vera.hasPath()).toBe(false)
    wall.mockRestore()
    f.update(1100)
    expect(f.vera.hasPath()).toBe(true)
    f.patient.locationId = 'map-1-2'
    f.update(1200)
    expect(f.vera.hasPath()).toBe(false)
    f.patient.locationId = CENTER_LOCATION_ID
    const foreign = [{ x: 84, y: 100 }]
    f.vera.setPath(foreign)
    f.update(1300)
    expect(f.vera.path).toBe(foreign)
})

it('resolves two simultaneous attempts by Vera and a player only once for a fallen NPC', () => {
    const f = fixture()
    f.patient.applyDamage(f.patient.hp, 1000)
    f.update(1100)
    const intent = { mode: 'revive', targetId: f.patient.id } as const
    const context = { ...f.context, now: 1100, random: () => 0 }
    const events = handleAbilityCommand(
        f.actor,
        { type: 'use_ability', abilityId: 'pray', intent },
        context
    )
    expect(events[0]?.phase).toBe('started')
    const now = required(f.actor.abilities.casting).completesAt
    expect(f.vera.abilities.casting?.completesAt).toBe(now)
    f.events.push(
        ...advanceRevive(f.actor, f.world.getCharacter, now, () => 0, {
            ...context,
            now,
        })
    )
    expect(f.patient.alive).toBe(true)
    const hp = f.patient.hp
    f.finish()
    expect(f.patient.hp).toBe(hp)
    expect(f.events.filter(({ kind }) => kind === 'revive')).toHaveLength(1)
})

it('walks towards a visible grave and returns to the chapel if it is cleansed on the way', () => {
    const f = fixture()
    f.service.purify(f.reference.id, 0)
    f.service.register(
        {
            id: 'remote',
            locationId: CENTER_LOCATION_ID,
            position: { x: 248, y: 100 },
        },
        [],
        0
    )
    f.update(1000)
    expect(f.vera.hasPath()).toBe(true)
    advanceCharacter({
        character: f.vera,
        navigation: f.context.navigation,
        now: 1400,
        deltaMs: 400,
    })
    expect(f.vera.position.x).toBeGreaterThan(110)
    f.service.purify('remote', 1400)
    f.update(1450)
    f.walk(1450)
    expect(f.vera.position).toEqual(f.vera.spawnPosition)
    expect(f.vera.mana).toBe(f.vera.config.resources.maxMana)
})

it('does not spend mana when the rescue deadline cannot accommodate the prayer', () => {
    const f = fixture()
    f.service.purify(f.reference.id, 0)
    f.patient.applyDamage(f.patient.hp, 1000)
    f.update(f.patient.reviveUntil - 3000)
    expect(f.vera.abilities.casting).toBeNull()
    expect(f.vera.mana).toBe(f.vera.config.resources.maxMana)
})
