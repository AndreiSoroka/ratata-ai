import { readFileSync } from 'node:fs'
import { Readable } from 'node:stream'

import { expect, it, vi } from 'vitest'

import {
    type NpcAmbientConversationContext,
    type NpcAmbientMemoryContext,
    parseAmbientConversation,
    parseAmbientMemory,
} from '../src/ai/ambientConversationProtocol'
import { ClaudeCliProvider } from '../src/ai/claudeCliProvider'
import { CodexCliProvider } from '../src/ai/codexCliProvider'
import { defaultNpcAiSettings } from '../src/ai/config'
import type { NpcAiProcess, NpcAiSpawn } from '../src/ai/npcCliProcess'

const claudeSettings = {
    ...defaultNpcAiSettings,
    cliPath: 'claude',
    model: 'sonnet',
}

function processResult(provider: 'claude' | 'codex', result: unknown) {
    const reply = JSON.stringify(result)
    const stdout =
        provider === 'claude'
            ? JSON.stringify({
                  type: 'result',
                  subtype: 'success',
                  is_error: false,
                  structured_output: { replyJson: reply },
              })
            : [
                  JSON.stringify({
                      type: 'item.completed',
                      item: { type: 'agent_message', text: reply },
                  }),
                  JSON.stringify({ type: 'turn.completed' }),
              ].join('\n')
    const stdin = { end: vi.fn<(input: string) => void>() }
    const process: NpcAiProcess = {
        stdin,
        stdout: Readable.from([stdout]),
        stderr: Readable.from([]),
        exited: Promise.resolve(0),
        kill: vi.fn(),
    }
    return { process, stdin }
}

const smithReply = 'Хочу проверить тягу.'
const conversationContext: NpcAmbientConversationContext = {
    actorId: 'npc_baker',
    participants: [
        { name: 'Пекарь', occupation: 'печёт хлеб' },
        { name: 'Кузнец', occupation: 'чинит утварь' },
    ],
    publicFacts: ['В Новогороде есть торговая площадь.'],
}
const ambientReply = {
    lines: [
        { speaker: 0, text: 'Как твоя новая печь?' },
        { speaker: 1, text: smithReply },
        { speaker: 0, text: 'Попробуй утром, пока ветра нет.' },
    ],
}
const memoryContext: NpcAmbientMemoryContext = {
    actorId: 'npc_smith',
    partnerName: 'Пекарь',
    previousSummary: 'Пекарь любит раннее утро.',
    lines: [
        { text: 'Как твоя новая печь?' },
        { text: 'Попробуй утром, пока ветра нет.' },
    ],
}
const memoryReply = {
    summary: 'Пекарь посоветовал проверить тягу утром.',
    sourceIndexes: [1],
}

it.each(['codex', 'claude'] as const)(
    'runs the isolated %s CLI with separate speech and memory protocols',
    async (name) => {
        const conversation = processResult(name, ambientReply)
        const memory = processResult(name, memoryReply)
        const prompts: string[] = []
        const spawn = vi.fn<NpcAiSpawn>((_command, args, options) => {
            const claude = name === 'claude'
            const flag = claude ? '--system-prompt-file' : '--output-schema'
            const protocol = readFileSync(
                args[args.indexOf(flag) + 1] ?? '',
                'utf8'
            )
            prompts.push(protocol)
            expect(options.cwd).toContain('ratata-npc-ai-')
            return prompts.length === 1 ? conversation.process : memory.process
        })
        const options = { spawn, log: () => undefined }
        const provider =
            name === 'claude'
                ? new ClaudeCliProvider(options)
                : new CodexCliProvider(options)
        const settings =
            name === 'claude' ? claudeSettings : defaultNpcAiSettings
        const { signal } = new AbortController()
        await expect(
            provider.decideAmbientConversation(
                conversationContext,
                settings,
                signal
            )
        ).resolves.toEqual(ambientReply)
        await expect(
            provider.decideAmbientMemory(memoryContext, settings, signal)
        ).resolves.toEqual(memoryReply)
        expect(prompts[0]).toContain('"required":["lines"]')
        expect(prompts[0]).not.toContain('sourceIndexes')
        expect(prompts[1]).toContain('"required":["summary","sourceIndexes"]')
        expect(conversation.stdin.end).toHaveBeenCalledWith(
            expect.stringContaining(JSON.stringify(conversationContext))
        )
        expect(memory.stdin.end).toHaveBeenCalledWith(
            expect.stringContaining(JSON.stringify(memoryContext))
        )
        expect(memory.stdin.end).not.toHaveBeenCalledWith(
            expect.stringContaining(smithReply)
        )
    }
)

it.each([
    { lines: ambientReply.lines.slice(0, 2) },
    {
        lines: [
            ...ambientReply.lines,
            ...ambientReply.lines,
            ...ambientReply.lines,
        ],
    },
    {
        lines: [
            { speaker: 1, text: 'Привет.' },
            ...ambientReply.lines.slice(1),
        ],
    },
    {
        lines: [
            { speaker: 0, text: 'Привет.\nСадись.' },
            ...ambientReply.lines.slice(1),
        ],
    },
    { ...ambientReply, decision: { type: 'move_to' } },
])('rejects invalid scene output before publishing any line', (value) => {
    expect(() => parseAmbientConversation(value)).toThrow()
})

it.each([
    { summary: null, sourceIndexes: [0] },
    { summary: 'Догадка.', sourceIndexes: [] },
    { summary: 'Догадка.', sourceIndexes: [2] },
    { summary: 'Догадка.', sourceIndexes: [0, 0] },
    { summary: 'Догадка.', sourceIndexes: [0.5] },
])('rejects a note without valid source lines', (value) => {
    expect(() => parseAmbientMemory(value, 2)).toThrow()
})

it('can choose to keep the previous memory', () => {
    const skip = { summary: null, sourceIndexes: [] }
    expect(parseAmbientMemory(skip, 2)).toEqual(skip)
})
