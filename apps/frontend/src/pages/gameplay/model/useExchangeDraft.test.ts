import type { ExchangeClientMessage } from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'
import { effectScope, nextTick, reactive } from 'vue'

import { exchangeFixture } from '@/game/testing/socialFixtures'

import { useExchangeDraft } from './useExchangeDraft'

it('isolates pending proposals and late acknowledgements when the exchange changes', async () => {
    const props = reactive({
        exchange: exchangeFixture(),
        player: { inventory: [] },
        gold: 10,
    })
    const messages: ExchangeClientMessage[] = []
    const scope = effectScope()
    const draft = scope.run(() => useExchangeDraft(props, (message) => messages.push(message)))!
    try {
        draft.changeGold(4)
        draft.propose()
        const previous = draft.pending.value!
        props.exchange = exchangeFixture({ id: 'exchange-2' })
        await nextTick()
        expect(draft.pending.value).toBeUndefined()
        expect(draft.gold.value).toBe(0)

        draft.changeGold(4)
        draft.propose()
        const current = draft.pending.value!
        expect(current.id).not.toBe(previous.id)
        props.exchange.own = { ...props.exchange.own, gold: 4, lastRequestId: previous.id }
        await nextTick()
        draft.confirm()
        expect(draft.pending.value?.id).toBe(current.id)
        expect(messages).toHaveLength(2)

        props.exchange.own.lastRequestId = current.id
        props.exchange.revision = 5
        await nextTick()
        expect(draft.pending.value).toBeUndefined()
        expect(draft.editing.value).toBe(false)
        draft.confirm()
        draft.confirm()
        expect(messages.slice(2)).toEqual([
            { type: 'exchange_accept', exchangeId: 'exchange-2', revision: 5 },
        ])
    } finally {
        scope.stop()
    }
})
