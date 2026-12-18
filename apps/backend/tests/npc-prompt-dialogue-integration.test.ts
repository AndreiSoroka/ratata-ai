import { PassThrough, Readable } from 'node:stream'

import { expect, it, vi } from 'vitest'

import { CodexCliProvider } from '../src/ai/codexCliProvider'
import type { NpcPromptContext } from '../src/ai/npcPromptContext'
import type { NpcAiReply } from '../src/ai/types'
import { waitForNpcAi } from './npcAiRoomHelpers'
import { npcReply, npcRuntimeFixture } from './npcAiRuntimeFixture'

function dialogueProvider(answer: (context: NpcPromptContext) => NpcAiReply) {
    return new CodexCliProvider({
        log: () => undefined,
        spawn: () => {
            const stdout = new PassThrough()
            return {
                stdin: {
                    end(input) {
                        const json = input.slice(input.indexOf('\n') + 1)
                        const reply = answer(
                            JSON.parse(json) as NpcPromptContext
                        )
                        const item = {
                            type: 'agent_message',
                            text: JSON.stringify(reply),
                        }
                        const output = [
                            { type: 'item.completed', item },
                            { type: 'turn.completed' },
                        ]
                        stdout.end(
                            output
                                .map((event) => JSON.stringify(event))
                                .join('\n')
                        )
                    },
                },
                stdout,
                stderr: Readable.from([]),
                exited: Promise.resolve(0),
                kill: () => stdout.destroy(),
            }
        },
    })
}

it('keeps the speaker, accepted errand and knowledge result connected after a longer socket conversation', async () => {
    vi.stubGlobal('Bun', { env: {} })
    vi.useFakeTimers()
    vi.setSystemTime(1000)
    const prompts: NpcPromptContext[] = []
    const request = 'Подойди ко мне и расскажи, как срубить дерево.'
    const query = 'рубка дерева топором древесина пень'
    const report = 'Дерево можно срубить топором.'
    const provider = dialogueProvider((context) => {
        prompts.push(context)
        if (context.knowledge !== undefined) {
            return npcReply({ type: 'speak', text: report })
        }
        if (context.task !== null) {
            return npcReply(null, {
                informationRequest: { type: 'knowledge_search', query },
            })
        }
        const message = context.events.find((event) => event.kind === 'message')
        if (message?.text === request) {
            return npcReply(
                { type: 'move_to', target: message.position },
                { taskAcceptance: 'accept', done: false, speech: 'Подойду.' }
            )
        }
        return npcReply(null, {
            speech: `Запомнила деталь ${String(prompts.length)}.`,
        })
    })
    const f = npcRuntimeFixture(provider.decide.bind(provider), {
        cityOnly: true,
        maxCallsPerMinute: 20,
        maxCallsPer10Minutes: 40,
        maxCallsPerHour: 60,
    })
    try {
        const notes = [
            'У реки растёт ива.',
            'На площади тихо.',
            'Я видел мельницу.',
            'Завтра пойду на рынок.',
            'Я несу с собой топор.',
        ]
        const converse = async (message: string, reply: string) => {
            // Space player messages across the ordinary four-requests-per-30s limit.
            vi.setSystemTime(Date.now() + 8_000)
            f.talk(message)
            await waitForNpcAi(() =>
                f.speech().some(({ text }) => text === reply)
            )
        }
        for (const [index, note] of notes.entries()) {
            await converse(note, `Запомнила деталь ${String(index + 1)}.`)
        }
        await converse(request, report)

        const [asked, lookup, answered] = prompts.slice(notes.length)
        if (
            asked === undefined ||
            lookup === undefined ||
            answered === undefined
        ) {
            throw new Error(
                'Expected the request, action receipt and lookup follow-up'
            )
        }
        const speaker = f.alice.actor.id
        expect(asked.conversation?.recent).toContainEqual(
            expect.objectContaining({ senderId: speaker, text: notes.at(-1) })
        )
        expect(asked.events).toContainEqual(
            expect.objectContaining({
                kind: 'message',
                senderId: speaker,
                text: request,
            })
        )
        expect(asked.conversation?.recent.at(-1)).toMatchObject({
            senderId: f.actor.id,
            text: `Запомнила деталь ${String(notes.length)}.`,
        })
        expect(
            asked.conversation?.recent.map(({ text }) => text)
        ).not.toContain(request)
        expect(
            asked.conversation?.recent.map(({ text }) => text)
        ).not.toContain(notes[0])
        for (const turn of [asked, lookup, answered]) {
            expect(turn.actorId).toBe(f.actor.id)
            expect(turn.conversation?.person?.id).toBe(speaker)
        }
        expect(lookup.task).toMatchObject({
            id: asked.events[0]?.id,
            requesterId: speaker,
            request,
        })
        expect(lookup.events).toContainEqual(
            expect.objectContaining({ kind: 'action', status: 'completed' })
        )
        expect(answered.task).toEqual(lookup.task)
        expect(answered.knowledge?.query).toBe(query)
        expect(answered.knowledge?.entries.map(({ id }) => id)).toContain(
            'forestry.chopping'
        )
    } finally {
        f.room.stop()
        await f.diagnostics.flush()
        vi.useRealTimers()
        vi.unstubAllGlobals()
    }
})
