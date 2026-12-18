import { readFileSync } from 'node:fs'
import { Readable } from 'node:stream'

import type { AdminPrompt, AdminTurnAttempt } from '@my-game-ratata/contracts'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import {
    adminPrompts,
    beginNpcTrace,
    getNpcRecorder,
} from '../src/ai/adminTurns'
import { traceNpcCall } from '../src/ai/adminTurnTrace'
import { ClaudeCliProvider } from '../src/ai/claudeCliProvider'
import { CodexCliProvider, type NpcAiSpawn } from '../src/ai/codexCliProvider'
import { defaultNpcAiSettings, parseNpcAiConfig } from '../src/ai/config'
import { createNpcAiState } from '../src/ai/runtimeState'
import { invokeNpcAiTurn } from '../src/ai/turn'
import type { NpcAiContext } from '../src/ai/types'
import { createCityTestRoom } from './cityRoomFixture'
import {
    controlledNpcProvider,
    kaplyaId,
    miraId,
    npcReply,
    npcRuntimeFixture,
} from './npcAiRuntimeFixture'
import { npcPromptFixture } from './npcPromptFixture'
import { nearbyScenarioPoint } from './scenarioRoomHelpers'

const fixtures: Array<ReturnType<typeof npcRuntimeFixture>> = []
beforeEach(() => {
    vi.stubGlobal('Bun', { env: {} })
    vi.useFakeTimers()
    vi.setSystemTime(1000)
})
afterEach(async () => {
    for (const f of fixtures.splice(0)) {
        f.room.stop()
        await f.diagnostics.flush()
    }
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

function setup() {
    const provider = controlledNpcProvider()
    const fixture = npcRuntimeFixture(provider.decide, {
        cityOnly: true,
        timeoutMs: 1000,
    })
    fixtures.push(fixture)
    const recorder = getNpcRecorder(fixture.room)
    function latest() {
        const row = recorder.list(kaplyaId).items[0]
        if (row === undefined) {
            throw new Error('Expected a recorded turn')
        }
        return recorder.detail(kaplyaId, row.id)
    }
    return { ...fixture, provider, recorder, latest }
}

it('records only enabled turns, separates rejected drafts, and correlates movement with the eventual receipt', async () => {
    const f = setup()
    expect(f.recorder.status()).toMatchObject({
        recording: false,
        count: 0,
        bytes: 0,
    })
    f.talk()
    await f.advance()
    f.provider.turns[0]?.resolve(npcReply(null, { speech: 'Здравствуй.' }))
    await f.advance()
    expect(f.recorder.list(kaplyaId).items).toHaveLength(0)
    f.recorder.setRecording(true)
    f.alice.send({
        type: 'chat',
        targetId: kaplyaId,
        text: 'Проверь, есть ли принцесса в таверне.',
    })
    await f.advance()
    const target = nearbyScenarioPoint(f.room, f.actor)
    const decision = { type: 'move_to', target } as const
    f.provider.turns[1]?.resolve(
        npcReply(decision, {
            taskAcceptance: 'none',
            speech: 'Уже всё проверено!',
            done: false,
        })
    )
    await f.advance()
    expect(f.latest()?.attempts.map((attempt) => attempt.kind)).toEqual([
        'initial',
        'correction',
    ])
    expect(f.latest()?.attempts[1]?.input).toEqual(
        JSON.parse(JSON.stringify(f.provider.turns[2]?.context))
    )
    f.provider.turns[2]?.resolve(
        npcReply(decision, {
            taskAcceptance: 'accept',
            speech: 'Загляну в таверну.',
            done: true,
        })
    )
    await f.advance(50)
    const first = f.latest()
    expect(first?.status).toBe('started')
    expect(first?.taskId).toBe(first?.sourceId)
    expect(first?.events.map((event) => event.category)).toContain(
        'draft_rejected'
    )
    expect(first?.events.map((event) => event.category)).toContain(
        'speech_delivered'
    )
    const receipt = first?.events.find(
        (event) => event.category === 'action_started'
    )?.receiptId
    expect(receipt).toBeTruthy()
    expect(f.speech().map((message) => message.text)).not.toContain(
        'Уже всё проверено!'
    )
    f.recorder.setRecording(false)
    await f.advance(3000)
    expect(f.latest()).toMatchObject({ id: first?.id, status: 'completed' })
    expect(f.latest()?.events.at(-1)).toMatchObject({
        category: 'action_completed',
        receiptId: receipt,
        action: 'move_to',
    })
    expect(f.recorder.detail(miraId, first?.id ?? '')).toBeUndefined()
    expect(JSON.stringify(f.alice.sent)).not.toContain('replyCorrection')
    expect(JSON.stringify(f.lines)).not.toContain('replyCorrection')
})

it('does not reattach cancelled or cleared work to a newer conversation', async () => {
    const f = setup()
    f.recorder.setRecording(true)
    f.talk('Первый вопрос.')
    await f.advance()
    const first = f.latest()
    f.talk('Другой вопрос.')
    await f.advance()
    f.provider.turns[0]?.resolve(npcReply(null, { speech: 'Старый ответ.' }))
    await f.advance()
    expect(f.recorder.detail(kaplyaId, first?.id ?? '')).toMatchObject({
        status: 'cancelled',
        attempts: [{ status: 'cancelled', reply: null }],
    })
    expect(f.latest()?.status).toBe('running')
    expect(f.recorder.clear()).toMatchObject({
        recording: true,
        count: 0,
        bytes: 0,
    })
    f.provider.turns[1]?.resolve(npcReply(null, { speech: 'Второй ответ.' }))
    await f.advance()
    expect(f.recorder.status().count).toBe(0)
    expect(f.speech().map((entry) => entry.text)).toContain('Второй ответ.')
})

it('distinguishes a deadline from cancellation and never accepts a late reply', async () => {
    const f = setup()
    f.recorder.setRecording(true)
    f.talk()
    await f.advance(1100)
    const timedOut = f.latest()
    expect(timedOut).toMatchObject({
        status: 'timeout',
        attempts: [{ status: 'timeout' }],
    })
    f.provider.turns[0]?.resolve(npcReply(null, { speech: 'Поздно.' }))
    await f.advance()
    expect(f.latest()?.attempts[0]?.reply).toBeNull()
})

it('preserves only the bounded context and adds returned knowledge to the follow-up call', async () => {
    const f = setup()
    f.recorder.setRecording(true)
    const trace = beginNpcTrace(f.room, kaplyaId, 'dialogue', 'question')
    const state = createNpcAiState(
        {
            actorId: kaplyaId,
            role: 'companion',
            settings: defaultNpcAiSettings,
        },
        f.actor
    )
    const context = {
        actorId: kaplyaId,
        events: [],
        task: null,
        facts: [],
        memory: '',
        conversation: { recent: [{ text: 'x'.repeat(65000) }], relevant: [] },
        knowledgeScope: { canSearch: true, lookupsRemaining: 1 },
    } as unknown as NpcAiContext
    await invokeNpcAiTurn(
        state,
        context,
        {
            decide: (input) =>
                Promise.resolve(
                    input.knowledge === undefined
                        ? npcReply(null, {
                              informationRequest: {
                                  type: 'knowledge_search',
                                  query: 'лес',
                              },
                          })
                        : npcReply(null, { speech: 'В лесу много деревьев.' })
                ),
        },
        () => true,
        {
            trace,
            reserveCall: () => true,
            search: () =>
                Promise.resolve({
                    groups: ['world.common'],
                    memories: [],
                    entries: [
                        {
                            id: 'forest',
                            group: 'world.common',
                            text: 'В лесу растут деревья.',
                            source: 'authored:forest',
                        },
                    ],
                }),
        }
    )
    const calls = f.latest()?.attempts
    expect(calls?.[0]?.input).toMatchObject({ conversation: { recent: [] } })
    expect(calls?.[0]?.input).not.toHaveProperty('knowledge')
    expect(calls?.[1]).toMatchObject({
        kind: 'knowledge_search',
        input: { knowledge: { query: 'лес', entries: [{ id: 'forest' }] } },
    })
    expect(context.conversation?.recent).toHaveLength(1)
})

it('paginates lightweight summaries, limits history by character and discards retired identities', () => {
    const f = setup()
    f.recorder.setRecording(true)
    expect(beginNpcTrace(f.room, f.alice.actor.id, 'dialogue')).toBeUndefined()
    for (let index = 0; index < 55; index++) {
        beginNpcTrace(f.room, kaplyaId, 'dialogue', String(index))?.event(
            'reply_accepted',
            'accepted'
        )
    }
    expect(f.recorder.status().count).toBe(50)
    const first = f.recorder.list(kaplyaId)
    expect(first.items[0]).toMatchObject({ sourceId: '54' })
    expect(first.items[0]).not.toHaveProperty('attempts')
    expect(first.items[0]).not.toHaveProperty('events')
    const second = f.recorder.list(kaplyaId, first.nextBefore ?? '')
    expect(second.items[0]?.sourceId).toBe('39')
    expect(f.recorder.list(kaplyaId, 'bad-cursor').items).toHaveLength(0)
    f.actor.tags.add('state.retired')
    expect(f.recorder.status()).toMatchObject({ count: 0, bytes: 0 })
    expect(
        f.recorder.detail(kaplyaId, first.items[0]?.id ?? '')
    ).toBeUndefined()
})

it('evicts the oldest entries by UTF-8 bytes across the world before the per-actor cap', () => {
    const f = setup()
    f.recorder.setRecording(true)
    const data = 'я'.repeat(512 * 1024)
    beginNpcTrace(f.room, miraId, 'dialogue')?.event(
        'fixture',
        'accepted',
        data
    )
    for (let i = 0; i < 32; i++) {
        beginNpcTrace(f.room, kaplyaId, 'dialogue', String(i))?.event(
            'fixture',
            'accepted',
            data
        )
    }
    const status = f.recorder.status()
    expect(status.bytes).toBeLessThanOrEqual(status.maxBytes)
    expect(status.count).toBe(31)
    expect(f.recorder.list(miraId).items).toHaveLength(0)
    expect(f.latest()?.sourceId).toBe('31')
})

it('reports provider failures without copying exception text or infrastructure settings', async () => {
    const f = setup()
    f.recorder.setRecording(true)
    const trace = beginNpcTrace(f.room, kaplyaId, 'dialogue')
    const failure = new Error('SECRET_ERROR /home/SECRET_PATH')
    await expect(
        traceNpcCall(trace, { actorId: kaplyaId }, defaultNpcAiSettings, () =>
            Promise.reject(failure)
        )
    ).rejects.toBe(failure)
    trace?.fail(failure)
    expect(f.latest()).toMatchObject({
        status: 'failed',
        attempts: [{ status: 'failed', error: 'provider_error' }],
    })
    expect(JSON.stringify(f.latest())).not.toContain('SECRET_')
})

function cliOutput(
    name: 'codex' | 'claude',
    reply: ReturnType<typeof npcReply>,
    usage: Record<string, number>
) {
    return name === 'codex'
        ? [
              {
                  type: 'item.completed',
                  item: {
                      type: 'agent_message',
                      text: JSON.stringify(reply),
                  },
              },
              {
                  type: 'turn.completed',
                  usage,
                  debug: 'SECRET_STDOUT',
              },
          ]
              .map((line) => JSON.stringify(line))
              .join('\n')
        : JSON.stringify({
              type: 'result',
              subtype: 'success',
              is_error: false,
              structured_output: {
                  replyJson: JSON.stringify(reply),
              },
              usage,
              debug: 'SECRET_STDOUT',
          })
}

function expectRecordedWirePrompt(
    attempt: AdminTurnAttempt | undefined,
    wire: { input: string; instructions: string; schema: string },
    base: AdminPrompt | undefined
) {
    expect(attempt?.prompt).toMatchObject({
        instructions: wire.instructions,
        schema: wire.schema,
    })
    expect(attempt?.prompt?.instructions).toContain(
        'Classify only the current player message'
    )
    expect(attempt?.prompt?.instructions).toContain(
        base?.instructions.split('\n')[0]
    )
    expect(base?.instructions).not.toContain(
        'Classify only the current player message'
    )
    expect(attempt?.input['observation']).toMatchObject({
        knownPlaces: {
            rows: [
                [
                    'location:map-2-2',
                    'location',
                    'Новогород',
                    'map-2-2',
                    'Здесь',
                ],
            ],
        },
    })
    expect(wire.input).toBe(
        (attempt?.prompt?.inputPrefix ?? '') + JSON.stringify(attempt?.input)
    )
}

it.each(['codex', 'claude'] as const)(
    'captures %s wire instructions, actual model settings and numeric usage without CLI or credential data',
    async (name) => {
        const reply = npcReply(null, { speech: 'Привет!' })
        const usage = { input_tokens: 42, output_tokens: 6 }
        let input = '',
            instructions = '',
            schema = ''
        const spawn: NpcAiSpawn = (_command, args, options) => {
            const valueAfter = (flag: string) =>
                args[args.indexOf(flag) + 1] ?? ''
            instructions = readFileSync(
                options.cwd + '/instructions.txt',
                'utf8'
            )
            schema =
                name === 'codex'
                    ? readFileSync(valueAfter('--output-schema'), 'utf8')
                    : valueAfter('--json-schema')
            const stdout = cliOutput(name, reply, usage)
            return {
                stdin: {
                    end(value) {
                        input = value
                    },
                },
                stdout: Readable.from([stdout]),
                stderr: Readable.from(['SECRET_STDERR']),
                exited: Promise.resolve(0),
                kill: vi.fn(),
            }
        }
        const settings = {
            ...defaultNpcAiSettings,
            model: 'test-model',
            cliPath: '/SECRET_PATH/tool',
            reasoningEffort: 'ultra' as const,
        }
        const provider =
            name === 'codex'
                ? new CodexCliProvider({ spawn, log: vi.fn() })
                : new ClaudeCliProvider({ spawn, log: vi.fn() })
        const config = parseNpcAiConfig(
            {
                proactive: false,
                npcs: [{ actorId: kaplyaId, role: 'companion' }],
            },
            true,
            settings
        )
        const room = createCityTestRoom(undefined, { ai: { provider, config } })
        try {
            const recorder = getNpcRecorder(room)
            recorder.setRecording(true)
            await expect(
                provider.probe(
                    'dialogue',
                    settings,
                    new AbortController().signal
                )
            ).rejects.toThrow('startup reply')
            expect(recorder.status().count).toBe(0)
            const trace = beginNpcTrace(room, kaplyaId, 'dialogue')
            const context = {
                ...npcPromptFixture(),
                actorId: kaplyaId,
                memory: 'Известные факты',
                relationshipUtteranceId: 'player-message',
            }
            context.observation.knownPlaces = [
                {
                    key: 'location:map-2-2',
                    kind: 'location',
                    locationId: 'map-2-2',
                    name: 'Новогород',
                    direction: 'Здесь',
                },
            ]
            await traceNpcCall(trace, context, settings, () =>
                provider.decide(context, settings, new AbortController().signal)
            )
            const detail = recorder.detail(
                kaplyaId,
                recorder.list(kaplyaId).items[0]?.id ?? ''
            )
            const attempt = detail?.attempts[0]
            expectRecordedWirePrompt(
                attempt,
                { input, instructions, schema },
                adminPrompts(room, kaplyaId).prompts[0]
            )
            expect(attempt?.settings).toEqual(
                adminPrompts(room, kaplyaId).settings
            )
            expect(attempt).toMatchObject({
                sent: true,
                reply,
                usage,
                settings: {
                    provider: name,
                    model: settings.model,
                    reasoningEffort: name === 'claude' ? 'max' : 'ultra',
                },
            })
            expect(JSON.stringify(detail)).not.toContain('SECRET_')
            expect(JSON.stringify(adminPrompts(room, kaplyaId))).not.toContain(
                'SECRET_'
            )
            const previous = recorder.status().bytes
            const duplicate = beginNpcTrace(room, kaplyaId, 'dialogue')
            await traceNpcCall(duplicate, context, settings, () =>
                provider.decide(context, settings, new AbortController().signal)
            )
            expect(recorder.status().bytes - previous).toBeLessThan(
                previous / 2
            )
            expect(recorder.clear().bytes).toBe(0)
        } finally {
            room.stop()
        }
    }
)
