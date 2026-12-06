import type { ItemInstanceSnapshot } from '@my-game-ratata/contracts'
import { inject, type InjectionKey, provide } from 'vue'

import { tGame } from '@/shared/lib/i18n'

const itemClock: InjectionKey<() => number | undefined> = Symbol('item freshness clock')

export function provideItemFreshnessClock(readServerTime: () => number | undefined): void {
    provide(itemClock, readServerTime)
}

export function useItemFreshnessClock(): () => number | undefined {
    return inject(itemClock, () => undefined)
}

export function itemIsFresh(item: { expiresAt?: number }, realTime?: number): boolean {
    return item.expiresAt === undefined || realTime === undefined || realTime < item.expiresAt
}

export function itemFreshnessLabel(
    item: Pick<ItemInstanceSnapshot, 'expiresAt'>,
    realTime?: number
): string | undefined {
    if (item.expiresAt === undefined || realTime === undefined) return
    const remaining = item.expiresAt - realTime
    if (remaining <= 0) return tGame('game.character.foodExpired')
    return remaining < 60_000
        ? tGame('game.character.foodFreshSeconds', { seconds: Math.ceil(remaining / 1000) })
        : tGame('game.character.foodFreshMinutes', { minutes: Math.ceil(remaining / 60_000) })
}
