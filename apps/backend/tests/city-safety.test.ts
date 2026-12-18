import { expect, it, vi } from 'vitest'

import { assertsCalmCity } from '../src/ai/citySpeechValidation'
import { GameCharacter } from '../src/game/character'
import { CityGuardInvestigation } from '../src/game/cityGuardInvestigation'
import {
    containsBuildingPoint,
    type MapBuildingDefinition,
} from '../src/game/mapBuildings'
import { distance } from '../src/game/math'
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

it('sends the nearer available guard to the bakery and returns her to her own gate', () => {
    const f = fixture()
    f.guard.position = { ...f.guard.spawnPosition }
    const near = new GameCharacter({
        id: 'npc_guard_east',
        nickname: 'Яна',
        archetype: 'human',
        controllerKind: 'scripted',
        spawnPosition: { x: 64, y: 184 },
    })
    const unavailable = cityActor('npc_guard_south', 'scripted', 'Алёна')
    unavailable.position = { ...f.mira.position }
    unavailable.tags.add('offline')
    f.actors.push(unavailable, near)
    expect(f.investigation.checkReport(f.mira, bakery, 1000)).toBe(near)
    expect(
        f.investigation.start(f.mira, bakery, bakery.entry, 1000, f.delivered)
    ).toBe('scheduled')
    f.investigation.advance(f.mira, 1000)
    expect(f.delivered).toHaveBeenCalledExactlyOnceWith(true)
    expect(f.investigation.handles(near)).toBe(true)
    expect(f.investigation.handles(f.guard)).toBe(false)

    let visitedBakery = false
    for (
        let now = 1050;
        now <= 30_000 && f.investigation.handles(near);
        now += 50
    ) {
        f.investigation.update(now)
        f.investigation.advance(near, now)
        advanceCharacter({
            character: near,
            navigation: f.navigation,
            deltaMs: 50,
            now,
        })
        visitedBakery ||= containsBuildingPoint(bakery.bounds, near.position)
    }
    expect(visitedBakery).toBe(true)
    expect(f.investigation.handles(near)).toBe(false)
    expect(distance(near.position, near.spawnPosition)).toBeLessThanOrEqual(
        f.navigation.grid.tileWidth
    )
    expect(distance(near.position, f.guard.spawnPosition)).toBeGreaterThan(
        f.navigation.grid.tileWidth
    )
    expect(f.guard.position).toEqual(f.guard.spawnPosition)
})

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
    expect(investigation.checkReport(mira, bakery, 1050)).toBe('unavailable')
})

it('rejects concurrent reports and deduplicates delivered landmarks for one minute', () => {
    const { guard, mira, investigation, delivered } = fixture()
    guard.position = { x: mira.position.x + 32, y: mira.position.y }
    expect(
        investigation.start(mira, bakery, bakery.entry, 1000, delivered)
    ).toBe('scheduled')
    expect(
        investigation.start(mira, bakery, bakery.interior, 1000, delivered)
    ).toBe('busy')
    investigation.advance(mira, 1000)
    expect(delivered).toHaveBeenCalledExactlyOnceWith(true)
    guard.alive = false
    investigation.update(1050)
    guard.alive = true
    expect(investigation.checkReport(mira, bakery, 60_999)).toBe('duplicate')
    expect(investigation.checkReport(mira, bakery, 61_000)).toBe(guard)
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
    ['В городе всё спокойно.', true],
    ['Не волнуйся, в Новогороде пока спокойно — как идут твои дела?', true],
    ['Not to worry, the city is quiet.', true],
    ['Everything is fine in Novogorod.', true],
    ['В гильдии спокойно. Давай поговорим о заказе.', false],
    ['Я сомневаюсь, что в Новогороде пока спокойно.', false],
    ['В городе всё спокойно?', false],
    ['Он говорил «в городе всё спокойно».', false],
    ['If the town is quiet, we can rest.', false],
    ['I don’t think the city is quiet.', false],
])('recognizes an unqualified city claim in %s', (text, expected) => {
    expect(assertsCalmCity(text)).toBe(expected)
})

it('rejects a stale claim before speech and lets Mira author the correction', async () => {
    vi.stubGlobal('Bun', { env: {} })
    vi.useFakeTimers()
    vi.setSystemTime(1000)
    try {
        const f = setup(miraId, 'city_coordinator')
        placeForConversation(f, actor(f, miraId))
        f.talk('Как дела в Новогороде?')
        await f.advance()
        const turn = required(f.provider.turns[0])
        expect(turn.context.cityStory?.summary?.recentStarvations).toBe(0)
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
        expect(f.speech()).toHaveLength(0)
        const correction = required(f.provider.turns[1])
        expect(correction.context.replyCorrection?.reason?.code).toBe(
            'city_status_conflict'
        )
        expect(correction.context.cityStory?.summary?.recentStarvations).toBe(1)
        const ownWords = 'Сегодня мы потеряли жителя из-за голода.'
        correction.resolve(npcReply(null, { speech: ownWords }))
        await f.advance()
        expect(f.speech().map(({ text }) => text)).toEqual([ownWords])
    } finally {
        await stopCityBellAiFixtures()
        vi.useRealTimers()
        vi.unstubAllGlobals()
    }
})
