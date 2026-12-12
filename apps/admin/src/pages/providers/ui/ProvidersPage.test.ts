import type { AdminProviderState } from '@my-game-ratata/contracts'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import { refreshKey } from '@/shared/api'

import ProvidersPage from './ProvidersPage.vue'

function state(model = 'original'): AdminProviderState {
    return {
        world: 'ready',
        providers: [
            {
                name: 'codex',
                label: 'Codex CLI',
                status: { state: 'ready' },
                active: true,
                choice: { enabled: true, model, reasoningEffort: 'config' },
                models: ['original'],
                efforts: ['config', 'high'],
            },
        ],
        assignments: [{ actorId: 'npc', role: 'companion', provider: 'codex' }],
    }
}

function delayedResponse() {
    let resolve!: (response: Response) => void
    const promise = new Promise<Response>((deliver) => {
        resolve = deliver
    })
    return { promise, resolve }
}

function openPage(...responses: Array<Response | Promise<Response>>) {
    const tick = ref(0)
    const calls: string[] = []
    const writes: unknown[] = []
    vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
        calls.push(init.method + ' ' + url.pathname)
        if (typeof init.body === 'string') writes.push(JSON.parse(init.body))
        return responses.shift()
    })
    const page = mount(ProvidersPage, {
        props: { local: false },
        attachTo: document.body,
        global: { provide: { [refreshKey]: tick } },
    })
    async function poll() {
        tick.value++
        await flushPromises()
    }
    return { page, calls, writes, poll }
}

afterEach(() => {
    vi.unstubAllGlobals()
    document.body.replaceChildren()
})

it('waits for the initial state and keeps the draft after a failed save', async () => {
    const { page, calls, poll } = openPage(
        new Response(null, { status: 503 }),
        Response.json(state()),
        Response.json({ error: 'Не удалось сохранить' }, { status: 400 }),
        Response.json(state('custom'))
    )
    try {
        await flushPromises()
        expect(page.get('[role="alert"]').text()).toContain(
            'Wait for the world to start.'
        )
        expect(page.find('form').exists()).toBe(false)
        await poll()
        const model = page.get<HTMLInputElement>('[name="codex.model"]')
        const form = page.get('form')
        await form.trigger('submit')
        expect(calls).toEqual(['GET /api/state', 'GET /api/state'])
        await model.setValue('custom')
        await form.trigger('submit')
        await flushPromises()
        expect(page.get('form [role="status"]').text()).toBe(
            'Не удалось сохранить'
        )
        expect(model.element.value).toBe('custom')
        await form.trigger('submit')
        await flushPromises()
        expect(page.get('form [role="status"]').text()).toBe('Saved')
        expect(calls.slice(2)).toEqual([
            'PUT /api/selection',
            'PUT /api/selection',
        ])
    } finally {
        page.unmount()
    }
})

it('refreshes health and assignments without resetting focus, selection or a draft', async () => {
    const checking = state()
    checking.providers[0]!.status = { state: 'checking' }
    const failed = state()
    failed.providers[0]!.status = {
        state: 'failed',
        reason: 'Проверьте авторизацию, доступность модели и лимиты провайдера.',
    }
    failed.providers[0]!.active = false
    failed.assignments[0]!.provider = null
    const { page, poll, calls } = openPage(
        Response.json(state()),
        Response.json({ ...state(), world: 'checking' }),
        Response.json(checking),
        Response.json(failed)
    )
    try {
        await flushPromises()
        const model = page.get<HTMLInputElement>('[name="codex.model"]')
        const effort = page.get<HTMLSelectElement>('select')
        const check = page.get<HTMLButtonElement>('fieldset button')
        model.element.focus()
        model.element.setSelectionRange(1, 4)
        await poll()
        expect(page.text()).toContain('Checking AI')
        expect(document.activeElement).toBe(model.element)
        expect(model.element.selectionStart).toBe(1)
        expect(model.element.selectionEnd).toBe(4)
        await model.setValue('draft')
        await effort.setValue('high')
        await check.trigger('click')
        await flushPromises()
        expect(calls.at(-1)).toBe('POST /api/check')
        expect(check.element.disabled).toBe(true)
        expect(page.text()).toContain('Checking…')
        await poll()
        expect(check.element.disabled).toBe(false)
        expect(page.text()).toContain(
            'Check authentication, model availability, and provider limits.'
        )
        expect(page.text()).not.toContain(
            'Проверьте авторизацию, доступность модели и лимиты провайдера.'
        )
        expect(page.text()).not.toContain('Active')
        expect(page.get('tbody').text()).toContain('—')
        expect(model.element.value).toBe('draft')
        expect(effort.element.value).toBe('high')
    } finally {
        page.unmount()
    }
})

it('keeps edits during a save, blocks double submission and ignores a late poll', async () => {
    const oldPoll = delayedResponse()
    const firstSave = delayedResponse()
    const { page, poll, writes } = openPage(
        Response.json(state()),
        oldPoll.promise,
        firstSave.promise,
        Response.json(state('second'))
    )
    try {
        await flushPromises()
        await poll()
        const model = page.get<HTMLInputElement>('[name="codex.model"]')
        const form = page.get('form')
        const save = page.get<HTMLButtonElement>('button[type="submit"]')
        await model.setValue('first')
        await form.trigger('submit')
        await form.trigger('submit')
        expect(save.element.disabled).toBe(true)
        expect(
            page.get<HTMLButtonElement>('fieldset button').element.disabled
        ).toBe(true)
        expect(writes).toHaveLength(1)
        expect(writes[0]).toMatchObject({
            selection: { codex: { model: 'first' } },
        })
        expect(model.element.matches(':disabled')).toBe(false)
        model.element.focus()
        await model.setValue('second')
        firstSave.resolve(Response.json(state('first')))
        await flushPromises()
        expect(page.text()).toContain('There are unsaved changes')
        expect(document.activeElement).toBe(model.element)
        expect(model.element.value).toBe('second')
        expect(save.element.disabled).toBe(false)
        await form.trigger('submit')
        await flushPromises()
        expect(writes[1]).toMatchObject({
            selection: { codex: { model: 'second' } },
        })
        expect(page.get('form [role="status"]').text()).toBe('Saved')
        oldPoll.resolve(Response.json({ ...state(), world: 'checking' }))
        await flushPromises()
        expect(
            page.get<HTMLInputElement>('[name="codex.model"]').element.value
        ).toBe('second')
        expect(page.text()).toContain('World running')
    } finally {
        page.unmount()
    }
})
