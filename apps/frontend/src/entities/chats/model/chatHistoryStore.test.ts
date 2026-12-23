import { expect, it } from 'vitest'

import { worldFixture } from '@/game/testing/characterFixture'

import { createChatHistoryStore } from './chatHistoryStore'

it.each([
    ['new world', 'two', 'self'],
    ['new player', 'one', 'other'],
    ['unknown world', undefined, 'self'],
])('discards suspended chat on a %s', (_, serverEpoch, playerId) => {
    const history = createChatHistoryStore()
    history.observe({ ...worldFixture([]), serverEpoch: 'one' }, 'self')
    history.event({ kind: 'chat', actorId: 'speaker', speechId: 1, text: 'Наша история' })
    history.suspend()
    expect(history.entries.value).toEqual([])
    history.observe({ ...worldFixture([]), serverEpoch }, playerId)
    expect(history.entries.value).toEqual([])
    history.observe({ ...worldFixture([]), serverEpoch: 'one' }, 'self')
    expect(history.entries.value).toEqual([])
})

it('retains only delivered speech, deduplicates snapshots and isolates world/identity sessions', () => {
    const history = createChatHistoryStore()
    const world = {
        ...worldFixture([]),
        serverEpoch: 'one',
        social: {
            privateMessages: [
                {
                    id: 'w1',
                    senderId: 'partner',
                    senderName: 'Капля',
                    partnerId: 'partner',
                    partnerName: 'Капля',
                    text: 'Секрет',
                    at: 1,
                },
            ],
        },
    }
    history.observe(world, 'self')
    history.observe(world, 'self')
    history.event({
        kind: 'chat',
        actorId: 'speaker',
        speakerName: 'Мира',
        speechId: 1,
        text: 'Н..р...о',
    })
    history.event({ kind: 'chat', actorId: 'speaker', speechId: 1, text: 'Скрытый оригинал' })
    expect(history.entries.value.map((entry) => entry.text)).toEqual(['Секрет', 'Н..р...о'])
    history.observe({ ...world, serverEpoch: 'two', social: {} }, 'self')
    history.event({ kind: 'chat', actorId: 'speaker', speechId: 1, text: 'Новая речь' })
    expect(history.entries.value.map((entry) => entry.text)).toEqual(['Новая речь'])
    history.session('two', 'another')
    expect(history.entries.value).toEqual([])
})

it('keeps 500 entries without replaying an older private snapshot after busy public chat', () => {
    const history = createChatHistoryStore()
    const world = {
        ...worldFixture([]),
        social: {
            privateMessages: [
                {
                    id: 'w1',
                    senderId: 'self',
                    senderName: 'Я',
                    partnerId: 'partner',
                    partnerName: 'Капля',
                    text: 'Секрет',
                    at: 1,
                },
            ],
        },
    }
    history.observe(world, 'self')
    for (let id = 0; id < 1500; id += 1) {
        history.event({ kind: 'chat', actorId: 'speaker', speechId: id, text: `Реплика ${id}` })
        history.observe(world, 'self')
    }
    expect(history.entries.value).toHaveLength(500)
    expect(history.entries.value.at(-1)?.text).toBe('Реплика 1499')
    expect(history.entries.value.some((entry) => entry.text === 'Секрет')).toBe(false)
})

it('labels a delivered private scripted reply as personal without replaying explicit whisper events', () => {
    const history = createChatHistoryStore()
    history.observe(worldFixture([]), 'self')
    history.event({
        kind: 'chat',
        actorId: 'worker',
        targetId: 'self',
        speakerName: 'Работник',
        speechId: 1,
        text: 'Жду проверки участка.',
    })
    history.event({
        kind: 'chat',
        channel: 'whisper',
        actorId: 'worker',
        targetId: 'self',
        speechId: 2,
        text: 'Хранится в парной истории.',
    })
    expect(history.entries.value).toHaveLength(1)
    expect(history.entries.value[0]).toMatchObject({
        channel: 'whisper',
        partnerId: 'worker',
        text: 'Жду проверки участка.',
    })
})

it('keeps an explicitly public reply in Nearby even when it carries an addressee', () => {
    const history = createChatHistoryStore()
    history.observe(worldFixture([]), 'self')
    history.event({
        kind: 'chat',
        channel: 'say',
        actorId: 'savva',
        targetId: 'self',
        speechId: 1,
        text: 'Слушаю.',
    })
    expect(history.entries.value).toMatchObject([{ channel: 'say', text: 'Слушаю.' }])
    expect(history.entries.value[0]).not.toHaveProperty('partnerId')
})

it('updates an existing public or private receipt and drops a translation after changing identity', () => {
    const history = createChatHistoryStore()
    const world = { ...worldFixture([]), serverEpoch: 'one' }
    history.observe(world, 'self')
    history.event({ kind: 'chat', actorId: 'speaker', speechId: 1, text: 'Город', language: 'ru' })
    const update = {
        type: 'speech_translation',
        actorId: 'speaker',
        speechId: 1,
        locale: 'en',
        text: 'Town',
    } as const
    history.translate(update)
    history.translate(update)
    expect(history.entries.value).toHaveLength(1)
    expect(history.entries.value[0]).toMatchObject({
        text: 'Город',
        language: 'ru',
        translation: { locale: 'en', text: 'Town' },
    })
    const whisper = {
        id: 'private-1',
        senderId: 'speaker',
        senderName: 'Мира',
        partnerId: 'speaker',
        partnerName: 'Мира',
        text: 'Тише.',
        at: 1,
    }
    history.observe({ ...world, social: { privateMessages: [whisper] } }, 'self')
    history.observe(
        {
            ...world,
            social: {
                privateMessages: [{ ...whisper, translation: { locale: 'en', text: 'Quiet.' } }],
            },
        },
        'self'
    )
    expect(history.entries.value).toHaveLength(2)
    expect(history.entries.value[1]?.translation?.text).toBe('Quiet.')
    history.session('one', 'new')
    history.translate(update)
    expect(history.entries.value).toHaveLength(0)
})

it('keeps task results and names the original errand in progress and failure statuses', () => {
    const history = createChatHistoryStore()
    history.observe(worldFixture([]), 'self')
    history.event({
        kind: 'npc_request_status',
        speakerName: 'Капля',
        requestStatus: {
            id: 'request-1',
            npcId: 'kaplya',
            state: 'started',
            request: 'покажи гильдию',
            at: 1,
        },
    })
    expect(history.entries.value[0]?.text).toBe('Выполняет поручение: «покажи гильдию»')
    history.event({
        kind: 'npc_request_status',
        speakerName: 'Капля',
        requestStatus: {
            id: 'request-1',
            npcId: 'kaplya',
            state: 'failed',
            request: 'покажи гильдию',
            reason: 'Собеседник не вернулся.',
            at: 2,
        },
    })
    expect(history.entries.value).toHaveLength(1)
    expect(history.entries.value[0]?.text).toBe(
        'Не удалось выполнить: «покажи гильдию». Собеседник не вернулся.'
    )
    history.event({
        kind: 'npc_request_status',
        requestStatus: {
            id: 'request-1',
            npcId: 'kaplya',
            state: 'completed',
            request: 'покажи гильдию',
            at: 3,
        },
    })
    expect(history.entries.value).toHaveLength(1)
    expect(history.entries.value[0]?.text).toBe('Запрос завершён')
})

it('ignores transient NPC statuses in events and snapshots', () => {
    const history = createChatHistoryStore()
    const world = worldFixture([])
    const requestStatuses = (['heard', 'queued', 'thinking'] as const).map((state, index) => ({
        id: 'dialogue',
        npcId: 'kaplya',
        state,
        request: 'Привет, как дела?',
        at: index + 1,
    }))

    history.observe(world, 'self')
    for (const requestStatus of requestStatuses) {
        history.event({ kind: 'npc_request_status', requestStatus })
    }
    history.observe({ ...world, social: { requestStatuses } }, 'self')
    history.event({ kind: 'chat', actorId: 'kaplya', speechId: 1, text: 'Буль, всё хорошо.' })

    expect(history.entries.value.map(({ text }) => text)).toEqual(['Буль, всё хорошо.'])
})
