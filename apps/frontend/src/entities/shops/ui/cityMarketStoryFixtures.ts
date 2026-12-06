import { type MarketRow, type MarketSnapshot, quoteMarketTrade } from '@my-game-ratata/contracts'

export const cityMarketExample: MarketSnapshot = {
    cityId: 'novogorod',
    cityName: 'Новогород',
    revision: 1,
    foodDemandPer10Minutes: 8,
    rows: [
        {
            itemId: 'wood',
            label: 'Древесина',
            stock: 2,
            target: 12,
            capacity: 24,
            basePrice: 4,
            consumptionPer10Minutes: 2,
            buyPrice: 9,
            sellPrice: 6,
            deliveredLast10Minutes: 1,
            consumedLast10Minutes: 2,
            spoiledLast10Minutes: 0,
        },
        {
            itemId: 'food',
            label: 'Еда',
            stock: 24,
            target: 24,
            capacity: 48,
            basePrice: 4,
            consumptionPer10Minutes: 0,
            buyPrice: 3,
            sellPrice: 1,
            deliveredLast10Minutes: 6,
            consumedLast10Minutes: 4,
            spoiledLast10Minutes: 2,
        },
    ],
}

export function heatingMarketExample(stock: number): MarketSnapshot {
    const row: MarketRow = {
        itemId: 'brushwood',
        label: 'Хворост',
        stock,
        target: 12,
        capacity: 24,
        basePrice: 1,
        consumptionPer10Minutes: 2,
        deliveredLast10Minutes: 3,
        consumedLast10Minutes: 1,
        spoiledLast10Minutes: 0,
        buyPrice: null,
        sellPrice: null,
    }
    row.buyPrice = quoteMarketTrade(row, 'buy', 1)
    row.sellPrice = quoteMarketTrade(row, 'sell', 1)
    return {
        cityId: cityMarketExample.cityId,
        cityName: cityMarketExample.cityName,
        revision: cityMarketExample.revision,
        rows: [row],
    }
}
