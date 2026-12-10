import type { ExchangeSnapshot } from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import {
    exchangeDraftAvailability,
    exchangeDraftTerms,
    isExchangeDraftValid,
    publishedExchangeTerms,
} from './exchangeDraft'

it('matches an unordered server offer by instance, quantity and gold without modifying it', () => {
    const offer: ExchangeSnapshot['own'] = {
        items: [
            { instanceId: 'b', itemId: 'grain', quantity: 2 },
            { instanceId: 'a', itemId: 'food' },
        ],
        gold: 5,
        accepted: false,
    }
    const draft = exchangeDraftTerms({ a: 1, b: 2, c: 0 }, 5)
    expect(publishedExchangeTerms(offer)).toEqual(draft)
    expect(offer.items.map((item) => item.instanceId)).toEqual(['b', 'a'])
    expect(draft.items).toEqual([
        { instanceId: 'a', quantity: 1 },
        { instanceId: 'b', quantity: 2 },
    ])
})

it('uses only free items and gold when the server reports reserved quantities', () => {
    const available = exchangeDraftAvailability(
        { items: [{ instanceId: 'a', quantity: 2 }], gold: 0 },
        [
            { instanceId: 'a', itemId: 'grain', quantity: 5 },
            { instanceId: 'b', itemId: 'food' },
        ],
        10
    )
    expect(isExchangeDraftValid(exchangeDraftTerms({ a: 2 }, 0), available)).toBe(true)
    expect(isExchangeDraftValid(exchangeDraftTerms({ a: 3 }, 0), available)).toBe(false)
    expect(isExchangeDraftValid(exchangeDraftTerms({ b: 1 }, 0), available)).toBe(false)
    expect(isExchangeDraftValid(exchangeDraftTerms({ a: 2 }, 1), available)).toBe(false)
})
