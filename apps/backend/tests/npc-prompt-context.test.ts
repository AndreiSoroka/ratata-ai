import { expect, it, vi } from 'vitest'

import { buildNpcInstructions } from '../src/ai/npcInstructions'
import {
    NPC_DIALOGUE_CONTEXT_TARGET,
    projectNpcPromptContext,
} from '../src/ai/npcPromptContext'
import {
    actor,
    placeForConversation,
    required,
    setup,
    stopCityBellAiFixtures,
} from './cityBellAiFixture'
import { miraId, npcReply } from './npcAiRuntimeFixture'
import { busyNpcPromptFixture } from './npcPromptFixture'

it('keeps the newest addressed replies, earned routes, receipts and lookup result under pressure', () => {
    const input = busyNpcPromptFixture('companion')
    input.personality = 'Ж'.repeat(11_150)
    input.events.push({
        kind: 'action',
        id: 'receipt',
        status: 'completed',
        reason: 'Прибыл.',
        decision: { type: 'move_to', target: { x: 12, y: 13 } },
        at: 22,
    })
    input.knowledge = {
        groups: ['Ремесло'],
        entries: [
            {
                id: 'recipe',
                group: 'Ремесло',
                source: 'test',
                text: 'Хлеб готовят в печи.',
            },
        ],
        memories: [],
    }
    const projected = projectNpcPromptContext(input)
    expect(projected.events).toEqual(input.events)
    expect(projected.observation.knownPlaces?.rows[0]).toContain(
        'building:bakery'
    )
    expect(projected.observation.navigationTargets?.rows[0]).toContain(
        'building:bakery'
    )
    expect(projected.knowledge).toEqual(input.knowledge)
    expect(projected.conversation?.knownPeople).toEqual(
        input.conversation?.knownPeople
    )
    expect(projected.conversation?.recent.at(-1)?.id).toBe('line-19')
    expect(
        projected.conversation?.recent.some(({ id }) => id === 'line-14')
    ).toBe(false)
    expect(input.conversation?.recent).toHaveLength(20)
})

it('adds correction and learned-fact rules to the corresponding final replies', () => {
    const input = busyNpcPromptFixture('advisor')
    input.knowledgeScope = {
        topics: ['Ремесло'],
        expertise: [],
        canSearch: false,
        lookupsRemaining: 0,
    }
    input.replyCorrection = {
        code: 'task_consent_required',
        decision: null,
        taskAcceptance: 'none',
        companionOrder: null,
        draftSpeech: 'Черновик.',
    }
    const prompt = buildNpcInstructions(input)
    expect(prompt).toContain('replyCorrection is an undelivered draft')
    expect(prompt).toContain('One lookup total per input')
    expect(prompt).not.toContain('Черновик.')
    expect(prompt).not.toContain('handcart')
})

it.each(['silent', 'active'] as const)(
    'fits addressed Mira dialogue with a %s Bell and keeps the ledger and routes',
    async (bellState) => {
        vi.stubGlobal('Bun', { env: {} })
        vi.useFakeTimers()
        vi.setSystemTime(1000)
        try {
            const fixture = setup(miraId, 'city_coordinator', bellState)
            placeForConversation(fixture, actor(fixture, miraId))
            fixture.talk('Привет! Кто ты?')
            await fixture.advance()
            const firstTurn = required(fixture.provider.turns[0])
            expect(
                Buffer.byteLength(
                    JSON.stringify(projectNpcPromptContext(firstTurn.context))
                )
            ).toBeLessThanOrEqual(NPC_DIALOGUE_CONTEXT_TARGET)
            firstTurn.resolve(
                npcReply(null, {
                    speech: 'Я Мира. Слежу за городскими запасами.',
                })
            )
            await fixture.advance()
            const followUp = 'Какие припасы сейчас есть?'
            fixture.talk(followUp)
            await fixture.advance()
            const input = required(fixture.provider.turns[1]?.context)
            const projected = projectNpcPromptContext(input)
            const ledger = required(input.observation.city?.market)
            const table = required(projected.observation.city?.market)
            const places = required(projected.observation.knownPlaces)
            expect(input.events[0]).toMatchObject({
                senderId: fixture.player.actor.id,
                text: followUp,
            })
            expect(projected.events).toEqual(input.events)
            expect(
                projected.conversation?.recent.map(({ text }) => text)
            ).toContain('Привет! Кто ты?')
            expect(projected.selfIdentity).toEqual(input.selfIdentity)
            expect(projected.cityStory).toEqual(input.cityStory)
            const prompt = buildNpcInstructions(input)
            expect(prompt).toContain('personal_quests')
            expect(prompt).toContain('city_status')
            expect(prompt).toContain('report_city_threat')
            expect(prompt).toContain('quest_board_offer')
            expect(projected.observation.contracts).toEqual(
                input.observation.contracts
            )
            expect(projected.observation.city?.requests).toEqual(
                input.observation.city?.requests
            )
            expect(projected.observation.targets).toContainEqual(
                input.observation.targets.find(
                    ({ id }) => id === fixture.player.actor.id
                )
            )
            expect(places.rows.length).toBeGreaterThan(30)
            expect(places.rows).toEqual(
                input.observation.knownPlaces?.map((row) =>
                    places.columns.map((column) => row[column])
                )
            )
            const routes = required(projected.observation.navigationTargets)
            const keyIndex = routes.columns.indexOf('key')
            const pathsIndex = routes.columns.indexOf('waypoints')
            const guideIndex = routes.columns.indexOf('canGuide')
            const originalRoutes = input.observation.targets.filter(
                ({ kind }) => kind === 'building' || kind === 'landmark'
            )
            expect(routes.rows).toHaveLength(originalRoutes.length)
            for (const target of originalRoutes) {
                const route = required(
                    routes.rows.find((row) => row[keyIndex] === target.key)
                )
                expect(route[pathsIndex]).toEqual(
                    target.commands.flatMap((command) =>
                        command.type === 'move_to'
                            ? [[command.target.x, command.target.y]]
                            : []
                    )
                )
                expect(route[guideIndex]).toBe(
                    target.commands.some(({ type }) => type === 'guide')
                )
            }
            expect(table.rows).toEqual(
                ledger.rows.map((row) =>
                    table.columns.map((column) => row[column] ?? null)
                )
            )
            const lot = table.columns.indexOf('lotSize')
            for (const id of ['wooden_arrow', 'iron_arrow']) {
                const row = table.rows.find(
                    (entry) => entry[table.columns.indexOf('itemId')] === id
                )
                expect(row?.[lot]).toBe(10)
            }
            for (const metric of [
                'deliveredLast10Minutes',
                'consumedLast10Minutes',
                'spoiledLast10Minutes',
            ] as const) {
                const index = table.columns.indexOf(metric)
                expect(
                    table.rows.map((row) =>
                        index < 0 ? table.defaults?.[metric] : row[index]
                    )
                ).toEqual(ledger.rows.map((row) => row[metric]))
            }
            expect(
                Buffer.byteLength(JSON.stringify(projected))
            ).toBeLessThanOrEqual(NPC_DIALOGUE_CONTEXT_TARGET)
        } finally {
            await stopCityBellAiFixtures()
            vi.useRealTimers()
            vi.unstubAllGlobals()
        }
    }
)
