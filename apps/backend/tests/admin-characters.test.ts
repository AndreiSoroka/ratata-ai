import { CENTER_LOCATION_ID, MAX_SATIETY } from '@my-game-ratata/contracts'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import {
    adminActor,
    adminCharacter,
    adminMemory,
    adminPair,
    adminRelationships,
    adminRoster,
} from '../src/ai/adminCharacters'
import { NpcAiCallBudget } from '../src/ai/callBudget'
import {
    memoryForCharacter,
    peekMemoryForCharacter,
} from '../src/ai/characterMinds'
import { npcIdentityContext } from '../src/ai/npcIdentityInstructions'
import { npcSpeechContext } from '../src/ai/npcSpeechInstructions'
import {
    effectiveMaxEnergy,
    effectiveMaxMana,
} from '../src/game/effectiveResources'
import { GameRoom } from '../src/game/room'
import { createCityTestRoom } from './cityRoomFixture'
import { existingNpc } from './npcAiRoomHelpers'
import {
    controlledNpcProvider,
    kaplyaId,
    miraId,
    npcReply,
    npcRuntimeFixture,
} from './npcAiRuntimeFixture'
import { joinScenarioRoom } from './scenarioRoomHelpers'

let room: GameRoom | undefined

beforeEach(() => {
    vi.stubGlobal('Bun', { env: {} })
    vi.useFakeTimers()
    vi.setSystemTime(1000)
})
afterEach(() => {
    room?.stop()
    room = undefined
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

it('reads existing actors across the region without initializing a mind, waking the world or inspecting a player', () => {
    room = new GameRoom(undefined, { emptyWorldMode: 'paused_when_empty' })
    const player = joinScenarioRoom(room, 'Visitor')
    const id = player.actor.id
    expect(adminActor(room, id)).toBeUndefined()
    room.handleClose(player.socket)
    expect(player.actor.soul.kind).toBe('echo')
    expect(adminCharacter(room, id)).toBeUndefined()
    expect(adminMemory(room, id)).toBeUndefined()
    expect(adminActor(room, 'unknown')).toBeUndefined()
    const at = room.gameplayNow()
    const roster = adminRoster(room)
    expect(roster.actors.some((actor) => actor.id === id)).toBe(false)
    expect(
        roster.actors.some((actor) => actor.locationId !== CENTER_LOCATION_ID)
    ).toBe(true)
    expect(roster.actors.some((actor) => actor.mode === 'scripted')).toBe(true)
    const dummies = [...room.characterIds()].filter(
        (key) => room?.getCharacter(key)?.trainingTarget !== undefined
    )
    expect(dummies.length).toBeGreaterThan(0)
    for (const dummy of dummies) {
        expect(adminActor(room, dummy)).toBeUndefined()
        expect(adminPair(room, miraId, dummy)).toBeUndefined()
    }
    const actor = existingNpc(room, kaplyaId)
    expect(peekMemoryForCharacter(actor)).toBeUndefined()
    const profile = adminCharacter(room, actor.id)
    expect(profile).toMatchObject({
        role: 'companion',
        aiEnabled: false,
        runtime: null,
        selfIdentity: npcIdentityContext(actor),
        speechStyle: npcSpeechContext(actor),
        traits: actor.temperament.traits,
        emotions: actor.temperament.emotions.snapshot(at),
    })
    expect(profile?.selfIdentity).not.toHaveProperty('backstories')
    expect(roster.actors.find(({ id }) => id === actor.id)).not.toHaveProperty(
        'vitals'
    )
    expect(adminMemory(room, actor.id)).toMatchObject({
        conversationId: null,
        messages: [],
        people: [],
    })
    expect(adminRelationships(room).people).toContainEqual(
        expect.objectContaining({ id, kind: 'player' })
    )
    expect(peekMemoryForCharacter(actor)).toBeUndefined()
    vi.setSystemTime(60000)
    expect(adminRoster(room)).toEqual(roster)
    expect(room.gameplayNow()).toBe(at)
})

it('projects authoritative NPC resource values, including depleted pools', () => {
    room = createCityTestRoom()
    const actor = existingNpc(room, miraId)
    actor.hp = 42.5
    actor.energy = 17
    actor.mana = 0
    actor.satietyReserveMs = 0
    expect(adminCharacter(room, actor.id)?.vitals).toEqual({
        health: { current: 42.5, max: actor.maxHp },
        energy: { current: 17, max: effectiveMaxEnergy(actor) },
        mana: { current: 0, max: effectiveMaxMana(actor) },
        satiety: { current: 0, max: MAX_SATIETY },
    })
})

it('shows only committed dialogue in the right mind and never drives a pending turn', async () => {
    const provider = controlledNpcProvider()
    const fixture = npcRuntimeFixture(provider.decide, { cityOnly: true })
    room = fixture.room
    const actor = fixture.actor
    const personId = fixture.alice.actor.id
    const secret = 'Личный разговор о городе'
    fixture.alice.send({ type: 'whisper', targetId: actor.id, text: secret })
    await fixture.advance()
    const profile = adminCharacter(room, actor.id)
    expect(profile?.runtime).toMatchObject({
        thinking: true,
        active: true,
        dialogue: { senderId: personId, channel: 'whisper', text: secret },
        inbox: [],
    })
    expect(profile?.runtime?.budget[0]).toMatchObject({
        calls: 1,
        background: 0,
    })
    expect(JSON.stringify(profile)).not.toMatch(
        /cliPath|token|AbortController|diagnostics/
    )
    expect(adminCharacter(room, actor.id)).toEqual(profile)
    expect(
        adminMemory(room, actor.id, undefined, personId)?.messages
    ).toContainEqual(
        expect.objectContaining({
            text: secret,
            channel: 'whisper',
            senderId: personId,
        })
    )
    expect(JSON.stringify(adminMemory(room, miraId))).not.toContain(secret)
    expect(JSON.stringify(adminRelationships(room))).not.toContain(secret)
    expect(provider.turns).toHaveLength(1)
    expect(provider.turns[0]?.signal.aborted).toBe(false)
    provider.turns[0]?.resolve(
        npcReply(null, {
            speech: 'Приятно познакомиться!',
            memory: 'Побеседовали о городе.',
            taskAcceptance: 'none',
        })
    )
    await fixture.advance()
    const remembered = adminMemory(room, actor.id, undefined, personId)
    expect(remembered?.conversations).toContainEqual({
        key: 'whisper:' + personId,
        summary: 'Побеседовали о городе.',
    })
    expect(remembered?.messages).toContainEqual(
        expect.objectContaining({
            senderId: actor.id,
            recipientId: personId,
            text: 'Приятно познакомиться!',
        })
    )
    expect(
        adminMemory(room, actor.id, undefined, miraId)?.conversations
    ).toEqual([])
    expect(provider.turns).toHaveLength(1)
})

it('pages through actual retained messages by ID and separates archived names, observed people and seen events', () => {
    room = createCityTestRoom()
    const actor = existingNpc(room, miraId)
    const mind = memoryForCharacter(actor)
    const remember = (index: number, senderId = 'old') =>
        mind.remember({
            id: 'line-' + String(index),
            senderId,
            senderName: 'Олег',
            text: 'Реплика ' + String(index),
            source: 'heard',
            channel: 'say',
            conversationPartnerId: actor.id,
            at: index,
            locationId: actor.locationId,
        })
    for (let index = 0; index < 53; index++) {
        remember(index)
    }
    const recent = adminMemory(room, actor.id)
    expect(recent?.messages).toHaveLength(50)
    expect(recent?.nextBefore).toBe('line-3')
    mind.archivePerson('old', 54)
    remember(55, 'new')
    mind.observe('seen', 'Странник', { x: 2, y: 3 }, actor.locationId, 56)
    const earlier = adminMemory(room, actor.id, recent?.nextBefore ?? undefined)
    expect(earlier?.messages.map((line) => line.id)).toEqual([
        'line-0',
        'line-1',
        'line-2',
    ])
    expect(earlier?.messages.every((entry) => entry.archived)).toBe(true)
    expect(earlier?.nextBefore).toBeNull()
    expect(earlier?.people).toContainEqual(
        expect.objectContaining({
            name: 'Олег',
            id: 'old',
            status: 'archived',
            retiredAt: 54,
        })
    )
    expect(
        earlier?.people.find((person) => person.id === 'seen')?.lastSeen?.at
    ).toBe(56)
    const current = adminMemory(room, actor.id, undefined, 'new')
    expect(current?.messages.map((line) => line.text)).toEqual(['Реплика 55'])
    expect(current?.people).toMatchObject([
        { id: 'new', status: 'active', sourceMessageIds: ['line-55'] },
    ])
    current?.people[0]?.sourceMessageIds.push('not-a-source')
    expect(mind.person('new')?.sourceMessageIds).toEqual(['line-55'])
    expect(adminMemory(room, actor.id, 'absent')).toBeUndefined()
    expect(adminMemory(room, kaplyaId, 'line-3')).toBeUndefined()
})

it('distinguishes an unknown person, a neutral acquaintance, a witness and a doubtful listener in both directions', () => {
    room = createCityTestRoom()
    const player = joinScenarioRoom(room, 'Witness')
    const merchant = existingNpc(room, 'npc_merchant_1')
    const mira = existingNpc(room, miraId)
    const id = player.actor.id
    const history = room.social.society.history
    expect(adminPair(room, id, id)).toBeUndefined()
    expect(adminPair(room, 'missing', id)).toBeUndefined()
    expect(adminPair(room, merchant.id, id)?.forward).toMatchObject({
        acquainted: false,
        known: false,
    })
    history.noteMeeting(merchant.id, id)
    history.noteMeeting(merchant.id, miraId)
    expect(adminRelationships(room).rows).toContainEqual(
        expect.objectContaining({
            fromId: id,
            toId: merchant.id,
            known: true,
            acquainted: true,
            relationship: { liking: 0, trust: 0, respect: 0, grudge: 0 },
        })
    )
    expect(
        history.record(
            {
                id: 'incident',
                kind: 'theft',
                actorId: id,
                targetId: merchant.id,
                locationId: merchant.locationId,
                severity: 3,
                at: room.gameplayNow(),
            },
            [merchant.id]
        )
    ).toBe(true)
    const pair = adminPair(room, merchant.id, id)
    expect(pair?.forward.relationship).toEqual(
        history.relationship(merchant.id, id, room.gameplayNow())
    )
    expect(pair?.forward.incidents).toMatchObject([
        { incidentId: 'incident', firsthand: true, witnessId: merchant.id },
    ])
    expect(pair?.forward.reputation.honesty).toBeLessThan(0)
    expect(pair?.reverse).toMatchObject({
        incidents: [],
        relationship: { trust: 0 },
    })
    expect(adminPair(room, miraId, id)?.forward.reputation.honesty).toBe(0)
    for (const [actor, action] of [
        [merchant, 'report'],
        [mira, 'doubt'],
    ] as const) {
        const reaction = actor.temperament.react.bind(actor.temperament)
        vi.spyOn(actor.temperament, 'react').mockImplementation(
            (request, now) => ({
                ...reaction(request, now),
                action,
            })
        )
    }
    expect(
        history.share(
            {
                incidentId: 'incident',
                speakerId: merchant.id,
                listenerId: miraId,
                locationId: merchant.locationId,
            },
            room.gameplayNow()
        ).status
    ).toBe('told')
    expect(adminPair(room, miraId, id)?.forward).toMatchObject({
        known: true,
        acquainted: false,
        reputation: { honesty: 0 },
        incidents: [
            {
                believed: false,
                firsthand: false,
                heardFromId: merchant.id,
                witnessId: merchant.id,
            },
        ],
    })
    vi.setSystemTime(3_000_000)
    expect(adminPair(room, merchant.id, id)?.forward.relationship.grudge).toBe(
        0
    )
    expect(pair?.forward.relationship.grudge).toBeGreaterThan(0)
})

it('projects shared quotas at a wall-clock boundary without trimming the live scheduler state', () => {
    const budget = new NpcAiCallBudget({
        maxCallsPerMinute: 2,
        maxCallsPer10Minutes: 3,
    })
    budget.spend(0, true)
    budget.spend(1, false)
    expect(budget.snapshot(60_000)[0]).toMatchObject({
        calls: 1,
        background: 0,
    })
    expect(budget.snapshot(1)[0]).toMatchObject({ calls: 2, background: 1 })
    expect(budget.limit(1, false)?.until).toBe(60_000)
})
