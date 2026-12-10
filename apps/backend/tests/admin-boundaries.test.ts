import assert from 'node:assert/strict'

import type { AdminProviderState } from '@my-game-ratata/contracts'
import { expect, it, vi } from 'vitest'

import { previewKnowledge } from '../src/ai/adminKnowledge'
import { GameRoom } from '../src/game/room'
import {
    createNpcAiSettingsHandler,
    openNpcAiSettings,
} from '../src/npcAiSettingsServer'

const worldMode = {
    readMode: () => 'online_ai' as const,
    writeMode: () => undefined,
}
const secret = 'private command line and environment'
const state: AdminProviderState = {
    world: 'ai_unavailable',
    providers: [
        {
            name: 'claude',
            label: 'Claude',
            active: false,
            status: { state: 'failed', reason: secret },
            choice: { enabled: true, model: 'opus', reasoningEffort: 'config' },
            models: ['opus'],
            efforts: ['config'],
        },
    ],
    assignments: [],
}
const handle = createNpcAiSettingsHandler(
    {
        worldMode,
        npcAi: {
            view: () => state,
            recheck: () => state,
            update: () => Promise.reject(new Error(secret)),
        },
    },
    { port: 3002, shared: true, hostname: '0.0.0.0' }
)

it('rejects rebinding on a shared listener and keeps CLI and storage errors private', async () => {
    for (const [method, path] of [
        ['GET', 'state'],
        ['PUT', 'selection'],
        ['POST', 'check'],
    ] as const) {
        function send(host: string) {
            return handle(
                new Request('http://' + host + ':3002/api/' + path, {
                    method,
                    headers: {
                        host: host + ':3002',
                        origin: 'http://' + host + ':4174',
                        'content-type': 'application/json',
                        'sec-fetch-site': 'same-site',
                    },
                    ...(method === 'GET'
                        ? {}
                        : { body: JSON.stringify({ provider: 'claude' }) }),
                }),
                '192.168.1.12'
            )
        }
        expect((await send('foreign.example')).status).toBe(403)
        const shared = await send('192.168.1.10')
        expect(shared.status).toBe(method === 'PUT' ? 400 : 200)
        expect(await shared.text()).not.toContain(secret)
    }
    expect(state.providers[0]?.status).toMatchObject({ reason: secret })
})

it('rejects overlapping ports before opening a listener', () => {
    expect(() =>
        openNpcAiSettings({ worldMode }, { GAME_ADMIN_UI_PORT: '3002' })
    ).toThrow(/separate ports/)
})

it('stops the private embedding worker when the inspector abandons a search', async () => {
    vi.stubGlobal('Bun', { env: {} })
    const room = new GameRoom()
    try {
        const actor = room.getCharacter('npc_friendly_girl_1')
        assert(actor !== undefined)
        const controller = new AbortController()
        const stop = vi.fn()
        const result = await previewKnowledge(
            room,
            actor,
            'Кузнец',
            {
                embed: (texts) => {
                    controller.abort()
                    return Promise.resolve(texts.map(() => [1]))
                },
                stop,
            },
            controller.signal
        )
        expect(result).toBeUndefined()
        expect(stop).toHaveBeenCalledTimes(1)
    } finally {
        room.stop()
        vi.unstubAllGlobals()
    }
})
