import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { parseNpcAiReply } from '../src/ai/npcCliProtocol'
import {
    actor,
    placeForConversation,
    required,
    setup,
    stopCityBellAiFixtures,
} from './cityBellAiFixture'
import { miraId, npcReply } from './npcAiRuntimeFixture'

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

const requests = ['city_status', 'personal_quests'] as const
it.each(requests)(
    'does not trust an injected actor, location or recipient in %s',
    (type) => {
        const reply = npcReply(null, { informationRequest: { type } })
        expect(parseNpcAiReply(reply).informationRequest).toEqual({ type })
        for (const key of ['cityId', 'personId', 'targetId', 'actorId']) {
            expect(() =>
                parseNpcAiReply({
                    ...reply,
                    informationRequest: { type, [key]: 'foreign' },
                })
            ).toThrow()
        }
    }
)

it.each(requests)(
    'retries only the failed second call of %s under the original audience and call limit',
    async (type) => {
        const f = setup(miraId, 'city_coordinator')
        placeForConversation(f, actor(f, miraId))
        f.talk('Что нового?')
        await f.advance()
        const first = required(f.provider.turns[0])
        first.resolve(npcReply(null, { informationRequest: { type } }))
        await f.advance()
        const second = required(f.provider.turns[1])
        second.reject(new Error('CLI offline'))
        await f.advance(4900)
        expect(f.provider.turns).toHaveLength(2)
        expect(f.speech()).toHaveLength(0)
        await f.advance(350)
        const retry = required(f.provider.turns[2])
        if (type === 'city_status') {
            expect(second.context.cityStatus?.observedAt).toBeDefined()
            expect(retry.context.cityStatus).toEqual(second.context.cityStatus)
        } else {
            expect(retry.context.personalQuests).toBe(true)
            expect(retry.context.events[0]).toMatchObject({
                channel: 'whisper',
                senderId: f.player.actor.id,
            })
            expect(retry.context.observation.contracts?.issuerQuests).toEqual(
                []
            )
        }
        const speech = 'Удалось всё проверить.'
        retry.resolve(npcReply(null, { speech }))
        await f.advance(5500)
        expect(f.provider.turns).toHaveLength(3)
        const replies =
            type === 'city_status'
                ? f.speech()
                : f.room.social.whispers.heardMessages(f.player.actor.id)
        expect(
            replies.filter((message) => message.text === speech)
        ).toHaveLength(1)
        if (type === 'personal_quests') {
            expect(f.speech()).toHaveLength(0)
        }
    }
)

it('keeps an explicit personal lookup on an existing private turn private', async () => {
    const f = setup(miraId, 'city_coordinator')
    placeForConversation(f, actor(f, miraId))
    f.player.send({
        type: 'whisper',
        targetId: miraId,
        text: 'Что с моим заказом?',
    })
    await f.advance()
    required(f.provider.turns[0]).resolve(
        npcReply(null, { informationRequest: { type: 'personal_quests' } })
    )
    await f.advance()
    const result = required(f.provider.turns[1])
    expect(result.context.personalQuests).toBe(true)
    expect(result.context.observation.contracts?.issuerQuests).toEqual([])
    const speech = 'У тебя пока нет заказов.'
    result.resolve(npcReply(null, { speech }))
    await f.advance()
    expect(
        f.room.social.whispers.heardMessages(f.player.actor.id).at(-1)?.text
    ).toBe(speech)
    expect(f.speech()).toHaveLength(0)
})
