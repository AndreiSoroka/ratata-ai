import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Readable } from 'node:stream'

import { expect, it, vi } from 'vitest'

import { ClaudeCliProvider } from '../src/ai/claudeCliProvider'
import { CodexCliProvider } from '../src/ai/codexCliProvider'
import { defaultNpcAiSettings } from '../src/ai/config'
import type { NpcAiProcess, NpcAiSpawn } from '../src/ai/npcCliProcess'
import type { NpcAiTelemetry } from '../src/ai/npcCliProvider'
import {
    NPC_DIALOGUE_CONTEXT_TARGET,
    type NpcPromptContext,
} from '../src/ai/npcPromptContext'
import type { NpcAiReply } from '../src/ai/types'
import { busyNpcPromptFixture } from './npcPromptFixture'

const spokenReply: NpcAiReply = {
    decision: null,
    speech: 'Хорошо.',
    memory: '',
    done: true,
    waitMs: 0,
}

function fakeChild(provider: 'claude' | 'codex') {
    const reply = JSON.stringify(spokenReply)
    const output =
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
    return {
        stdin: { end: vi.fn<(input: string) => void>() },
        stdout: Readable.from([output]),
        stderr: Readable.from([]),
        exited: Promise.resolve(0),
        kill: vi.fn(),
    } satisfies NpcAiProcess
}

it.each([
    ['codex', 'advisor'],
    ['claude', 'advisor'],
    ['codex', 'companion'],
    ['claude', 'city_coordinator'],
    ['codex', 'necromancer'],
    ['claude', 'necromancer'],
] as const)(
    'sends a bounded %s prompt and history for %s',
    async (name, role) => {
        const advisor = role === 'advisor' || role === 'necromancer'
        const fake = fakeChild(name)
        const logs: NpcAiTelemetry[] = []
        let systemPrompt = ''
        let schema = ''
        let cliSchema = ''
        const spawn: NpcAiSpawn = (_command, args, { cwd }) => {
            systemPrompt = readFileSync(join(cwd, 'instructions.txt'), 'utf8')
            cliSchema =
                name === 'claude'
                    ? (args[args.indexOf('--json-schema') + 1] ?? '')
                    : readFileSync(
                          args[args.indexOf('--output-schema') + 1] ?? '',
                          'utf8'
                      )
            schema =
                name === 'claude'
                    ? (systemPrompt.split('\n').at(-1) ?? '')
                    : cliSchema
            return fake
        }
        const options = {
            spawn,
            log: (entry: NpcAiTelemetry) => logs.push(entry),
        }
        const provider =
            name === 'claude'
                ? new ClaudeCliProvider(options)
                : new CodexCliProvider(options)
        const input = busyNpcPromptFixture(role)
        if (role === 'necromancer') {
            input.savvaPersuasion = { stage: 'available' }
        }

        await expect(
            provider.decide(
                input,
                name === 'claude'
                    ? {
                          ...defaultNpcAiSettings,
                          cliPath: 'claude',
                          model: 'sonnet',
                      }
                    : defaultNpcAiSettings,
                new AbortController().signal
            )
        ).resolves.toMatchObject({ speech: spokenReply.speech })
        const payload = fake.stdin.end.mock.calls[0]?.[0] ?? ''
        const stdin = payload.slice(payload.indexOf('\n') + 1)
        expect(Buffer.byteLength(stdin)).toBeLessThanOrEqual(
            NPC_DIALOGUE_CONTEXT_TARGET
        )
        expect(logs[0]).toMatchObject({
            inputBytes: Buffer.byteLength(stdin),
            instructionsBytes: Buffer.byteLength(systemPrompt),
            schemaBytes: Buffer.byteLength(cliSchema),
        })
        const projected = JSON.parse(stdin) as NpcPromptContext
        expect(projected.task).toEqual(input.task)
        expect(projected.events).toEqual(input.events)
        expect(projected.conversation?.person).toEqual(
            input.conversation?.person
        )
        expect(projected.conversation?.recent.map(({ id }) => id)).toEqual(
            [14, 15, 16, 17, 18, 19].map((id) => `line-${String(id)}`)
        )
        expect(projected.conversation?.relevant.map(({ id }) => id)).toEqual(
            [4, 3, 2, 1].map((id) => `line-${String(id)}`)
        )
        expect(input.conversation?.recent).toHaveLength(20)
        expect(input.observation.targets).toHaveLength(33)
        expect(systemPrompt.includes('savvaPersuasion applies')).toBe(
            role === 'necromancer'
        )
        expect(systemPrompt.includes('real needs from the city ledger')).toBe(
            role === 'city_coordinator'
        )
        expect(systemPrompt.includes('explicit return request')).toBe(
            role === 'companion'
        )
        expect(
            systemPrompt.includes('replyCorrection is an undelivered draft')
        ).toBe(false)
        expect(schema).toContain('"relationshipSignal"')
        expect(schema.includes('"enum":["move_to"]')).toBe(!advisor)
        expect(schema.includes('"cancel_control"')).toBe(!advisor)
        expect(
            Buffer.byteLength(systemPrompt) -
                (name === 'claude' ? Buffer.byteLength(schema) : 0)
        ).toBeLessThan(advisor ? 8 * 1024 : 16 * 1024)
        if (advisor) {
            expect(Buffer.byteLength(schema)).toBeLessThan(5 * 1024)
        }
    }
)
