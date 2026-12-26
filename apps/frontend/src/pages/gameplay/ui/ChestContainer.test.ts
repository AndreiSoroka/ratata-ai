import {
    type ChestContainerSnapshot,
    INVENTORY_CAPACITY,
    type ItemInstanceSnapshot,
} from '@my-game-ratata/contracts'
import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

import type { UiSoundId } from '@/game/assets/soundCatalog'
import { characterFixture } from '@/game/testing/characterFixture'

import { gameUiSoundKey } from '../model/gameUiSound'
import ChestContainer from './ChestContainer.vue'

const items: ItemInstanceSnapshot[] = [
    { instanceId: 'food-1', itemId: 'food' },
    { instanceId: 'sword-2', itemId: 'simple_sword' },
    { instanceId: 'boots-3', itemId: 'boots' },
]
const bagItem: ItemInstanceSnapshot = { instanceId: 'bag-sword', itemId: 'old_sword' }

it('plays the inventory cue only when directional keys move focus', async () => {
    const playUiSound = vi.fn<(id: UiSoundId) => void>()
    const chest = { chestId: 'chest', items }
    const player = characterFixture('self', { inventory: [bagItem] })
    const wrapper = mount(ChestContainer, {
        props: { chest, player },
        attachTo: document.body,
        global: { provide: { [gameUiSoundKey]: playUiSound } },
    })
    try {
        await flushPromises()
        const food = wrapper.get('[data-dialog-action="chest:food-1"]')
        const sword = wrapper.get('[data-dialog-action="chest:sword-2"]')
        const backpack = wrapper.get('[data-dialog-action="bag:bag-sword"]')
        const takeAll = wrapper.get('[data-dialog-action="all"]')
        expect(document.activeElement).toBe(food.element)
        expect(playUiSound).not.toHaveBeenCalled()

        await food.trigger('keydown', { code: 'ArrowDown' })
        expect(document.activeElement).toBe(sword.element)
        await sword.trigger('keydown', { code: 'KeyA', key: 'ф' })
        expect(document.activeElement).toBe(backpack.element)
        await backpack.trigger('keydown', { code: 'KeyW', key: 'ц' })
        expect(document.activeElement).toBe(backpack.element)
        expect(playUiSound.mock.calls).toEqual([['uiSlotSelect'], ['uiSlotSelect']])

        await backpack.trigger('keydown', { code: 'Tab' })
        expect(document.activeElement).toBe(food.element)
        await food.trigger('keydown', { code: 'End' })
        expect(document.activeElement).toBe(takeAll.element)
        await takeAll.trigger('keydown', { code: 'Home' })
        expect(document.activeElement).toBe(food.element)
        await wrapper.setProps({ chest: { ...chest, items: items.slice(1) } })
        await flushPromises()
        expect(document.activeElement).toBe(sword.element)
        expect(playUiSound).toHaveBeenCalledTimes(2)
    } finally {
        wrapper.unmount()
    }
})

it('requires one free backpack slot per unidentified herb in a chest stack', async () => {
    const inventory: ItemInstanceSnapshot[] = Array.from({ length: 48 }, (_, index) => ({
        instanceId: `herb-${index}`,
        itemId: 'unknown_herb',
    }))
    const wrapper = mount(ChestContainer, {
        props: {
            chest: {
                chestId: 'chest',
                items: [{ instanceId: 'herb-stack', itemId: 'unknown_herb', quantity: 3 }],
            },
            player: characterFixture('self', { inventory }),
        },
        attachTo: document.body,
    })
    try {
        const stack = wrapper.get<HTMLButtonElement>('[data-dialog-action="chest:herb-stack"]')
        expect(stack.element.disabled).toBe(true)
        await wrapper.setProps({
            player: characterFixture('self', { inventory: inventory.slice(1) }),
        })
        expect(stack.element.disabled).toBe(false)
        await stack.trigger('click')
        expect(wrapper.emitted('command')).toEqual([
            [{ type: 'take_chest_item', chestId: 'chest', itemInstanceId: 'herb-stack' }],
        ])
    } finally {
        wrapper.unmount()
    }
})

describe('chest stack capacity', () => {
    it('uses open chest capacity for deposits and keeps focus on a usable action after updates', async () => {
        const player = characterFixture('self', {
            inventory: [
                { instanceId: 'wood', itemId: 'wood' },
                { instanceId: 'herb-one', itemId: 'herbs' },
                { instanceId: 'herbs-two', itemId: 'herbs', quantity: 2 },
            ],
        })
        const chestHerbs: ItemInstanceSnapshot = {
            instanceId: 'chest-herbs',
            itemId: 'herbs',
            quantity: 8,
        }
        const chest: ChestContainerSnapshot = {
            chestId: 'chest',
            capacity: 2,
            items: [chestHerbs],
        }
        const wrapper = mount(ChestContainer, { props: { chest, player }, attachTo: document.body })
        try {
            const heading = wrapper.get('[data-chest-pane="chest"] h3')
            const wood = wrapper.get<HTMLButtonElement>('[data-dialog-action="bag:wood"]')
            const herb = wrapper.get('[data-dialog-action="bag:herb-one"]')
            const herbs = wrapper.get('[data-dialog-action="bag:herbs-two"]')
            expect(heading.text()).toBe('Сундук 1 / 2')
            expect(wood.element.disabled).toBe(false)
            await flushPromises()
            wood.element.focus()

            const fullChest = { ...chest, items: [...chest.items, items[0]!] }
            await wrapper.setProps({ chest: fullChest })
            expect(heading.text()).toBe('Сундук 2 / 2')
            expect(wood.element.disabled).toBe(true)
            expect(herbs.attributes('disabled')).toBeDefined()
            expect(document.activeElement).toBe(herb.element)
            await wood.trigger('click')
            expect(wrapper.emitted('command')).toBeUndefined()
            await herb.trigger('keydown', { code: 'KeyF' })
            await herb.trigger('keyup', { code: 'KeyF' })
            expect(wrapper.emitted('command')).toEqual([
                [{ type: 'put_chest_item', chestId: 'chest', itemInstanceId: 'herb-one' }],
            ])

            await wrapper.setProps({
                chest: {
                    ...fullChest,
                    items: [{ ...chestHerbs, quantity: 9 }, items[0]!],
                },
            })
            expect(herb.attributes('disabled')).toBeDefined()
            expect(document.activeElement).toBe(wrapper.get('[data-chest-pane="bag"]').element)

            await wrapper.setProps({ chest })
            expect(wood.element.disabled).toBe(false)
            expect(document.activeElement).toBe(wood.element)
        } finally {
            wrapper.unmount()
        }
    })

    it('allows a whole stack that fits a partial bag stack at 50 slots, but refuses larger or unmatched stacks', async () => {
        const inventory: ItemInstanceSnapshot[] = Array.from({ length: 49 }, (_, index) => ({
            instanceId: `food-${String(index)}`,
            itemId: 'food',
            quantity: 5,
        }))
        inventory.push({ instanceId: 'herb-bag', itemId: 'herbs', quantity: 8 })
        const contents: ItemInstanceSnapshot[] = [
            { instanceId: 'herb-one', itemId: 'herbs' },
            { instanceId: 'herb-two', itemId: 'herbs', quantity: 2 },
            { instanceId: 'wood', itemId: 'wood' },
        ]
        const player = characterFixture('self', { inventory })
        const wrapper = mount(ChestContainer, {
            props: { chest: { chestId: 'chest', items: contents }, player },
            attachTo: document.body,
        })
        try {
            await flushPromises()
            expect(wrapper.get('.chest-capacity').text()).toContain('50 / 50 слотов')
            const one = wrapper.get('[data-dialog-action="chest:herb-one"]')
            expect(one.attributes('disabled')).toBeUndefined()
            expect(
                wrapper.get('[data-dialog-action="chest:herb-two"]').attributes('disabled')
            ).toBeDefined()
            expect(
                wrapper.get('[data-dialog-action="chest:wood"]').attributes('disabled')
            ).toBeDefined()
            expect(wrapper.get('[data-dialog-action="bag:herb-bag"]').attributes('title')).toBe(
                'Лечебные травы × 8'
            )
            expect(wrapper.get('[data-dialog-action="chest:herb-two"]').text()).toContain(
                'Лечебные травы × 2'
            )
            await one.trigger('click')
            expect(wrapper.emitted('command')).toEqual([
                [{ type: 'take_chest_item', chestId: 'chest', itemInstanceId: 'herb-one' }],
            ])
            expect(wrapper.get('[data-dialog-action="all"]').attributes('disabled')).toBeUndefined()
            await wrapper.get('[data-dialog-action="all"]').trigger('click')
            expect(wrapper.emitted('command')?.at(-1)).toEqual([
                { type: 'take_all_chest_items', chestId: 'chest' },
            ])
            await wrapper.setProps({
                player: {
                    ...player,
                    inventory: inventory.map((item) =>
                        item.itemId === 'herbs' ? { ...item, quantity: 9 } : item
                    ),
                },
            })
            expect(wrapper.get('[data-dialog-action="all"]').attributes('disabled')).toBeDefined()
            expect(one.attributes('disabled')).toBeDefined()
            expect(
                wrapper.get('[data-dialog-action="bag:herb-bag"]').attributes('disabled')
            ).toBeUndefined()
        } finally {
            wrapper.unmount()
        }
    })
})

it('labels a jar and allows a projected herb while disabling incompatible deposits', async () => {
    const player = characterFixture('self', {
        inventory: [
            { instanceId: 'herb', itemId: 'unknown_herb' },
            { instanceId: 'food', itemId: 'food' },
        ],
    })
    const chest: ChestContainerSnapshot = { chestId: 'jar', kind: 'jar', capacity: 4, items: [] }
    const wrapper = mount(ChestContainer, { props: { chest, player }, attachTo: document.body })
    try {
        expect(wrapper.get('h2').text()).toBe('Рюкзак и кувшин')
        expect(wrapper.get('[data-chest-pane="chest"] h3').text()).toBe('Кувшин 0 / 4')
        const food = wrapper.get<HTMLButtonElement>('[data-dialog-action="bag:food"]')
        const herb = wrapper.get<HTMLButtonElement>('[data-dialog-action="bag:herb"]')
        expect(food.element.disabled).toBe(true)
        expect(herb.element.disabled).toBe(false)
        await food.trigger('click')
        await herb.trigger('click')
        expect(wrapper.emitted('command')).toEqual([
            [{ type: 'put_chest_item', chestId: 'jar', itemInstanceId: 'herb' }],
        ])
    } finally {
        wrapper.unmount()
    }
})

describe('initial chest focus', () => {
    it.each(['KeyF', 'Enter', 'Space'])(
        'focuses the first item and waits for a new %s press',
        async (code) => {
            const wrapper = mount(ChestContainer, {
                props: {
                    chest: { chestId: 'chest', kind: 'chest', items },
                    player: characterFixture('self', { inventory: [bagItem] }),
                },
                attachTo: document.body,
            })
            try {
                await flushPromises()
                const all = wrapper.get('[data-dialog-action="all"]')
                const first = wrapper.get('[data-dialog-action="chest:food-1"]')
                expect(document.activeElement).toBe(first.element)
                expect(all.attributes('data-highlighted')).not.toBe('true')
                await first.trigger('keydown', { code, repeat: true })
                await first.trigger('keyup', { code })
                expect(wrapper.emitted('command')).toBeUndefined()
                await first.trigger('keydown', { code })
                await first.trigger('keyup', { code })
                expect(wrapper.emitted('command')).toEqual([
                    [{ type: 'take_chest_item', chestId: 'chest', itemInstanceId: 'food-1' }],
                ])
                await first.trigger('keydown', { code: 'ArrowUp' })
                expect(document.activeElement).toBe(all.element)
                expect(all.attributes('data-highlighted')).toBe('true')
            } finally {
                wrapper.unmount()
            }
        }
    )
    it('focuses Close when both sides are empty', async () => {
        const wrapper = mount(ChestContainer, {
            props: {
                chest: { chestId: 'chest', items: [] },
                player: characterFixture('self', { inventory: [] }),
            },
            attachTo: document.body,
        })
        try {
            await flushPromises()
            expect(document.activeElement).toBe(wrapper.get('[data-dialog-action="close"]').element)
        } finally {
            wrapper.unmount()
        }
    })
})

describe('two-sided chest keyboard interaction', () => {
    it('switches sides with A/D or arrows and confirms exactly one put or take with F', async () => {
        const player = characterFixture('self', { inventory: [bagItem] })
        const wrapper = mount(ChestContainer, {
            props: { chest: { chestId: 'chest', items }, player },
            attachTo: document.body,
        })
        try {
            await flushPromises()
            const food = wrapper.get('[data-dialog-action="chest:food-1"]')
            const own = wrapper.get('[data-dialog-action="bag:bag-sword"]')
            await food.trigger('keydown', { code: 'ArrowLeft' })
            expect(document.activeElement).toBe(own.element)
            await own.trigger('keydown', { code: 'ArrowRight' })
            expect(document.activeElement).toBe(food.element)
            await food.trigger('keydown', { code: 'KeyA', key: 'ф' })
            expect(document.activeElement).toBe(own.element)
            await own.trigger('keydown', { code: 'KeyF', key: 'а', repeat: true })
            expect(wrapper.emitted('command')).toBeUndefined()
            await own.trigger('keydown', { code: 'KeyF', key: 'а' })
            await own.trigger('keyup', { code: 'KeyF', key: 'а' })
            expect(wrapper.emitted('command')?.at(-1)).toEqual([
                { type: 'put_chest_item', chestId: 'chest', itemInstanceId: 'bag-sword' },
            ])
            expect(wrapper.findAll('[data-chest-pane="bag"] .chest-items button')).toHaveLength(1)
            await own.trigger('keydown', { code: 'KeyD', key: 'в' })
            expect(document.activeElement).toBe(food.element)
            await food.trigger('keydown', { code: 'KeyE', key: 'у' })
            expect(wrapper.emitted('command')).toHaveLength(1)
            await food.trigger('keydown', { code: 'KeyF', key: 'а' })
            await food.trigger('keyup', { code: 'KeyF', key: 'а' })
            expect(wrapper.emitted('command')?.at(-1)).toEqual([
                { type: 'take_chest_item', chestId: 'chest', itemInstanceId: 'food-1' },
            ])
            expect(wrapper.findAll('[data-chest-pane="chest"] .chest-items button')).toHaveLength(3)
        } finally {
            wrapper.unmount()
        }
    })
    it('keeps focus across snapshots and moves to the next item on the same side after removal', async () => {
        const wrapper = mount(ChestContainer, {
            props: { chest: { chestId: 'chest', items }, player: characterFixture('self') },
            attachTo: document.body,
        })
        try {
            await flushPromises()
            await wrapper
                .get('[data-dialog-action="chest:food-1"]')
                .trigger('keydown', { code: 'KeyS', key: 'ы' })
            const sword = wrapper.get('[data-dialog-action="chest:sword-2"]')
            expect(document.activeElement).toBe(sword.element)
            await wrapper.setProps({
                chest: { chestId: 'chest', items: items.map((item) => ({ ...item })) },
            })
            expect(document.activeElement).toBe(sword.element)
            await wrapper.setProps({ chest: { chestId: 'chest', items: [items[0]!, items[2]!] } })
            await flushPromises()
            expect(document.activeElement).toBe(
                wrapper.get('[data-dialog-action="chest:boots-3"]').element
            )
        } finally {
            wrapper.unmount()
        }
    })
    it('supports take-all, an empty side, modal Tab and Escape after clicking a plain header', async () => {
        const wrapper = mount(ChestContainer, {
            props: { chest: { chestId: 'chest', items }, player: characterFixture('self') },
            attachTo: document.body,
        })
        try {
            await flushPromises()
            const all = wrapper.get<HTMLButtonElement>('[data-dialog-action="all"]')
            all.element.focus()
            await all.trigger('keydown', { code: 'KeyF' })
            expect(wrapper.emitted('command')).toEqual([
                [{ type: 'take_all_chest_items', chestId: 'chest' }],
            ])
            await wrapper.setProps({ chest: { chestId: 'chest', items: [] } })
            await flushPromises()
            expect(wrapper.text()).toContain('Контейнер пуст')
            expect(document.activeElement).toBe(wrapper.get('[data-chest-pane="chest"]').element)
            await wrapper.get('[data-chest-pane="chest"]').trigger('keydown', { code: 'Tab' })
            expect(document.activeElement).toBe(wrapper.get('[data-dialog-action="close"]').element)
            await wrapper.get('h2').trigger('pointerdown')
            expect(document.activeElement).toBe(wrapper.get('[role="dialog"]').element)
            await wrapper.get('[role="dialog"]').trigger('keydown', { code: 'Escape' })
            expect(wrapper.emitted('close')).toHaveLength(1)
        } finally {
            wrapper.unmount()
        }
    })
})

describe('chest interaction with a full bag', () => {
    it('keeps put available in a full bag, excludes equipment, and blocks game keys', async () => {
        const worldKey = vi.fn<(event: KeyboardEvent) => void>()
        window.addEventListener('keydown', worldKey)
        const inventory: ItemInstanceSnapshot[] = Array.from(
            { length: INVENTORY_CAPACITY },
            (_, index) => ({ instanceId: `bag-${String(index)}`, itemId: 'food', quantity: 5 })
        )
        const player = characterFixture('self', {
            inventory,
            equipment: { weapon: { instanceId: 'equipped-sword', itemId: 'old_sword' } },
        })
        const wrapper = mount(ChestContainer, {
            props: { chest: { chestId: 'chest', items }, player },
            attachTo: document.body,
        })
        try {
            await flushPromises()
            expect(wrapper.text()).toContain('свободно 0')
            expect(
                wrapper.findAll('[data-chest-pane="chest"] .chest-items button:disabled')
            ).toHaveLength(3)
            expect(wrapper.get('[data-dialog-action="all"]').attributes('disabled')).toBeDefined()
            expect(wrapper.find('[data-dialog-action="bag:equipped-sword"]').exists()).toBe(false)
            const own = wrapper.get<HTMLButtonElement>('[data-dialog-action="bag:bag-0"]')
            expect(document.activeElement).toBe(own.element)
            await own.trigger('keydown', { code: 'KeyQ' })
            expect(worldKey).not.toHaveBeenCalled()
            await own.trigger('keydown', { code: 'KeyF', repeat: true })
            await own.trigger('keyup', { code: 'KeyF' })
            expect(wrapper.emitted('command')).toBeUndefined()
            await own.trigger('keydown', { code: 'KeyF' })
            expect(wrapper.emitted('command')?.at(-1)).toEqual([
                { type: 'put_chest_item', chestId: 'chest', itemInstanceId: 'bag-0' },
            ])

            await wrapper.setProps({
                player: {
                    ...player,
                    inventory: [{ ...inventory[0]!, quantity: 4 }, ...inventory.slice(1)],
                },
            })
            const apple = wrapper.get<HTMLButtonElement>('[data-dialog-action="chest:food-1"]')
            expect(apple.element.disabled).toBe(false)
            expect(wrapper.get('[data-dialog-action="all"]').attributes('disabled')).toBeUndefined()
            await apple.trigger('click')
            expect(wrapper.emitted('command')?.at(-1)).toEqual([
                { type: 'take_chest_item', chestId: 'chest', itemInstanceId: 'food-1' },
            ])
        } finally {
            wrapper.unmount()
            window.removeEventListener('keydown', worldKey)
        }
    })
})
