import type { ClientMessage } from '@my-game-ratata/contracts'
import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import { type ChatInputState, chatMaxLength } from '@/game/runtime/chatInput'
import { RuntimeChatInput } from '@/game/runtime/runtimeChatInput'
import { handleRuntimeKeyDown } from '@/game/runtime/runtimeKeyDown'
import { RuntimeMovementControls } from '@/game/runtime/runtimeMovementControls'
import type { RatataGameOptions } from '@/game/runtime/runtimeOptions'
import { focusWorldInput } from '@/game/ui/keyboardOwnership'

import GameChat from './GameChat.vue'

const inactiveDraft = {
    active: false,
    draft: '',
    maxLength: chatMaxLength,
} satisfies ChatInputState

function key(target: HTMLElement, code: string, value = code): KeyboardEvent {
    const event = new KeyboardEvent('keydown', {
        code,
        key: value,
        bubbles: true,
        cancelable: true,
    })
    target.dispatchEvent(event)
    return event
}

function pointerClick(target: Element): Promise<void> {
    target.dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true, cancelable: true }))
    return nextTick()
}

it('passes game and copy keys through the history and its pointer-only buttons', async () => {
    const wrapper = mount(GameChat, {
        props: { entries: [], state: inactiveDraft },
        attachTo: document.body,
    })
    const heard = vi.fn<(event: KeyboardEvent) => void>()
    window.addEventListener('keydown', heard)
    try {
        await pointerClick(wrapper.get('button[aria-expanded]').element)
        const history = wrapper.get('ol').element
        history.focus()
        expect(key(history, 'KeyW', 'ц').defaultPrevented).toBe(false)
        expect(key(history, 'ArrowUp').defaultPrevented).toBe(false)
        expect(key(history, 'Enter').defaultPrevented).toBe(false)
        const copy = new KeyboardEvent('keydown', {
            code: 'KeyC',
            key: 'c',
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
        })
        history.dispatchEvent(copy)
        expect(copy.defaultPrevented).toBe(false)
        const tab = wrapper.get('button').element
        tab.focus()
        key(tab, 'KeyD', 'в')
        key(tab, 'KeyF', 'а')
        expect(heard.mock.calls.map(([event]) => event.code)).toEqual([
            'KeyW',
            'ArrowUp',
            'Enter',
            'KeyC',
            'KeyD',
            'KeyF',
        ])
    } finally {
        window.removeEventListener('keydown', heard)
        wrapper.unmount()
    }
})

it('keeps chat buttons out of Tab and activates them only from the pointer', async () => {
    const wrapper = mount(GameChat, {
        props: { entries: [], state: inactiveDraft },
    })
    try {
        const toggle = wrapper.get('button[aria-expanded]')
        expect(toggle.attributes('aria-expanded')).toBe('false')
        expect(wrapper.get('.chat-history__preview').text()).toBe(
            'Здесь появятся услышанные реплики.'
        )
        await pointerClick(toggle.element)
        const history = wrapper.get('ol')
        Object.defineProperties(history.element, {
            clientHeight: { value: 100 },
            scrollHeight: { value: 300 },
        })
        await history.trigger('scroll')
        await wrapper.setProps({
            entries: [{ id: 'incoming', channel: 'say', name: 'Мира', text: 'Привет', at: 1 }],
        })
        expect(wrapper.findAll('button')).toHaveLength(5)
        for (const button of wrapper.findAll('button')) {
            expect(button.attributes('tabindex')).toBe('-1')
            expect(button.attributes('data-world-hud-button')).toBeDefined()
            const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
            button.element.dispatchEvent(down)
            expect(down.defaultPrevented).toBe(true)
        }
        expect(history.attributes('tabindex')).toBe('-1')
        toggle.element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
        await wrapper.vm.$nextTick()
        expect(toggle.attributes('aria-expanded')).toBe('true')
        await pointerClick(toggle.element)
        expect(toggle.attributes('aria-expanded')).toBe('false')
    } finally {
        wrapper.unmount()
    }
})

it('suspends a draft when a history selection ends outside the panel and restores it on Enter', async () => {
    const canvas = document.createElement('canvas')
    canvas.dataset.gameCanvas = 'true'
    canvas.tabIndex = 0
    document.body.append(canvas)
    const wrapper = mount(GameChat, {
        props: { entries: [], state: inactiveDraft },
        attrs: { onDraft: (text: string) => chat.setDraft(text), onSuspend: () => chat.suspend() },
        attachTo: document.body,
    })
    const send = vi.fn<(command: ClientMessage) => void>()
    const move = vi.fn<(code: string) => void>()
    const chat = new RuntimeChatInput(
        (state) => {
            void wrapper.setProps({ state })
        },
        focusWorldInput,
        undefined,
        () => focusWorldInput(true)
    )
    const actions = {
        chat,
        send,
        move,
        movement: new RuntimeMovementControls(send),
        options: {} as RatataGameOptions,
    }
    const listener = (event: KeyboardEvent) => handleRuntimeKeyDown(event, actions)
    window.addEventListener('keydown', listener)
    try {
        await pointerClick(wrapper.get('button[aria-expanded]').element)
        canvas.focus()
        key(canvas, 'Enter', 'Enter')
        await wrapper.vm.$nextTick()
        const editor = wrapper.get<HTMLInputElement>('input[data-public-chat-input]')
        expect(document.activeElement).toBe(editor.element)
        expect(key(editor.element, 'KeyW', 'ц').defaultPrevented).toBe(false)
        await editor.setValue('Привет')
        const composing = new KeyboardEvent('keydown', {
            code: 'Enter',
            key: 'Enter',
            isComposing: true,
            bubbles: true,
            cancelable: true,
        })
        editor.element.dispatchEvent(composing)
        expect(composing.defaultPrevented).toBe(false)
        expect(chat.isActive).toBe(true)
        expect(send).not.toHaveBeenCalled()
        const history = wrapper.get('ol').element
        const startSelection = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
        history.dispatchEvent(startSelection)
        expect(startSelection.defaultPrevented).toBe(false)
        history.focus()
        canvas.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
        await wrapper.vm.$nextTick()
        expect(chat.isActive).toBe(false)
        expect(send).not.toHaveBeenCalled()
        expect(document.activeElement).toBe(canvas)
        key(canvas, 'KeyD', 'в')
        expect(move).toHaveBeenCalledExactlyOnceWith('KeyD')
        send.mockClear()
        key(canvas, 'Enter', 'Enter')
        await wrapper.vm.$nextTick()
        const resumedEditor = wrapper.get<HTMLInputElement>('input[data-public-chat-input]')
        expect(document.activeElement).toBe(resumedEditor.element)
        expect(resumedEditor.element.value).toBe('Привет')
        key(resumedEditor.element, 'Enter', 'Enter')
        await wrapper.vm.$nextTick()
        expect(send).toHaveBeenCalledExactlyOnceWith({ type: 'chat', text: 'Привет' })
        expect(document.activeElement).toBe(canvas)
    } finally {
        window.removeEventListener('keydown', listener)
        chat.cancel()
        wrapper.unmount()
        canvas.remove()
    }
})

it.each(['input', 'textarea', 'div'] as const)(
    'keeps a foreign %s editor authoritative over a pending public draft',
    (tag) => {
        const editor = document.createElement(tag)
        if (tag === 'div') editor.setAttribute('contenteditable', 'true')
        editor.tabIndex = 0
        document.body.append(editor)
        const send = vi.fn<(command: ClientMessage) => void>()
        const move = vi.fn<(code: string) => void>()
        const chat = new RuntimeChatInput(
            vi.fn<(state: ChatInputState) => void>(),
            undefined,
            undefined,
            focusWorldInput
        )
        chat.handleKey(
            new KeyboardEvent('keydown', { key: 'Enter' }),
            vi.fn<(text: string) => void>()
        )
        const actions = {
            chat,
            send,
            move,
            movement: new RuntimeMovementControls(send),
            options: {} as RatataGameOptions,
        }
        const listener = (event: KeyboardEvent) => handleRuntimeKeyDown(event, actions)
        window.addEventListener('keydown', listener)
        try {
            editor.focus()
            expect(key(editor, 'KeyW', 'ц').defaultPrevented).toBe(false)
            expect(move).not.toHaveBeenCalled()
            expect(send).not.toHaveBeenCalled()
            chat.cancel()
            expect(document.activeElement).toBe(editor)
        } finally {
            window.removeEventListener('keydown', listener)
            editor.remove()
        }
    }
)
