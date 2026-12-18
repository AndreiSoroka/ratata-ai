import { CENTER_LOCATION_ID } from '@my-game-ratata/contracts'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { cityStatusFor } from '../src/ai/cityStatus'
import { parseNpcAiReply } from '../src/ai/npcCliProtocol'
import { residentFoodPortions } from '../src/game/cityFoodStock'
import { buildingName } from '../src/game/citySafetyReports'
import { createItemInstance } from '../src/game/inventory'
import { RewardReservations } from '../src/game/rewardReservations'
import {
    actor,
    placeForConversation,
    required,
    setup,
    stopCityBellAiFixtures,
} from './cityBellAiFixture'
import { miraId, npcReply } from './npcAiRuntimeFixture'
import { joinScenarioRoom } from './scenarioRoomHelpers'

beforeEach(() => {
    vi.stubGlobal('Bun', { env: {} })
    vi.useFakeTimers()
    vi.setSystemTime(1000)
})
afterEach(async () => {
    await stopCityBellAiFixtures()
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

it('lets the model clarify a report and sends Mira to the guard only after an authorized decision', async () => {
    const f = setup(miraId, 'city_coordinator')
    const mira = actor(f, miraId)
    placeForConversation(f, mira)
    const guard = f.room.social.citySafety.guard
    f.talk('Я видел скелета рядом.')
    await f.advance()
    expect(f.speech()).toHaveLength(0)
    const question = 'У какого дома ты его заметил?'
    required(f.provider.turns[0]).resolve(npcReply(null, { speech: question }))
    await f.advance()
    expect(f.speech().at(-1)?.text).toBe(question)
    expect(guard.reporting(mira)).toBe(false)
    const building = required(f.room.navigationFor(mira).grid.buildings?.[0])
    f.talk('У входа в ' + building.name)
    await f.advance()
    const answer = 'Я пойду к страже и расскажу о твоей встрече.'
    required(f.provider.turns[1]).resolve(
        npcReply(
            {
                type: 'report_city_threat',
                buildingId: building.id,
                place: 'entry',
            },
            { taskAcceptance: 'none', speech: answer }
        )
    )
    await f.advance()
    expect(f.provider.turns).toHaveLength(2)
    expect(f.speech().map(({ text }) => text)).toContain(answer)
    expect(mira.soul.controlSource).toBe('script')
    const statuses = () =>
        f.player.sent.flatMap((message) =>
            message.type === 'event' &&
            message.event.requestStatus !== undefined
                ? [message.event.requestStatus]
                : []
        )
    expect(statuses().at(-1)?.state).toBe('accepted')
    expect(guard.reporting(mira)).toBe(true)
    for (let second = 0; second < 30 && guard.reporting(mira); second++) {
        await f.advance(1000)
    }
    expect(guard.reporting(mira)).toBe(false)
    expect(statuses().at(-1)).toMatchObject({
        state: 'completed',
        reason: 'Стража получила предупреждение.',
    })
    expect(f.player.actor.tags.has('city.blacklisted')).toBe(false)
})

it('limits the report protocol to a city landmark and a defined search area', () => {
    const report = {
        type: 'report_city_threat',
        buildingId: 'bakery',
        place: 'inside',
    } as const
    const reply = npcReply(report)
    expect(parseNpcAiReply(reply).decision).toEqual(report)
    for (const extra of [
        { place: 'hidden' },
        { buildingId: '' },
        { position: { x: 1, y: 2 } },
        { targetId: 'a-player' },
    ]) {
        expect(() =>
            parseNpcAiReply({ ...reply, decision: { ...report, ...extra } })
        ).toThrow()
    }
})

it('rejects unknown landmarks without dispatching a guard or inventing a reply', async () => {
    const f = setup(miraId, 'city_coordinator')
    const mira = actor(f, miraId)
    placeForConversation(f, mira)
    f.talk('Я видел скелета у старого цирка!')
    await f.advance()
    const guard = vi.spyOn(f.room.social.citySafety.guard, 'start')
    required(f.provider.turns[0]).resolve(
        npcReply(
            {
                type: 'report_city_threat',
                buildingId: 'not-in-this-city',
                place: 'entry',
            },
            { speech: 'Я передам сообщение.' }
        )
    )
    await f.advance()
    const correction = required(f.provider.turns[1])
    expect(correction.context.replyCorrection?.reason?.code).toBe('city_report')
    const question = 'Уточни, какое здание рядом?'
    correction.resolve(npcReply(null, { speech: question }))
    await f.advance()
    expect(guard).not.toHaveBeenCalled()
    expect(f.speech().map(({ text }) => text)).toEqual([question])
})

it('drops both contradictory drafts and their proposed actions without a scripted response', async () => {
    const f = setup(miraId, 'city_coordinator')
    const mira = actor(f, miraId)
    placeForConversation(f, mira)
    const guard = vi.spyOn(f.room.social.citySafety.guard, 'start')
    const building = required(f.room.navigationFor(mira).grid.buildings?.[0])
    f.talk('Я видел скелета у гильдии.')
    await f.advance()
    const resident = actor(f, 'npc_baker_1')
    resident.applyDamage(resident.hp, Date.now())
    f.room
        .adventureForWorkers()
        .cities.recordResidentStarvation(resident, 'after-draft', Date.now())
    const bad = npcReply(
        { type: 'report_city_threat', buildingId: building.id, place: 'entry' },
        { speech: 'В городе всё спокойно.' }
    )
    required(f.provider.turns[0]).resolve(bad)
    await f.advance()
    const next = required(f.provider.turns[1])
    expect(next.context.replyCorrection?.reason?.code).toBe(
        'city_status_conflict'
    )
    next.resolve(bad)
    await f.advance()
    expect(f.provider.turns).toHaveLength(2)
    expect(guard).not.toHaveBeenCalled()
    expect(f.speech()).toHaveLength(0)
})

it('projects only recent guard and resident facts for Mira and public facts for other residents', () => {
    const f = setup(miraId, 'city_coordinator')
    const mira = actor(f, miraId)
    const other = actor(f, 'npc_cleric_1')
    const guard = actor(f, 'npc_guard_1')
    const resident = actor(f, 'npc_baker_1')
    const { cities, economy } = f.room.adventureForWorkers()
    const stock = required(economy.questInventory(mira.locationId))
    stock.splice(0, stock.length, createItemInstance('food', 2))
    other.satietyReserveMs = 100
    f.player.actor.satietyReserveMs = 100
    resident.applyDamage(resident.hp, Date.now())
    cities.recordResidentStarvation(resident, 'starved', Date.now())
    const place = required(f.room.navigationFor(mira).grid.buildings?.[0])
    f.room.social.citySafety.guard.sightings.record(
        guard,
        resident,
        Date.now(),
        place
    )
    const publicInfo = cityStatusFor(f.room, other, Date.now())
    expect(publicInfo).toEqual({
        current: cities.snapshot(mira.locationId),
        observedAt: Date.now(),
    })
    const detail = required(cityStatusFor(f.room, mira, Date.now()))
    expect(detail.summary).toMatchObject({
        foodPortions: 2,
        foodLevel: 'low',
        hungryResidents: 1,
        guardSightings: 1,
        recentStarvations: 1,
        workerRequests: 0,
    })
    expect(detail.guardSightings).toEqual([
        {
            kind: 'skeleton',
            observedAt: 1000,
            place: buildingName(place, 'ru'),
        },
    ])
    expect(detail.workerRequests).toEqual([])
    expect(detail.stock).toContainEqual(
        expect.objectContaining({ itemId: 'food', stock: 2 })
    )
    expect(cityStatusFor(f.room, mira, 121_000)?.guardSightings).toEqual([])
    expect(cityStatusFor(f.room, mira, 1_201_000)?.recentStarvations).toEqual(
        []
    )
    expect(cityStatusFor(f.room, resident, Date.now())).toBeUndefined()
})

it('counts fresh portions at the real-time expiry boundary and excludes reserved quantities', () => {
    const fresh = createItemInstance('food', 5)
    const bread = { ...createItemInstance('bread', 2), expiresAt: 1001 }
    const inventory = [
        fresh,
        bread,
        createItemInstance('bone'),
        { ...createItemInstance('food', 3), expiresAt: 1000 },
    ]
    const reservations = new RewardReservations()
    expect(
        reservations.reserve(
            'city-promise',
            { inventory, wallet: { gold: 0 } },
            0,
            [{ instanceId: fresh.instanceId, quantity: 4 }]
        )
    ).toBe(true)
    expect(residentFoodPortions(inventory, 1000)).toBe(3)
    expect(residentFoodPortions(inventory, 1001)).toBe(1)
    reservations.release('city-promise')
    expect(residentFoodPortions(inventory, 1001)).toBe(5)
})

it('warns all hearers once per shortage level with a cooldown and no stale warning on partial refill', () => {
    const f = setup(miraId, 'city_coordinator')
    const mira = actor(f, miraId)
    const late = joinScenarioRoom(f.room, 'Странник')
    placeForConversation(f, mira)
    late.actor.position = { x: 0, y: 0 }
    const stock = required(
        f.room.adventureForWorkers().economy.questInventory(CENTER_LOCATION_ID)
    )
    const step = (at: number, amount: number) => {
        stock.splice(0, stock.length)
        if (amount > 0) {
            stock.push(createItemInstance('food', amount))
        }
        f.room.social.citySafety.update(at, [mira])
    }
    const warnings = (player = f.player) =>
        player.sent.flatMap((message) =>
            message.type === 'event' &&
            message.event.kind === 'chat' &&
            message.event.actorId === miraId
                ? [message.event.text?.split('.')[0]]
                : []
        )
    step(1000, 4)
    expect(warnings()).toEqual([])
    step(1100, 3)
    expect(warnings()).toEqual(['Еда заканчивается'])
    expect(warnings(late)).toEqual([])
    placeForConversation(f, mira, late)
    step(13_099, 1)
    expect(warnings(late)).toEqual([])
    step(13_100, 1)
    expect(warnings(late)).toEqual(['Еда заканчивается'])
    expect(warnings()).toEqual(['Еда заканчивается'])
    step(13_101, 0)
    expect(warnings(late)).toEqual(['Еда заканчивается'])
    step(25_100, 0)
    step(40_000, 2)
    step(60_000, 0)
    const cycle = ['Еда заканчивается', 'Еда закончилась']
    expect(warnings()).toEqual(cycle)
    expect(warnings(late)).toEqual(cycle)
    step(61_000, 4)
    step(62_000, 0)
    step(80_000, 2)
    expect(warnings()).toEqual([...cycle, 'Еда закончилась'])
    expect(warnings(late)).toEqual([...cycle, 'Еда закончилась'])
    expect(f.provider.turns).toHaveLength(0)
})

it('uses the same correction rule before an unsolicited greeting', async () => {
    const f = setup(miraId, 'city_coordinator', 'active', true)
    const mira = actor(f, miraId)
    const resident = actor(f, 'npc_baker_1')
    resident.applyDamage(resident.hp, Date.now())
    f.room
        .adventureForWorkers()
        .cities.recordResidentStarvation(resident, 'recent-loss', Date.now())
    placeForConversation(f, mira)
    await f.advance()
    const greeting = required(f.provider.turns[0])
    expect(greeting.context.socialOpportunity?.kind).toBe('greeting')
    greeting.resolve(
        npcReply(null, { speech: 'Добро пожаловать! В городе всё спокойно.' })
    )
    await f.advance()
    expect(f.speech()).toHaveLength(0)
    const correction = required(f.provider.turns[1])
    expect(correction.context.replyCorrection?.reason?.code).toBe(
        'city_status_conflict'
    )
    const welcome = 'Добро пожаловать! Рада тебя видеть.'
    correction.resolve(npcReply(null, { speech: welcome }))
    await f.advance()
    expect(f.speech().map(({ text }) => text)).toEqual([welcome])
})

it('allows dialogue during a report without giving another task control of the route', async () => {
    const f = setup(miraId, 'city_coordinator')
    const mira = actor(f, miraId)
    placeForConversation(f, mira)
    vi.spyOn(f.room.social.citySafety.guard, 'reporting').mockReturnValue(true)
    f.talk('Пойдём со мной')
    await f.advance()
    required(f.provider.turns[0]).resolve(
        npcReply(
            { type: 'follow', targetId: f.player.actor.id },
            { taskAcceptance: 'accept', speech: 'Уже иду за тобой.' }
        )
    )
    await f.advance()
    const correction = required(f.provider.turns[1])
    expect(correction.context.replyCorrection?.reason?.code).toBe(
        'report_in_progress'
    )
    const speech = 'Сначала передам предупреждение страже.'
    correction.resolve(npcReply(null, { taskAcceptance: 'none', speech }))
    await f.advance()
    expect(f.speech().map(({ text }) => text)).toEqual([speech])
    expect(mira.soul.companion?.leaderId).toBeFalsy()
})
