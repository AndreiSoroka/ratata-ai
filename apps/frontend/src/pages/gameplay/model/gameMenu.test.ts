import type { ClientMessage } from '@my-game-ratata/contracts'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import App from '@/app/App.vue'

import type { UiSoundId } from '../../../game/assets/soundCatalog'
import type { RatataGameOptions } from '../../../game/runtime/runtimeOptions'
import { characterFixture, worldFixture } from '../../../game/testing/characterFixture'
import { clickWithPointer } from '../../../game/testing/clickWithPointer'
import { stubReadyGameServer } from '../../../game/testing/stubReadyGameServer'
import ActionHotbar from '../ui/ActionHotbar.vue'

const runtime = vi.hoisted(() => ({
    options: undefined as RatataGameOptions | undefined,
    pendingStart: undefined as Promise<void> | undefined,
    stop: vi.fn<(reason?: 'logout') => void>(),
    release: vi.fn<() => void>(),
    play: vi.fn<(id: UiSoundId) => void>(),
    send: vi.fn<(command: ClientMessage) => void>(),
}))
vi.mock('../../../game/runtime/ratataGame', () => ({
    RatataGame: class {
        public constructor(options: RatataGameOptions) {
            runtime.options = options
        }
        public start(): Promise<void> {
            if (runtime.pendingStart) return runtime.pendingStart
            runtime.options?.onStatus('Connected')
            const player = characterFixture('self')
            runtime.options?.onSnapshot(worldFixture([player]), player.id)
            return Promise.resolve()
        }
        public readonly planting = {
            set: () => undefined,
            preview: () => undefined,
            subscribe: () => () => undefined,
        }
        public projectPosition(): undefined {
            return undefined
        }
        public sendCommand(command: ClientMessage): void {
            runtime.send(command)
        }
        public cancelChat(): void {
            runtime.options?.onChatState({ active: false, draft: '', maxLength: 100 })
        }
        public releaseUiControls(): void {
            runtime.release()
        }
        public playUiSound(id: UiSoundId): void {
            runtime.play(id)
        }
        public stop = runtime.stop
        public setInteractionTarget(): void {
            /* Renderer is outside this App test. */
        }
        public setCombatTarget(): void {
            /* Renderer is outside this App test. */
        }
        public isInteractionVisible(): boolean {
            return true
        }
        public isCharacterVisible(): boolean {
            return true
        }
    },
}))
beforeEach(stubReadyGameServer)
afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
    runtime.options = undefined
    runtime.pendingStart = undefined
})

async function joined() {
    const wrapper = mount(App, {
        attachTo: document.body,
        global: { stubs: { SpeechBubbles: true, AdventurePanel: true, NearbyInteraction: true } },
    })
    await wrapper.get('#nickname').setValue('СеверныйСтранник')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    return wrapper
}
async function pressKey(code: string, repeat = false): Promise<void> {
    const target = document.activeElement ?? document.body
    target.dispatchEvent(
        new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true, repeat })
    )
    await flushPromises()
}
const pressEscape = (repeat = false) => pressKey('Escape', repeat)

it('opens inventory with I from the menu after Character and gives focus to the bag', async () => {
    const wrapper = await joined()
    try {
        await pressEscape()
        const menu = wrapper.get('.game-menu')
        expect(document.activeElement).toBe(menu.get('[data-dialog-action="resume"]').element)
        await pressKey('Home')
        expect(runtime.play.mock.calls).toEqual([['uiOpen']])
        await pressKey('ArrowDown')
        expect(document.activeElement).toBe(menu.get('[data-dialog-action="character"]').element)
        await pressKey('ArrowDown')
        const action = menu.get('[data-dialog-action="inventory"]')
        expect(action.attributes('aria-label')).toBe('Инвентарь · I')
        expect(action.find('[data-input-icon="I"]').exists()).toBe(true)
        expect(document.activeElement).toBe(action.element)
        await pressKey('KeyI', true)
        expect(wrapper.find('.game-menu').exists()).toBe(true)
        await pressKey('KeyI')
        expect(wrapper.find('.game-menu').exists()).toBe(false)
        const inventory = wrapper.get('[role="dialog"][aria-label="Инвентарь и снаряжение"]')
        expect(inventory.element.contains(document.activeElement)).toBe(true)
        await pressEscape()
        expect(wrapper.find('.inventory-overlay').exists()).toBe(false)
        expect(wrapper.find('.game-menu').exists()).toBe(false)
        expect(runtime.play.mock.calls).toEqual([
            ['uiOpen'],
            ['uiSelect'],
            ['uiSelect'],
            ['uiOpen'],
            ['uiClose'],
        ])
    } finally {
        wrapper.unmount()
    }
})

it('cues the transition from the menu to the character window and actual tab changes', async () => {
    const wrapper = await joined()
    try {
        await pressEscape()
        await wrapper.get('[data-dialog-action="character"]').trigger('click')
        await flushPromises()
        expect(wrapper.find('.game-menu').exists()).toBe(false)
        const character = wrapper.get('[role="dialog"][aria-label="Персонаж"]')
        await character.get('#character-stats-tab').trigger('click')
        await character.get('#character-development-tab').trigger('click')
        await character.get('#character-development-tab').trigger('click')
        await pressEscape()
        expect(character.element.isConnected).toBe(false)
        expect(runtime.play.mock.calls).toEqual([
            ['uiOpen'],
            ['uiOpen'],
            ['uiSelect'],
            ['uiBookClose'],
        ])
    } finally {
        wrapper.unmount()
    }
})

it('opens markers and scenarios from the game menu and lets Escape return to the world', async () => {
    const wrapper = await joined()
    try {
        await pressEscape()
        await wrapper.get('[data-dialog-action="markers"]').trigger('click')
        await flushPromises()
        expect(wrapper.find('.game-menu').exists()).toBe(false)
        expect(wrapper.find('[role="dialog"][aria-label="Метки"]').exists()).toBe(true)
        await pressEscape()
        expect(wrapper.find('[aria-label="Метки"]').exists()).toBe(false)
        await pressEscape()
        await wrapper.get('[data-dialog-action="scenarios"]').trigger('click')
        await flushPromises()
        expect(wrapper.find('[role="dialog"][aria-label="Сценарии"]').exists()).toBe(true)
        expect(wrapper.find('.game-menu').exists()).toBe(false)
    } finally {
        wrapper.unmount()
    }
})
it.each([
    ['markers', '[role="dialog"][aria-label="Метки"]'],
    ['character', '[role="dialog"][aria-label="Персонаж"]'],
    ['inventory', '[role="dialog"][aria-label="Инвентарь и снаряжение"]'],
    ['leave', '#nickname'],
])(
    'asks before replacing a scenario draft with %s and runs only the confirmed transition',
    async (action, destination) => {
        const wrapper = await joined()
        const switchWindow = async () => {
            await clickWithPointer(wrapper.get('button[aria-label="Игровое меню"]').element)
            await flushPromises()
            await wrapper.get(`[data-dialog-action="${action}"]`).trigger('click')
            await flushPromises()
        }
        try {
            await pressEscape()
            await wrapper.get('[data-dialog-action="scenarios"]').trigger('click')
            await flushPromises()
            const name = wrapper.get('input[maxlength="80"]')
            await name.setValue('Черновик')
            await switchWindow()
            expect(document.activeElement?.textContent?.trim()).toBe('Продолжить редактирование')
            expect(runtime.stop).not.toHaveBeenCalled()
            await pressEscape()
            expect(document.activeElement).toBe(name.element)
            expect(name.element).toHaveProperty('value', 'Черновик')
            await switchWindow()
            await wrapper
                .findAll('button')
                .find((button) => button.text() === 'Сбросить изменения')!
                .trigger('click')
            await flushPromises()
            expect(name.element.isConnected).toBe(false)
            expect(wrapper.find(destination).exists()).toBe(true)
        } finally {
            wrapper.unmount()
        }
    }
)

it('can leave a pending startup through Escape or the visible menu button before any snapshot arrives', async () => {
    let complete!: () => void
    runtime.pendingStart = new Promise<void>((resolve) => {
        complete = resolve
    })
    const wrapper = await joined()
    try {
        expect(wrapper.find('[aria-label="Ресурсы игрока"]').exists()).toBe(false)
        await pressEscape()
        expect(wrapper.find('.game-menu').exists()).toBe(true)
        expect(wrapper.get('[data-dialog-action="inventory"]').attributes('disabled')).toBeDefined()
        await pressEscape()
        await clickWithPointer(wrapper.get('button[aria-label="Игровое меню"]').element)
        await flushPromises()
        expect(wrapper.find('.game-menu').exists()).toBe(true)
        await wrapper.get('[data-dialog-action="leave"]').trigger('click')
        await flushPromises()
        expect(runtime.stop).toHaveBeenCalledExactlyOnceWith()
        expect(runtime.send).not.toHaveBeenCalledWith({ type: 'abandon_life' })
        expect(wrapper.find('.game-screen').exists()).toBe(false)
        expect(document.activeElement).toBe(wrapper.get('#nickname').element)
        complete()
        await flushPromises()
        expect(wrapper.find('.game-screen').exists()).toBe(false)
        expect(wrapper.get('form button').attributes('disabled')).toBeUndefined()
        expect(wrapper.find('.join-error').exists()).toBe(false)
    } finally {
        complete()
        wrapper.unmount()
    }
})
it.each(['error', 'cancel'] as const)(
    'keeps an unconfirmed generated name create-only after startup %s',
    async (outcome) => {
        let complete!: () => void
        runtime.pendingStart = new Promise<void>((resolve) => {
            complete = resolve
        })
        const wrapper = mount(App, {
            attachTo: document.body,
            global: {
                stubs: { SpeechBubbles: true, AdventurePanel: true, NearbyInteraction: true },
            },
        })
        try {
            const proposed = wrapper.get<HTMLInputElement>('#nickname').element.value
            await wrapper.get('form').trigger('submit')
            await flushPromises()
            expect(runtime.options?.createOnly).toBe(true)
            if (outcome === 'error') runtime.options?.onError('Connection failed')
            else {
                await pressEscape()
                await wrapper.get('[data-dialog-action="leave"]').trigger('click')
            }
            await flushPromises()
            expect(wrapper.get<HTMLInputElement>('#nickname').element.value).toBe(proposed)
            await wrapper.get('form').trigger('submit')
            await flushPromises()
            expect(runtime.options?.nickname).toBe(proposed)
            expect(runtime.options?.createOnly).toBe(true)
            complete()
            await flushPromises()
        } finally {
            complete()
            wrapper.unmount()
        }
    }
)
it('opens a local menu, traps its confirmation and exits through cleanup without retiring the character', async () => {
    const wrapper = await joined()
    try {
        await pressEscape()
        expect(
            wrapper.get('[role="dialog"][aria-label="Игровое меню"]').attributes('aria-modal')
        ).toBe('true')
        expect(runtime.release).toHaveBeenCalledOnce()
        expect(runtime.stop).not.toHaveBeenCalled()
        await pressEscape()
        expect(wrapper.find('.game-menu').exists()).toBe(false)
        await clickWithPointer(wrapper.get('button[aria-label="Игровое меню"]').element)
        await flushPromises()
        await wrapper.get('[data-dialog-action="leave"]').trigger('click')
        await flushPromises()
        expect(runtime.stop).toHaveBeenCalledExactlyOnceWith('logout')
        expect(runtime.send).not.toHaveBeenCalledWith({ type: 'abandon_life' })
        expect(wrapper.find('.game-screen').exists()).toBe(false)
        expect(document.activeElement).toBe(wrapper.get('#nickname').element)
        await wrapper.get('form').trigger('submit')
        await flushPromises()
        expect(wrapper.find('.game-menu').exists()).toBe(false)
        expect(wrapper.find('.game-screen').exists()).toBe(true)
    } finally {
        wrapper.unmount()
    }
})
it('closes inventory and chat separately before a later Escape opens the game menu', async () => {
    const wrapper = await joined()
    try {
        runtime.options?.onInventoryToggle()
        await flushPromises()
        expect(wrapper.find('.inventory-overlay').exists()).toBe(true)
        await pressEscape()
        expect(wrapper.find('.inventory-overlay').exists()).toBe(false)
        expect(wrapper.find('.game-menu').exists()).toBe(false)
        expect(runtime.play.mock.calls).toEqual([['uiOpen'], ['uiClose']])
        await pressEscape(true)
        expect(wrapper.find('.game-menu').exists()).toBe(false)
        runtime.options?.onChatState({ active: true, draft: 'не отправлять', maxLength: 100 })
        await flushPromises()
        await pressEscape()
        expect(wrapper.find('.chat-input').exists()).toBe(false)
        expect(wrapper.find('.game-menu').exists()).toBe(false)
        expect(runtime.send).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'chat' }))
        await pressEscape()
        expect(wrapper.find('.game-menu').exists()).toBe(true)
    } finally {
        wrapper.unmount()
    }
})
it('replaces the open menu for a disconnected fallen hero and leaves without retiring', async () => {
    const wrapper = await joined()
    try {
        const fallen = characterFixture('self', { alive: false })
        runtime.options?.onSnapshot(worldFixture([fallen]), fallen.id)
        await flushPromises()
        await pressEscape()
        expect(wrapper.find('.death-overlay').exists()).toBe(true)
        expect(wrapper.find('.game-menu').exists()).toBe(true)
        runtime.options?.onStatus('Disconnected')
        runtime.options?.onDisconnected?.()
        await pressEscape()
        expect(wrapper.find('.game-menu').exists()).toBe(false)
        const cancel = wrapper.get('.connection-recovery [data-dialog-action="cancel"]')
        expect(document.activeElement).toBe(cancel.element)
        await pressKey('Enter')
        expect(runtime.stop).toHaveBeenCalledExactlyOnceWith()
        expect(runtime.send).not.toHaveBeenCalledWith({ type: 'abandon_life' })
        expect(wrapper.find('#nickname').exists()).toBe(true)
    } finally {
        wrapper.unmount()
    }
})

it('cancels active chat before an inventory that still holds DOM focus', async () => {
    const wrapper = await joined()
    try {
        runtime.options?.onInventoryToggle()
        await flushPromises()
        runtime.options?.onChatState({ active: true, draft: 'draft', maxLength: 100 })
        await flushPromises()
        await pressEscape()
        expect(wrapper.find('.chat-input').exists()).toBe(false)
        expect(wrapper.find('.inventory-overlay').exists()).toBe(true)
        expect(wrapper.find('.game-menu').exists()).toBe(false)
    } finally {
        wrapper.unmount()
    }
})

it('keeps hidden inventory unchanged on death and returns focus to the death dialog after the menu', async () => {
    const wrapper = await joined()
    try {
        runtime.options?.onInventoryToggle()
        await flushPromises()
        const fallen = characterFixture('self', { alive: false })
        runtime.options?.onSnapshot(worldFixture([fallen]), fallen.id)
        await flushPromises()
        expect(document.activeElement).toBe(wrapper.get('.death-overlay__card').element)
        await pressEscape()
        expect(wrapper.find('.game-menu').exists()).toBe(true)
        expect(wrapper.find('.inventory-overlay').exists()).toBe(true)
        expect(wrapper.get('.death-overlay').element.closest('[inert]')).not.toBeNull()
        await pressEscape()
        expect(wrapper.find('.game-menu').exists()).toBe(false)
        expect(document.activeElement).toBe(wrapper.get('.death-overlay__card').element)
        expect(wrapper.find('.inventory-overlay').exists()).toBe(true)
        expect(runtime.send).not.toHaveBeenCalledWith({ type: 'abandon_life' })
    } finally {
        wrapper.unmount()
    }
})

it('restores the world focus when the menu opened with a HUD button focused', async () => {
    const wrapper = await joined()
    try {
        const button = wrapper.get<HTMLButtonElement>('button[aria-label="Игровое меню"]')
        const canvas = document.createElement('canvas')
        canvas.dataset.gameCanvas = ''
        canvas.tabIndex = 0
        wrapper.get('.game-host').element.append(canvas)
        button.element.focus()
        await pressEscape()
        await flushPromises()
        await pressEscape()
        expect(document.activeElement).toBe(canvas)
    } finally {
        wrapper.unmount()
    }
})

it('releases a closed hotbar picker whose Vue template ref became null', async () => {
    const wrapper = await joined()
    try {
        await wrapper.getComponent(ActionHotbar).vm.edit(2)
        await wrapper.get('.hotbar-picker button').trigger('click')
        await flushPromises()
        expect(wrapper.find('.hotbar-picker').exists()).toBe(false)
        await pressEscape()
        expect(wrapper.find('.game-menu').exists()).toBe(true)
    } finally {
        wrapper.unmount()
    }
})

it('clears selection and cancels a ritual before a subsequent Escape opens the menu', async () => {
    const wrapper = await joined()
    try {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ' }))
        await flushPromises()
        expect(wrapper.get('.hotbar').attributes('data-selected-target-key')).toBeDefined()
        await pressEscape()
        expect(wrapper.get('.hotbar').attributes('data-selected-target-key')).toBeUndefined()
        expect(wrapper.find('.game-menu').exists()).toBe(false)
        const praying = characterFixture('self', {
            abilities: {
                known: ['pray'],
                cooldowns: {},
                barrier: null,
                casting: {
                    abilityId: 'pray',
                    mode: 'purify_grave',
                    targetId: 'grave',
                    target: { kind: 'grave', id: 'grave' },
                    startedAt: 100_000,
                    completesAt: 150_000,
                },
            },
        })
        runtime.options?.onSnapshot(worldFixture([praying]), praying.id)
        await flushPromises()
        await pressEscape()
        expect(runtime.send).toHaveBeenCalledWith({ type: 'cancel_prayer' })
        expect(wrapper.find('.game-menu').exists()).toBe(false)
        runtime.options?.onSnapshot(worldFixture([characterFixture('self')]), 'self')
        await flushPromises()
        await pressEscape()
        expect(wrapper.find('.game-menu').exists()).toBe(true)
    } finally {
        wrapper.unmount()
    }
})

it('consumes planting Escape before the main game menu and allows another slot activation', async () => {
    const wrapper = await joined()
    try {
        const hotbar = wrapper.getComponent(ActionHotbar)
        await hotbar.vm.edit(3)
        await flushPromises()
        await hotbar
            .get('.hotbar-picker')
            .findAll('button')
            .find((button) => button.text().startsWith('Саженец'))!
            .trigger('click')
        hotbar.vm.activate(3)
        await flushPromises()
        expect(wrapper.find('[aria-label="Посадка дерева"]').exists()).toBe(true)
        await pressEscape()
        expect(wrapper.find('[aria-label="Посадка дерева"]').exists()).toBe(false)
        expect(wrapper.find('.game-menu').exists()).toBe(false)
        hotbar.vm.activate(3)
        await flushPromises()
        expect(wrapper.find('[aria-label="Посадка дерева"]').exists()).toBe(true)
    } finally {
        wrapper.unmount()
    }
})

it('closes Character above an inert death dialog before Escape can reopen the menu', async () => {
    const wrapper = await joined()
    try {
        const fallen = characterFixture('self', { alive: false })
        runtime.options?.onSnapshot(worldFixture([fallen]), fallen.id)
        await flushPromises()
        await pressEscape()
        await wrapper.get('[data-dialog-action="character"]').trigger('click')
        await flushPromises()
        const character = wrapper.get('[role="dialog"][aria-label="Персонаж"]')
        const death = wrapper.get('.death-overlay__card')
        expect(death.element.closest('[inert]')).not.toBeNull()
        await pressEscape()
        expect(character.element.isConnected).toBe(false)
        expect(wrapper.find('.game-menu').exists()).toBe(false)
        expect(document.activeElement).toBe(death.element)
        await pressEscape()
        expect(wrapper.find('.game-menu').exists()).toBe(true)
    } finally {
        wrapper.unmount()
    }
})
