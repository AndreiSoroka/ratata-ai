import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

import { chatDuration } from '../../../game/runtime/chatInput'
import {
    adventureFixture,
    characterFixture,
    worldFixture,
} from '../../../game/testing/characterFixture'
import SpeechBubbles from './SpeechBubbles.vue'

it('shows only fresh incoming NPC whispers and translates a receipt without restarting it', async () => {
    vi.useFakeTimers()
    const player = characterFixture('self')
    const mira = characterFixture('mira', { controllerKind: 'scripted' })
    const peer = characterFixture('peer')
    const now = 100_000
    const world = worldFixture([player, mira, peer], now)
    const message = {
        id: 'whisper:5',
        senderId: mira.id,
        senderName: 'Mira',
        partnerId: mira.id,
        partnerName: 'Mira',
        text: 'Какой заказ? Назови его.',
        at: now - 300,
        language: 'ru' as const,
    }
    const snapshot = {
        ...world,
        social: {
            privateMessages: [
                { ...message, id: 'whisper:1', at: now - 10_000 },
                { ...message, id: 'whisper:2', senderId: player.id },
                { ...message, id: 'whisper:3', senderId: peer.id, partnerId: peer.id },
                message,
            ],
        },
    }
    const game = {
        projectCharacter: () => ({ x: 100, y: 200, lowerY: 235, width: 390, height: 700 }),
    }
    const wrapper = mount(SpeechBubbles, { props: { game, snapshot, player } })
    try {
        const bubble = wrapper.get('.speech-bubble').element
        expect(wrapper.findAll('.speech-bubble')).toHaveLength(1)
        expect(wrapper.get('.speech-text').text()).toBe(message.text)
        vi.advanceTimersByTime(900)
        const translated = {
            ...world,
            social: {
                privateMessages: [
                    { ...message, translation: { locale: 'en' as const, text: 'Which order?' } },
                ],
            },
        }
        await wrapper.setProps({ snapshot: translated })
        expect(wrapper.get('.speech-bubble').element).toBe(bubble)
        expect(wrapper.get('.speech-text').text()).toBe('Which order?')
        expect(wrapper.get('.speech-text').attributes('lang')).toBe('en')
        vi.advanceTimersByTime(chatDuration(message.text) - 1150)
        await wrapper.vm.$nextTick()
        expect(wrapper.find('.speech-bubble').exists()).toBe(false)
        await wrapper.setProps({
            snapshot: { ...translated, social: { privateMessages: [message] } },
        })
        expect(wrapper.find('.speech-bubble').exists()).toBe(false)
        const nextAt = now + chatDuration(message.text)
        await wrapper.setProps({
            snapshot: {
                ...world,
                serverTime: nextAt,
                social: { privateMessages: [message, { ...message, id: 'whisper:6', at: nextAt }] },
            },
        })
        expect(wrapper.get('.speech-text').text()).toBe(message.text)
        expect(wrapper.get('.speech-bubble').element).not.toBe(bubble)
    } finally {
        wrapper.unmount()
        vi.useRealTimers()
    }
})

describe('single full conversation bubble', () => {
    it('keeps full dialogue visible beyond ambient expiry and clears transient speech', async () => {
        vi.useFakeTimers()
        const player = characterFixture('self'),
            npc = characterFixture('guard'),
            text = 'Длинная речь стражницы. '.repeat(20)
        const snapshot = {
            ...worldFixture([player, npc]),
            adventure: {
                ...adventureFixture(),
                dialogue: {
                    npcId: npc.id,
                    npcName: 'Рада',
                    title: 'Разговор',
                    text,
                    choices: [],
                    canTrade: false,
                },
            },
        }
        const game = { projectCharacter: () => ({ x: 5, y: 5, width: 390, height: 700 }) }
        const wrapper = mount(SpeechBubbles, { props: { game: game as never, snapshot, player } })
        try {
            expect(wrapper.get('.speech-text').text()).toBe(text.trim())
            expect(wrapper.get('.speech-bubble').attributes('style')).toContain('left: 12px')
            vi.advanceTimersByTime(10000)
            await wrapper.vm.$nextTick()
            expect(wrapper.findAll('.speech-text')).toHaveLength(1)
            wrapper.vm.receive({ kind: 'chat', actorId: npc.id, targetId: player.id, text })
            await wrapper.vm.$nextTick()
            expect(wrapper.findAll('.speech-text')).toHaveLength(1)
            await wrapper.setProps({
                snapshot: { ...snapshot, adventure: { ...snapshot.adventure, dialogue: null } },
            })
            wrapper.vm.receive({ kind: 'chat', actorId: npc.id, text: 'Привет' })
            await wrapper.vm.$nextTick()
            expect(wrapper.get('.speech-text').text()).toBe('Привет')
            vi.advanceTimersByTime(9000)
            await wrapper.vm.$nextTick()
            expect(wrapper.find('.speech-text').exists()).toBe(false)
        } finally {
            wrapper.unmount()
            vi.useRealTimers()
        }
    })
    it('announces a repeated reply only on its new receipt, and never resurrects expired ambient receipts', async () => {
        vi.useFakeTimers()
        const player = characterFixture('self'),
            npc = characterFixture('guard')
        const speech = {
            npcId: npc.id,
            npcName: 'Рада',
            title: 'Разговор',
            text: 'Та же реплика',
            choices: [],
            canTrade: false,
            speechId: 1,
        }
        const snapshot = {
            ...worldFixture([player, npc]),
            adventure: { ...adventureFixture(), dialogue: speech },
        }
        const wrapper = mount(SpeechBubbles, {
            props: {
                player,
                snapshot,
                game: {
                    projectCharacter: () => ({ x: 100, y: 200, width: 390, height: 700 }),
                } as never,
            },
        })
        try {
            const first = wrapper.get('.speech-bubble').element
            await wrapper.setProps({ snapshot: { ...snapshot, tick: 2 } })
            expect(wrapper.get('.speech-bubble').element).toBe(first)
            await wrapper.setProps({
                snapshot: {
                    ...snapshot,
                    adventure: { ...snapshot.adventure, dialogue: { ...speech, speechId: 2 } },
                },
            })
            expect(wrapper.get('.speech-bubble').element).not.toBe(first)
            expect(wrapper.get('.speech-bubble').attributes('id')).toBe('speech-guard-2')
            await wrapper.setProps({
                snapshot: { ...snapshot, adventure: { ...snapshot.adventure, dialogue: null } },
            })
            const event = { kind: 'chat' as const, actorId: npc.id, text: 'Привет', speechId: 3 }
            wrapper.vm.receive(event)
            await wrapper.vm.$nextTick()
            expect(wrapper.find('.speech-bubble').exists()).toBe(true)
            const ambient = wrapper.get('.speech-bubble').element
            const update = {
                type: 'speech_translation',
                actorId: npc.id,
                speechId: 3,
                locale: 'en',
                text: 'Hello',
            } as const
            wrapper.vm.translate(update)
            await wrapper.vm.$nextTick()
            expect(wrapper.get('.speech-bubble').element).toBe(ambient)
            expect(wrapper.get('.speech-text').text()).toBe('Hello')
            expect(wrapper.get('.speech-text').attributes('lang')).toBe('en')
            vi.advanceTimersByTime(9000)
            await wrapper.vm.$nextTick()
            wrapper.vm.receive(event)
            wrapper.vm.translate(update)
            await wrapper.vm.$nextTick()
            expect(wrapper.find('.speech-bubble').exists()).toBe(false)
            wrapper.vm.receive({ ...event, speechId: 4 })
            await wrapper.vm.$nextTick()
            expect(wrapper.get('.speech-bubble').attributes('id')).toBe('speech-guard-4')
        } finally {
            wrapper.unmount()
            vi.useRealTimers()
        }
    })
})

it('anchors measured short and long replies above the speaker, clamps the viewport and releases hidden speakers', async () => {
    const player = characterFixture('self')
    const npc = characterFixture('guard')
    const snapshot = {
        ...worldFixture([player, npc]),
        adventure: {
            ...adventureFixture(),
            dialogue: {
                npcId: npc.id,
                npcName: 'Рада',
                title: 'Разговор',
                text: 'Коротко.',
                choices: [],
                canTrade: false,
                speechId: 1,
            },
        },
    }
    let width = 110
    let height = 64
    const bounds = vi
        .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
        .mockImplementation(() => new DOMRect(0, 0, width, height))
    let resized: ResizeObserverCallback | undefined
    const observe = vi.fn<ResizeObserver['observe']>()
    const unobserve = vi.fn<ResizeObserver['unobserve']>()
    const disconnect = vi.fn<ResizeObserver['disconnect']>()
    vi.stubGlobal(
        'ResizeObserver',
        class {
            public constructor(callback: ResizeObserverCallback) {
                resized = callback
            }
            public observe = observe
            public unobserve = unobserve
            public disconnect = disconnect
        }
    )
    const projectCharacter = vi.fn<
        () => { x: number; y: number; width: number; height: number } | undefined
    >(() => ({ x: 200, y: 400, width: 600, height: 700 }))
    const wrapper = mount(SpeechBubbles, {
        props: { player, snapshot, game: { projectCharacter } as never },
    })
    try {
        await wrapper.vm.$nextTick()
        const bubble = wrapper.get('.speech-bubble').element as HTMLElement
        expect(bubble.style.top).toBe('324px')
        expect(bubble.style.left).toBe('145px')
        expect(bubble.style.maxWidth).toBe('360px')
        expect(bubble.style.getPropertyValue('--speech-tail')).toBe('55px')
        expect(observe).toHaveBeenCalledWith(bubble)
        width = 360
        height = 240
        resized?.(
            [
                {
                    target: bubble,
                    borderBoxSize: [],
                    contentBoxSize: [],
                    devicePixelContentBoxSize: [],
                    contentRect: new DOMRect(0, 0, width, height),
                },
            ],
            { observe, unobserve, disconnect }
        )
        await wrapper.vm.$nextTick()
        expect(bubble.style.top).toBe('148px')
        expect(bubble.style.left).toBe('20px')
        expect(bubble.style.getPropertyValue('--speech-tail')).toBe('180px')
        projectCharacter.mockReturnValue({ x: 5, y: 30, width: 320, height: 500 })
        await wrapper.setProps({ snapshot: { ...snapshot, tick: 2 } })
        expect(bubble.style.top).toBe('12px')
        expect(bubble.style.left).toBe('12px')
        expect(bubble.style.maxWidth).toBe('296px')
        projectCharacter.mockReturnValue(undefined)
        await wrapper.setProps({ snapshot: { ...snapshot, tick: 3 } })
        expect(wrapper.find('.speech-bubble').exists()).toBe(false)
        expect(unobserve).toHaveBeenCalledWith(bubble)
    } finally {
        wrapper.unmount()
        expect(disconnect).toHaveBeenCalledOnce()
        bounds.mockRestore()
        vi.unstubAllGlobals()
    }
})
