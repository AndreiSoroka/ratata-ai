import { describe, expect, it } from 'vitest'

import { NpcAiProviderControl } from '../src/ai/providerControl'
import {
    defaultNpcAiSelection,
    type NpcAiProviderName,
    type NpcAiProviderSelection,
} from '../src/ai/providerSelection'
import type { NpcAiSelectionStore } from '../src/ai/providerSettings'
import type { NpcAiContext, NpcAiModelSettings } from '../src/ai/types'
import {
    createNpcAiSettingsHandler,
    npcAiSettingsAddress,
} from '../src/npcAiSettingsServer'

const findExecutable = (path: string) => `/bin/${path}`
const reply = {
    decision: null,
    memory: '',
    done: true,
    waitMs: 0,
    taskAcceptance: 'none' as const,
    companionOrder: null,
    speech: null,
}

function fixture(
    options: {
        failing?: (
            name: NpcAiProviderName,
            settings: NpcAiModelSettings
        ) => boolean
        stored?: NpcAiProviderSelection
    } = {}
) {
    const calls: Array<{
        name: NpcAiProviderName
        actorId: string
        settings: NpcAiModelSettings
    }> = []
    const saved: NpcAiProviderSelection[] = []
    const store: NpcAiSelectionStore = {
        load: () => Promise.resolve(options.stored),
        save: (selection) => {
            saved.push(selection)
            return Promise.resolve()
        },
    }
    const control = new NpcAiProviderControl({
        env: {},
        findExecutable,
        store,
        createProvider: (name) => ({
            probe(_schema, settings) {
                return options.failing?.(name, settings) === true
                    ? Promise.reject(new Error(`${name} probe timed out`))
                    : Promise.resolve()
            },
            decide(context, settings) {
                calls.push({ name, actorId: context.actorId, settings })
                return Promise.resolve(reply)
            },
            decideNecromancer(context, settings) {
                calls.push({ name, actorId: context.actorId, settings })
                return Promise.resolve({
                    choice: 0,
                    note: '',
                    bark: 'steady',
                    speech: null,
                })
            },
        }),
    })
    return { control, calls, saved }
}

const signal = new AbortController().signal
const context = (actorId: string) => ({ actorId }) as NpcAiContext
const baseSettings: NpcAiModelSettings = {
    cliPath: '/bin/codex',
    model: 'gpt-6-luna',
    reasoningEffort: 'medium',
    serviceTier: 'default',
    timeoutMs: 60_000,
}

function selection(
    codex: Partial<NpcAiProviderSelection['codex']>,
    claude: Partial<NpcAiProviderSelection['claude']>
): NpcAiProviderSelection {
    const defaults = defaultNpcAiSelection()
    return {
        codex: { ...defaults.codex, ...codex },
        claude: { ...defaults.claude, ...claude },
    }
}

async function settled(control: NpcAiProviderControl): Promise<void> {
    for (let attempt = 0; attempt < 20; attempt += 1) {
        if (
            control.view().providers.every((p) => p.status.state !== 'checking')
        ) {
            return
        }
        await new Promise((resolve) => setTimeout(resolve, 0))
    }
}

describe('NPC AI provider selection', () => {
    it('keeps the old default: the first passing provider, with the other one still shown', async () => {
        const { control, calls } = fixture({
            failing: (name) => name === 'codex',
        })
        const ready = await control.verify(signal)
        expect(ready.name).toBe('claude')
        const view = control.view()
        expect(view.world).toBe('ready')
        expect(
            view.providers.map((p) => [
                p.name,
                p.choice.enabled,
                p.status.state,
            ])
        ).toEqual([
            ['codex', false, 'failed'],
            ['claude', true, 'ready'],
        ])
        await ready.provider.decide(
            context('npc_friendly_girl_1'),
            baseSettings,
            signal
        )
        expect(calls[0]).toMatchObject({
            name: 'claude',
            settings: {
                cliPath: '/bin/claude',
                model: 'sonnet',
                reasoningEffort: 'medium',
            },
        })
    })

    it('mixes providers per NPC and applies model and reasoning changes live', async () => {
        const { control, calls, saved } = fixture()
        const ready = await control.verify(signal)
        expect(ready.name).toBe('codex')
        const next = selection(
            { enabled: true, model: 'gpt-6-luna', reasoningEffort: 'high' },
            { enabled: true, model: 'opus', reasoningEffort: 'config' }
        )
        const view = await control.update(next)
        expect(saved).toEqual([next])
        const assigned = view.assignments.map((row) => row.provider)
        expect(assigned.filter((name) => name === 'codex')).toHaveLength(7)
        expect(assigned.filter((name) => name === 'claude')).toHaveLength(7)
        await settled(control)

        for (const row of view.assignments) {
            await ready.provider.decide(
                context(row.actorId),
                baseSettings,
                signal
            )
        }
        expect(calls.map((call) => call.name)).toEqual(assigned)
        const necromancer = view.assignments.find(
            (row) => row.role === 'necromancer'
        )
        const necromancerCall = calls.find(
            (call) => call.actorId === necromancer?.actorId
        )
        // "config" keeps the authored fast effort for the necromancer.
        expect(necromancerCall?.settings).toMatchObject(
            necromancer?.provider === 'claude'
                ? {
                      model: 'opus',
                      reasoningEffort: 'low',
                      cliPath: '/bin/claude',
                  }
                : {
                      model: 'gpt-6-luna',
                      reasoningEffort: 'high',
                      cliPath: '/bin/codex',
                  }
        )
        expect(calls.every((call) => call.settings.timeoutMs === 60_000)).toBe(
            true
        )
    })
})

describe('NPC AI provider persistence and failures', () => {
    it('restores a saved mix and refuses to disable every provider', async () => {
        const stored = selection(
            { enabled: true },
            { enabled: true, model: 'haiku' }
        )
        const { control } = fixture({ stored })
        expect((await control.verify(signal)).name).toBe('codex+claude')
        await expect(
            control.update(selection({ enabled: false }, { enabled: false }))
        ).rejects.toThrow('Enable at least one')
        await expect(
            control.update(
                selection({ enabled: true, model: '--dangerous' }, {})
            )
        ).rejects.toThrow('model')
    })

    it('stops routing to a provider whose recheck failed while another works', async () => {
        const { control, calls } = fixture({
            failing: (name, settings) =>
                name === 'claude' && settings.model === 'broken',
        })
        const ready = await control.verify(signal)
        await control.update(
            selection({ enabled: true }, { enabled: true, model: 'broken' })
        )
        await settled(control)
        const view = control.view()
        expect(view.providers.find((p) => p.name === 'claude')?.status).toEqual(
            {
                state: 'failed',
                reason: 'claude probe timed out',
            }
        )
        expect(new Set(view.assignments.map((row) => row.provider))).toEqual(
            new Set(['codex'])
        )
        await ready.provider.decide(
            context('npc_princess_1'),
            baseSettings,
            signal
        )
        expect(calls.at(-1)?.name).toBe('codex')
    })

    it('reports unavailability before the world starts', async () => {
        const { control } = fixture({ failing: () => true })
        await expect(control.verify(signal)).rejects.toThrow(
            'No configured NPC AI provider'
        )
        expect(control.view().world).toBe('ai_unavailable')
    })
})

describe('NPC AI settings page', () => {
    it('binds to loopback unless another host is chosen explicitly', () => {
        expect(npcAiSettingsAddress({})).toEqual({
            hostname: '127.0.0.1',
            port: 3002,
            shared: false,
        })
        expect(
            npcAiSettingsAddress({
                GAME_AI_SETTINGS_HOST: '0.0.0.0',
                GAME_AI_SETTINGS_PORT: '4000',
            })
        ).toEqual({
            hostname: '0.0.0.0',
            port: 4000,
            shared: true,
        })
    })

    it('rejects foreign hosts and cross-site writes and accepts its own page', async () => {
        const { control } = fixture()
        await control.verify(signal)
        const handle = createNpcAiSettingsHandler(
            {
                worldMode: {
                    readMode: () => 'online_ai',
                    writeMode: () => undefined,
                },
                npcAi: control,
            },
            npcAiSettingsAddress({})
        )
        const page = await handle(
            new Request('http://127.0.0.1:3002/', {
                headers: { host: '127.0.0.1:3002' },
            })
        )
        expect(page.status).toBe(302)
        expect(page.headers.get('location')).toBe('http://127.0.0.1:4174/')
        expect(page.headers.get('content-security-policy')).toContain(
            "default-src 'none'"
        )
        const rebinding = await handle(
            new Request('http://evil.test:3002/api/state', {
                headers: { host: 'evil.test:3002' },
            })
        )
        expect(rebinding.status).toBe(403)

        const body = JSON.stringify({
            selection: selection({ enabled: true }, { enabled: true }),
        })
        const write = (headers: Record<string, string>) =>
            handle(
                new Request('http://localhost:3002/api/selection', {
                    method: 'PUT',
                    body,
                    headers: {
                        host: 'localhost:3002',
                        'content-type': 'application/json',
                        ...headers,
                    },
                })
            )
        expect((await write({ origin: 'http://evil.test' })).status).toBe(403)
        expect((await write({ 'sec-fetch-site': 'cross-site' })).status).toBe(
            403
        )
        const saved = await write({
            origin: 'http://localhost:3002',
            'sec-fetch-site': 'same-origin',
        })
        expect(saved.status).toBe(200)
        const view = (await saved.json()) as ReturnType<
            NpcAiProviderControl['view']
        >
        expect(view.providers.every((p) => p.choice.enabled)).toBe(true)
    })
})
