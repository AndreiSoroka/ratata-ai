import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'

import { matrixHref, parseRoute } from '@/shared/config'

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
        vi.unstubAllGlobals()
    }
})
