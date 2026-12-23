import type { CartographySnapshot } from '@my-game-ratata/contracts'
import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import { nextTick } from 'vue'

import { gameLocale, setGameLocale } from '@/shared/lib/i18n'

import NestorCartography from './NestorCartography.vue'

it('explains why a copy has not started before showing its countdown', async () => {
    const view: CartographySnapshot = {
        learned: true,
        canCopy: false,
        canMerge: false,
        columns: 5,
        rows: 5,
        maps: [],
        surveys: [],
    }
    const nestor = { supplies: [], offerMaps: [] }
    const order = { id: 'order-1', name: 'Земли Новогорода', coverage: 3, remaining: 4 }
    const previousLocale = gameLocale.value
    setGameLocale('ru')
    const wrapper = mount(NestorCartography, {
        props: {
            view: {
                ...view,
                nestor: {
                    ...nestor,
                    orders: [{ ...order, waiting: { reason: 'queued' } }],
                },
            },
            gold: 4,
            serverTime: 1000,
        },
    })
    try {
        expect(wrapper.get('[role="status"]').text()).toBe('В очереди')
        await wrapper.setProps({
            view: {
                ...view,
                nestor: {
                    ...nestor,
                    orders: [
                        {
                            ...order,
                            waiting: {
                                reason: 'missing_supplies',
                                missing: [
                                    { itemId: 'map_paper', quantity: 1 },
                                    { itemId: 'map_ink', quantity: 2 },
                                ],
                            },
                        },
                    ],
                },
            },
        })
        expect(wrapper.get('[role="status"]').text()).toBe(
            'На городском складе не хватает бумаги (1 лист) и чернил (2 ед.).'
        )
        setGameLocale('en')
        await nextTick()
        expect(wrapper.get('[role="status"]').text()).toBe(
            'The city warehouse is short of paper (1 sheet) and ink (2).'
        )
        setGameLocale('ru')
        await wrapper.setProps({
            view: {
                ...view,
                nestor: {
                    ...nestor,
                    orders: [{ ...order, readyAt: 4000 }],
                },
            },
        })
        expect(wrapper.text()).toContain('Готовится · 3 с')
        expect(wrapper.find('[role="status"]').exists()).toBe(false)
        await wrapper.setProps({ serverTime: 4000 })
        expect(wrapper.text()).toContain('Забрать за 4')
    } finally {
        wrapper.unmount()
        setGameLocale(previousLocale)
    }
})
