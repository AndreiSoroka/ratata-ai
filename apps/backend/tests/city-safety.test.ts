import { expect, it, vi } from 'vitest'

import { CityGuardInvestigation } from '../src/game/cityGuardInvestigation'
import {
    continuesThreatReport,
    reportsSkeleton,
} from '../src/game/citySafetyReports'
import { currentCityStatusSpeech } from '../src/game/citySafetySpeech'
import {
    containsBuildingPoint,
    type MapBuildingDefinition,
} from '../src/game/mapBuildings'
import { advanceCharacter } from '../src/game/movement'
import { createSkeleton } from '../src/game/spawns'
import {
    actor,
    placeForConversation,
    required,
    setup,
    stopCityBellAiFixtures,
} from './cityBellAiFixture'
import { cityActor, cityBellFixture } from './cityBellFixture'
import { miraId, npcReply } from './npcAiRuntimeFixture'

const bakery: MapBuildingDefinition = {
    id: 'bakery',
    name: 'Дом пекаря',
    bounds: { x: 288, y: 112, width: 48, height: 56 },
    entry: { x: 312, y: 184 },
    interior: { x: 312, y: 144 },
}

function fixture() {
    const { navigation, mira } = cityBellFixture()
    const guard = cityActor('npc_guard_1', 'scripted', 'Рада')
    const { character: skeleton } = createSkeleton(navigation, 'warning', {
        x: 19,
        y: 11,
    })
    mira.position = { x: 40, y: 184 }
    guard.position = { x: 152, y: 184 }
    const actors = [mira, guard]
    const publishEvents = vi.fn()
    const requestAttack = vi.fn()
    const delivered = vi.fn()
    const investigation = new CityGuardInvestigation({
        navigationFor: () => navigation,
        charactersFor: () => actors,
        publishEvents,
        requestAttack,
    })
    return {
        navigation,
        mira,
        guard,
        skeleton,
        actors,
        publishEvents,
        requestAttack,
        delivered,
        investigation,
    }
}

it('walks to a guard before delivery and uses ordinary pursuit only after a real sighting', () => {
    const f = fixture()
    const { guard, mira, investigation, navigation } = f
    let now = 1000
    const tick = () => {
        now += 50
        investigation.update(now)
        investigation.advance(mira, now)
        investigation.advance(guard, now)
        for (const character of [mira, guard]) {
            advanceCharacter({ character, navigation, deltaMs: 50, now })
        }
    }

    expect(
        investigation.start(mira, bakery, bakery.entry, now, f.delivered)
    ).toBe('scheduled')
    expect(investigation.advance(guard, now)).toBe(false)
    expect(investigation.advance(mira, now)).toBe(true)
    expect(mira.hasPath()).toBe(true)
    expect(f.delivered).not.toHaveBeenCalled()
    expect(f.publishEvents).not.toHaveBeenCalled()

    for (
        let step = 0;
        step < 100 && f.delivered.mock.calls.length === 0;
        step++
    ) {
        tick()
    }
    expect(f.delivered).toHaveBeenCalledExactlyOnceWith(true)
    expect(f.publishEvents).toHaveBeenCalledWith(
        expect.arrayContaining([
            expect.objectContaining({ actorId: mira.id, channel: 'say' }),
        ])
    )
    expect(mira.position.x).toBeLessThan(guard.position.x)
    expect(investigation.sightings.get(guard.locationId)).toBeUndefined()
    expect(f.requestAttack).not.toHaveBeenCalled()
    f.actors.push(f.skeleton)
    for (
        let step = 0;
        step < 100 && f.requestAttack.mock.calls.length === 0;
        step++
    ) {
        tick()
    }
    expect(investigation.sightings.get(guard.locationId)).toMatchObject({
        place: bakery,
    })
    expect(f.requestAttack).toHaveBeenCalledWith(guard, now, f.skeleton.id)
})

it('reports failed delivery if the guard becomes unavailable before hearing', () => {
    const f = fixture()
    const { guard, mira, investigation } = f
    expect(
        investigation.start(mira, bakery, bakery.entry, 1000, f.delivered)
    ).toBe('scheduled')
    investigation.advance(mira, 1000)
    guard.alive = false
    investigation.update(1050)
    expect(f.delivered).toHaveBeenCalledExactlyOnceWith(false)
    expect(f.publishEvents).not.toHaveBeenCalled()
    expect(investigation.reporting(mira)).toBe(false)
    expect(mira.hasPath()).toBe(false)
})

it('enters the reported building if its exterior search turns up empty', () => {
    const f = fixture()
    const { guard, mira, investigation, navigation, skeleton } = f
    navigation.grid.buildings = [bakery]
    skeleton.position = bakery.interior
    f.actors.push(skeleton)
    let saw = false
    expect(
        investigation.start(mira, bakery, bakery.entry, 1000, f.delivered)
    ).toBe('scheduled')
    for (let now = 1050; now < 15_000 && !saw; now += 50) {
        investigation.update(now)
        investigation.advance(mira, now)
        investigation.advance(guard, now)
        saw = investigation.sightings.get(guard.locationId) !== undefined
        if (saw) {
            expect(containsBuildingPoint(bakery.bounds, guard.position)).toBe(
                true
            )
        }
        for (const character of [mira, guard]) {
            advanceCharacter({ character, navigation, deltaMs: 50, now })
        }
    }
    expect(f.delivered).toHaveBeenCalledExactlyOnceWith(true)
    expect(saw).toBe(true)
})

it('records a skeleton from ordinary guard sight without a player report', () => {
    const f = fixture()
    const { guard, investigation, skeleton } = f
    const { sightings } = investigation
    f.actors.push(skeleton)
    sightings.observeAtPost(guard, 1_000)
    expect(sightings.get(guard.locationId)).toBeUndefined()
    skeleton.position = { x: guard.position.x + 32, y: guard.position.y }
    sightings.observeAtPost(guard, 1_050)
    expect(sightings.get(guard.locationId)).toMatchObject({
        id: `threat:${skeleton.id}:0`,
        observedAt: 1_050,
    })
    expect(f.delivered).not.toHaveBeenCalled()
    expect(f.requestAttack).not.toHaveBeenCalled()
    skeleton.alive = false
    sightings.observeAtPost(guard, 1_100)
    expect(sightings.get(guard.locationId)).toBeUndefined()
})

it.each([
    ['Там скелет', true],
    ['Мира, я видел скелета у пекарни. Что делать?', true],
    ['There is a skeleton near the bakery.', true],
    ['I saw a skeleton near the bakery.', true],
    ['Мира, есть ли скелет у пекарни?', false],
    ['Где скелет у пекарни', false],
    ['Ты видел скелета у пекарни', false],
    ['Вы видели скелета возле кузницы', false],
    ['Я не видел скелета в городе.', false],
    ['Я не заметил скелета там.', false],
    ['Скелета у пекарни нет.', false],
    ['Mira, is there a skeleton by the bakery?', false],
    ['Did anyone see a skeleton near the bakery', false],
    ['I didn’t see a skeleton in town.', false],
    ['I have never seen a skeleton there.', false],
])('distinguishes an actual report in %s', (text, expected) => {
    expect(reportsSkeleton(text)).toBe(expected)
})

it('continues a report only with a location from the relevant speaker', () => {
    expect(continuesThreatReport('там где печник был', false)).toBe(true)
    expect(continuesThreatReport('У дома пекаря', true)).toBe(true)
    expect(continuesThreatReport('у нового переулка', true)).toBe(true)
    expect(continuesThreatReport('Мира, проверь мой обмен', false)).toBe(false)
    expect(continuesThreatReport('в моём инвентаре есть яблоки', false)).toBe(
        false
    )
    expect(continuesThreatReport('At home, can I buy food?', false)).toBe(false)
})

it('refreshes an in-flight reply about city conditions immediately before Mira speaks', async () => {
    vi.stubGlobal('Bun', { env: {} })
    vi.useFakeTimers()
    vi.setSystemTime(1000)
    try {
        const f = setup(miraId, 'city_coordinator')
        placeForConversation(f, actor(f, miraId))
        f.talk('Как дела в Новогороде?')
        await f.advance()
        const turn = required(f.provider.turns[0])
        expect(turn.context.cityStory?.recentStarvations).toBeUndefined()
        const resident = actor(f, 'npc_baker_1')
        resident.applyDamage(resident.hp, Date.now())
        f.room
            .adventureForWorkers()
            .cities.recordResidentStarvation(
                resident,
                'delayed-death',
                Date.now()
            )
        turn.resolve(
            npcReply(null, {
                speech: 'Здравствуй снова, путник. Не волнуйся, в Новогороде пока спокойно — как идут твои дела?',
            })
        )
        await f.advance()
        const spoken = required(f.speech().at(-1)?.text)
        expect(spoken).toContain('смерти от голода')
        expect(spoken).toContain(resident.nickname)
        expect(spoken).toMatch(/^Здравствуй снова, путник\./u)
        expect(spoken).toContain('Не волнуйся, в городе недавно')
        expect(spoken).toMatch(/как идут твои дела\?$/u)
        expect(spoken).not.toContain('пока спокойно')
        expect(
            currentCityStatusSpeech(
                f.room,
                actor(f, miraId),
                'Not to worry, the city is quiet.',
                'en',
                Date.now()
            )
        ).toContain('residents recently died of hunger')
        const unrelated = 'В гильдии спокойно. Давай поговорим о заказе.'
        expect(
            currentCityStatusSpeech(
                f.room,
                actor(f, miraId),
                unrelated,
                'ru',
                Date.now()
            )
        ).toBe(unrelated)
        const doubt = 'Я сомневаюсь, что в Новогороде пока спокойно.'
        expect(
            currentCityStatusSpeech(
                f.room,
                actor(f, miraId),
                doubt,
                'ru',
                Date.now()
            )
        ).toBe(doubt)
    } finally {
        await stopCityBellAiFixtures()
        vi.useRealTimers()
        vi.unstubAllGlobals()
    }
})
