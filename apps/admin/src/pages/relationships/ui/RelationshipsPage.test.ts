import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import { matrixHref, parseRoute } from '@/shared/config'
import { adminLocale, setAdminLocale } from '@/shared/lib/i18n'

import RelationshipsPage from './RelationshipsPage.vue'

it('distinguishes unknown, neutral and negative values and identifies namesakes by server ID', async () => {
    const people = ['a', 'b', 'c'].map((id) => ({
        id,
        name: 'Одинаковое имя',
        kind: id === 'a' ? 'npc' : 'player',
        locationId: 'town',
    }))
    const forward = {
        fromId: 'a',
        toId: 'b',
        known: true,
        acquainted: true,
        relationship: { liking: 0, trust: -20, respect: 10, grudge: 3 },
    }
    vi.stubGlobal(
        'fetch',
        vi.fn(async () => Response.json({ at: 1, people, rows: [forward] }))
    )
    const previousLocale = adminLocale.value
    setAdminLocale('ru')
    const page = mount(RelationshipsPage, {
        props: { route: parseRoute('#/relationships') },
    })
    try {
        await flushPromises()
        const value = (from: string, to: string) =>
            page.get('a[href="' + matrixHref(from, to) + '"]').text()
        expect(value('a', 'b')).toBe('0')
        expect(value('b', 'a')).toBe('—')
        await page.get('button:nth-child(2)').trigger('click')
        expect(value('a', 'b')).toBe('-20')
        await page.get('input[aria-label="От кого"]').setValue('a')
        await page.get('input[aria-label="К кому"]').setValue('b')
        expect(page.findAll('td a')).toHaveLength(1)
        expect(value('a', 'b')).toBe('-20')
    } finally {
        page.unmount()
        setAdminLocale(previousLocale)
        vi.unstubAllGlobals()
    }
})

it('keeps the active metric, name filters and route IDs while switching translations', async () => {
    const npc = 'npc_cleric_1'
    const player = 'hero'
    const people = [
        { id: npc, name: 'Сестра Вера', kind: 'npc', locationId: 'map-2-2' },
        {
            id: player,
            name: 'Имя игрока',
            kind: 'player',
            locationId: 'map-2-2',
        },
    ]
    const fetch = vi.fn(async () => Response.json({ at: 1, people, rows: [] }))
    vi.stubGlobal('fetch', fetch)
    const previousLocale = adminLocale.value
    setAdminLocale('en')
    const page = mount(RelationshipsPage, {
        props: { route: parseRoute('#/relationships') },
    })
    try {
        await flushPromises()
        const from = page.get<HTMLInputElement>('input[aria-label="From"]')
        await from.setValue('Sister Vera')
        const to = page.get<HTMLInputElement>('input[aria-label="To"]')
        await to.setValue('Имя игрока')
        await page.get('select[aria-label="Location"]').setValue('map-2-2')
        await page.get('button:nth-child(2)').trigger('click')
        const cell = () => page.get('a[href="' + matrixHref(npc, player) + '"]')
        expect(cell().attributes('aria-label')).toContain('Sister Vera')
        expect(cell().attributes('aria-label')).toContain('Имя игрока')

        setAdminLocale('ru')
        await nextTick()
        expect(page.get('button[aria-pressed="true"]').text()).toBe('Доверие')
        expect(from.element.value).toBe('Sister Vera')
        expect(to.element.value).toBe('Имя игрока')
        expect(cell().attributes('aria-label')).toContain('Сестра Вера')
        expect(cell().attributes('aria-label')).toContain('Имя игрока')
        expect(fetch).toHaveBeenCalledTimes(1)
    } finally {
        page.unmount()
        setAdminLocale(previousLocale)
        vi.unstubAllGlobals()
    }
})
