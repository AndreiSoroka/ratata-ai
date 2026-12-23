import { COOKING_STARS, type OvenCookingSnapshot } from '@my-game-ratata/contracts'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import OvenPanel from './OvenPanel.vue'

const cooking: OvenCookingSnapshot = {
    successChance: 0.75,
    durationMs: 40_000,
    recipes: [
        { recipeId: 'bread', missingStars: [] },
        { recipeId: 'rusks', missingStars: [] },
        {
            recipeId: 'bitter_bun',
            missingStars: [COOKING_STARS.bitterBun, 'artisan.herbalist_healing_pair'],
        },
    ],
}

describe('oven panel', () => {
    it('shows authoritative batch settings and sends only available recipes, counting fresh ingredients', async () => {
        const view = mount(OvenPanel, {
            props: {
                ovenId: 'bakery-oven',
                oven: { status: 'burnt', batchId: 'past', cooking },
                inventory: [
                    { instanceId: 'grain', itemId: 'grain', quantity: 6 },
                    { instanceId: 'log-1', itemId: 'wood' },
                    { instanceId: 'log-2', itemId: 'wood' },
                    { instanceId: 'expired', itemId: 'bread', expiresAt: 10_000 },
                ],
                realTime: 10_000,
                serverTime: 1_000,
            },
        })
        try {
            expect(view.text()).toMatch(/75\s*% · 40 с/)
            expect(view.text()).toContain('Партия сгорела')
            expect(view.text()).toContain('Рецепт «Горькая булочка» ещё не открыт.')
            expect(view.text()).not.toContain('Лечебная пара')
            expect(view.get('.oven-recipe--locked').text()).toContain('Горькая булочка')
            expect(view.text()).toContain('Не хватает материалов для выпечки. Хлеб × 3.')
            expect(view.get('button[aria-label$="Сухари"]').attributes('disabled')).toBeDefined()
            expect(view.find('button[aria-label$="Горькая булочка"]').exists()).toBe(false)
            const slider = view.get<HTMLInputElement>('input[type=range]')
            expect(slider.element.value).toBe('3')
            expect(view.text()).toContain('Зерно × 9 · Топливо: Древесина × 2')
            expect(view.text()).toContain('Не хватает материалов для выпечки. Зерно × 3.')
            expect(view.get('button[aria-label$="Хлеб"]').attributes('disabled')).toBeDefined()
            await slider.setValue('2')
            expect(view.text()).toContain('Зерно × 6 · Топливо: Древесина × 2')
            await view.get('button[aria-label$="Хлеб"]').trigger('click')
            expect(view.emitted('command')).toEqual([
                [
                    {
                        type: 'oven_start',
                        ovenId: 'bakery-oven',
                        recipeId: 'bread',
                        quantity: 2,
                        requestId: expect.any(String),
                    },
                ],
            ])
        } finally {
            view.unmount()
        }
    })

    it('uses the game-time deadline and collects the displayed batch only when eligible', async () => {
        const view = mount(OvenPanel, {
            props: {
                ovenId: 'bakery-oven',
                oven: {
                    status: 'working',
                    batchId: 'current',
                    recipeId: 'bread',
                    quantity: 3,
                    startedAt: 500,
                    readyAt: 2_500,
                    cooking,
                },
                inventory: [],
                realTime: 100_000,
                serverTime: 1_000,
            },
        })
        try {
            expect(view.find('dialog').exists()).toBe(false)
            const ready = {
                status: 'ready',
                batchId: 'current',
                itemId: 'spoiled_food',
                quantity: 2,
                ownerOnlyUntil: 5_000,
                canCollect: false,
                cooking,
            } as const
            await view.setProps({ oven: ready })
            expect(view.text()).toContain('ещё 4 с')
            const collect = () =>
                view.findAll('button').find((button) => button.text() === 'Забрать')!
            expect(collect().attributes('disabled')).toBeDefined()
            await view.setProps({ oven: { ...ready, canCollect: true } })
            await collect().trigger('click')
            expect(view.emitted('command')).toEqual([
                [
                    {
                        type: 'oven_collect',
                        ovenId: 'bakery-oven',
                        batchId: 'current',
                        requestId: expect.any(String),
                    },
                ],
            ])
        } finally {
            view.unmount()
        }
    })
})
