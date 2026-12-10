import type {
    ExchangeItemQuantity,
    ExchangeSnapshot,
    ItemInstanceSnapshot,
} from '@my-game-ratata/contracts'

interface DraftAvailability {
    items: ReadonlyMap<string, number>
    gold: number
}

export function exchangeDraftAvailability(
    free: ExchangeSnapshot['ownAvailability'],
    inventory: readonly ItemInstanceSnapshot[],
    balance: number
): DraftAvailability {
    return {
        items: new Map(
            (free?.items ?? inventory).map((item) => [item.instanceId, item.quantity ?? 1])
        ),
        gold: free?.gold ?? balance,
    }
}

// Compare only the agreed quantities and gold, independent of inventory order and item metadata.
function offerTerms(items: ExchangeItemQuantity[], gold: number) {
    items.sort((left, right) => left.instanceId.localeCompare(right.instanceId))
    return { items, gold, fingerprint: JSON.stringify([items, gold]) }
}

export function exchangeDraftTerms(quantities: Readonly<Record<string, number>>, gold: number) {
    return offerTerms(
        Object.entries(quantities)
            .filter(([, quantity]) => quantity > 0)
            .map(([instanceId, quantity]) => ({ instanceId, quantity })),
        gold
    )
}

export function publishedExchangeTerms(own: ExchangeSnapshot['own']) {
    return offerTerms(
        own.items.map(({ instanceId, quantity }) => ({ instanceId, quantity: quantity ?? 1 })),
        own.gold
    )
}

export function hasPublishedExchangeOffer(own: ExchangeSnapshot['own']): boolean {
    return (
        own.accepted ||
        own.items.length > 0 ||
        own.gold > 0 ||
        (own.lastRequestId !== undefined && !own.requestError)
    )
}

export function isExchangeDraftValid(
    { items, gold }: ReturnType<typeof exchangeDraftTerms>,
    available: DraftAvailability
): boolean {
    return (
        Number.isSafeInteger(gold) &&
        gold >= 0 &&
        gold <= available.gold &&
        items.every(
            (item) =>
                Number.isSafeInteger(item.quantity) &&
                item.quantity <= (available.items.get(item.instanceId) ?? 0)
        )
    )
}
