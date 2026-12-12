import type {
    AdminTurnAttempt,
    AdminTurnDetail,
} from '@my-game-ratata/contracts'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'

import { refreshKey } from '@/shared/api'
import { characterHref, parseRoute } from '@/shared/config'
import { initializeAdminLocale, setAdminLocale } from '@/shared/lib/i18n'

import type { Profile } from '../model/labels'
import CharacterTurns from './CharacterTurns.vue'

beforeEach(() => setAdminLocale('ru'))
afterEach(() => {
    localStorage.removeItem('ratata.admin.locale')
    initializeAdminLocale()
})

function turn(id: string): AdminTurnDetail {
    const attempt: AdminTurnAttempt = {
        number: 1,
        kind: 'initial',
        settings: {
            provider: 'custom',
            model: 'fixture',
            reasoningEffort: 'low',
            serviceTier: null,
            timeoutMs: 5000,
        },
        prompt: null,
        input: {
            conversation: { text: id },
            events: [{ text: '<img src=x onerror=alert(1)>' }],
        },
        sent: true,
        reply: { speech: '<script>danger()</script>' },
        error: null,
        status: 'completed',
        startedAt: 1,
        durationMs: 3,
        usage: null,
    }
    return {
        id,
        actorId: 'npc',
        kind: 'dialogue',
        sourceId: 'sender',
        taskId: null,
        startedAt: 1,
        updatedAt: 2,
        status: 'accepted',
        attemptCount: 1,
        provider: 'custom',
        model: 'fixture',
        attempts: [attempt],
        events: [
            {
                at: 1,
                category: 'reply_accepted',
                reason: null,
                action: null,
                receiptId: null,
            },
            {
                at: 2,
                category: 'task_limit',
                reason: 'Исходный результат',
                action: null,
                receiptId: null,
            },
        ],
    }
}

it('keeps the selected turn stable, compares across calls and removes expired data', async () => {
    const tick = ref(0)
    let expired = false
    const route = (id: string) =>
        parseRoute(characterHref('npc', 'turns', { turn: id }))
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: URL) => {
            const id = url.searchParams.get('turnId')
            if (!id)
                return Response.json({
                    items: expired ? [] : [turn('new'), turn('old')],
                    nextBefore: null,
                })
            if (expired)
                return Response.json(
                    { error: 'not found', code: 'record_unavailable' },
                    { status: 404 }
                )
            return Response.json(turn(id))
        })
    )
    const page = mount(CharacterTurns, {
        props: { actor: { id: 'npc' } as Profile, route: route('old') },
        global: { provide: { [refreshKey]: tick } },
    })
    try {
        await flushPromises()
        expect(page.get('nav a[aria-current]').attributes('href')).toContain(
            'turn=old'
        )
        expect(page.text()).toContain('<script>danger()</script>')
        expect(page.findAll('img,script')).toHaveLength(0)
        expect(page.text()).toContain('Ответ принят')
        const compare = page
            .findAll('button')
            .find((button) => button.text() === 'Выбрать для сравнения')
        expect(compare).toBeDefined()
        await compare!.trigger('click')
        await page.setProps({ route: route('new') })
        await flushPromises()
        await page.get('select').setValue('1')
        expect(page.text()).toContain('/conversation/text')
        expect(page.text()).toContain('"before": "old"')
        expect(page.text()).toContain('"after": "new"')
        setAdminLocale('en')
        await nextTick()
        expect(page.text()).toContain('Reply accepted')
        expect(page.get('[title="task_limit"]').text()).toBe(
            'Task limit reached'
        )
        expect(page.text()).toContain('Исходный результат')
        expect(page.text()).toContain('"before": "old"')
        expect(page.text()).toContain('<script>danger()</script>')
        expect(page.get('nav a[aria-current]').attributes('href')).toContain(
            'turn=new'
        )
        setAdminLocale('ru')
        expired = true
        tick.value++
        await flushPromises()
        expect(page.text()).toContain('Запись или персонаж больше недоступны.')
        expect(page.text()).not.toContain('danger()')
        setAdminLocale('en')
        await nextTick()
        expect(page.text()).toContain(
            'The record or character is no longer available.'
        )
    } finally {
        page.unmount()
        vi.unstubAllGlobals()
    }
})

it('anchors a visible turn when a new one arrives and returns from a historic page to the latest', async () => {
    const tick = ref(0)
    let updated = false
    let detailReads = 0
    const requests: string[] = []
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: URL) => {
            const id = url.searchParams.get('turnId')
            if (id) {
                detailReads++
                return Response.json(turn(id))
            }
            const cursor = url.searchParams.get('before') ?? ''
            requests.push(cursor)
            return cursor
                ? Response.json({ items: [turn('archive')], nextBefore: null })
                : Response.json({
                      items: updated
                          ? [turn('new'), turn('old')]
                          : [turn('old')],
                      nextBefore: 'old',
                  })
        })
    )
    const page = mount(CharacterTurns, {
        props: {
            actor: { id: 'npc' } as Profile,
            route: parseRoute(characterHref('npc', 'turns', { turn: 'old' })),
        },
        global: { provide: { [refreshKey]: tick } },
    })
    try {
        await flushPromises()
        const list = page.get('nav').element
        list.scrollTop = 35
        const row = page.get('nav a').element
        vi.spyOn(row, 'getBoundingClientRect').mockImplementation(() => {
            const top = Array.from(list.children).indexOf(row) * 55
            return { top, bottom: top + 60 } as DOMRect
        })
        updated = true
        tick.value++
        await flushPromises()
        expect(list.scrollTop).toBe(90)
        expect(page.get('nav a[aria-current]').attributes('href')).toContain(
            'turn=old'
        )
        expect(detailReads).toBe(1)
        const click = async (label: string) => {
            const button = page
                .findAll('button')
                .find((item) => item.text() === label)
            expect(button).toBeDefined()
            await button!.trigger('click')
            await flushPromises()
        }
        await click('Ранее')
        expect(page.get('nav a').attributes('href')).toContain('turn=archive')
        expect(requests.at(-1)).toBe('old')
        await click('К последним')
        expect(requests.at(-1)).toBe('')
        expect(page.get('nav a').attributes('href')).toContain('turn=new')
        expect(window.location.hash).toBe('#/characters/npc/turns')
    } finally {
        page.unmount()
        vi.unstubAllGlobals()
        window.history.replaceState(null, '', '/')
    }
})

it('does not suggest requesting a model turn from a scripted NPC', async () => {
    vi.stubGlobal(
        'fetch',
        vi.fn(async () => Response.json({ items: [], nextBefore: null }))
    )
    const page = mount(CharacterTurns, {
        props: {
            actor: { id: 'npc', aiEnabled: false } as Profile,
            route: parseRoute(characterHref('npc', 'turns')),
        },
    })
    try {
        await flushPromises()
        expect(page.text()).toContain(
            'У сценарного NPC нет собственных вызовов модели'
        )
        expect(page.text()).not.toContain('Включите запись')
    } finally {
        page.unmount()
        vi.unstubAllGlobals()
    }
})
