import {
    type AdventureSnapshot,
    ARROW_BUNDLE_SIZE,
    arrowItemIds,
    CLOTHING_ITEMS,
    clothingItemIds,
    ITEM_DEFINITIONS,
    MARKET_MAX_TRADE_QUANTITY,
    type MarketSide,
    type MarketSnapshot,
    quoteMarketTrade,
} from '@my-game-ratata/contracts'
import type { Meta, StoryObj } from '@storybook/web-components-vite'
import { fn } from 'storybook/test'

import { renderVueStory } from '@/shared/lib/storybook'

import type { MarketTradeSelection } from '../model/marketTradeSelection'
import CityMarket from './CityMarket.vue'
import { cityMarketExample, heatingMarketExample } from './cityMarketStoryFixtures'

interface StoryArgs {
    market: MarketSnapshot
    gold: number
    blocked: boolean
    initialSide?: MarketSide
    sides?: readonly MarketSide[]
    inventory?: AdventureSnapshot['marketInventory']
    onTrade: (selection: MarketTradeSelection) => void
}

const meta = {
    title: 'Entities/shops/CityMarket',
    args: {
        market: {
            cityId: 'novogorod',
            cityName: 'Новогород',
            revision: 1,
            rows: [
                {
                    itemId: 'food',
                    label: 'Яблоко',
                    stock: 12,
                    target: 10,
                    capacity: 20,
                    basePrice: 4,
                    fixedPrice: true,
                    consumptionPer10Minutes: 1,
                    buyPrice: 4,
                    sellPrice: null,
                    deliveredLast10Minutes: 0,
                    consumedLast10Minutes: 1,
                    spoiledLast10Minutes: 0,
                },
            ],
        },
        gold: 12,
        blocked: false,
        onTrade: fn().mockName('trade'),
    },
    argTypes: {
        market: { control: 'object' },
        gold: { control: { type: 'number', min: 0, step: 1 } },
        blocked: { control: 'boolean' },
        initialSide: { control: 'radio', options: ['buy', 'sell'] },
        sides: { control: 'object' },
        inventory: { control: 'object' },
        onTrade: { control: false },
    },
    render(args) {
        const host = renderVueStory(CityMarket, { ...args })
        host.style.minHeight = '0'
        host.style.maxWidth = '560px'
        return host
    },
} satisfies Meta<StoryArgs>

export default meta
type Story = StoryObj<StoryArgs>

export const Default: Story = {}

export const ArrowBundles: Story = {
    args: {
        gold: 15,
        market: {
            ...cityMarketExample,
            rows: arrowItemIds.map((itemId) => {
                const definition = ITEM_DEFINITIONS[itemId]
                const row = {
                    itemId,
                    label: definition.name,
                    stock: 20,
                    target: 20,
                    capacity: 40,
                    lotSize: ARROW_BUNDLE_SIZE,
                    basePrice: definition.price ?? 0,
                    fixedPrice: true,
                    consumptionPer10Minutes: 0,
                    deliveredLast10Minutes: 0,
                    consumedLast10Minutes: 0,
                    spoiledLast10Minutes: 0,
                }
                return {
                    ...row,
                    buyPrice: quoteMarketTrade(row, 'buy', row.lotSize),
                    sellPrice: null,
                }
            }),
        },
    },
}

export const Blocked: Story = { args: { blocked: true } }

export const CityStock: Story = { args: { market: cityMarketExample, gold: 40 } }

export const Clothing: Story = {
    args: {
        gold: 40,
        market: {
            ...cityMarketExample,
            rows: clothingItemIds.map((itemId) => {
                const definition = CLOTHING_ITEMS[itemId]
                const row = {
                    itemId,
                    label: definition.name,
                    stock: 3,
                    target: 3,
                    capacity: 6,
                    basePrice: definition.price,
                    fixedPrice: true,
                    consumptionPer10Minutes: 0,
                    deliveredLast10Minutes: 0,
                    consumedLast10Minutes: 0,
                    spoiledLast10Minutes: 0,
                }
                return {
                    ...row,
                    buyPrice: quoteMarketTrade(row, 'buy', 1),
                    sellPrice: quoteMarketTrade(row, 'sell', 1),
                }
            }),
        },
    },
}

export const HeatingShortage: Story = { args: { market: heatingMarketExample(0), gold: 40 } }

export const SellOnly: Story = {
    args: {
        market: cityMarketExample,
        initialSide: 'sell',
        sides: ['sell'],
        inventory: { wood: { owned: 4, sellable: 2 } },
    },
}

export const DebugSupply: Story = {
    args: {
        market: {
            ...meta.args.market,
            cityName: 'Мегаторговец',
            source: 'debug',
            rows: [
                {
                    itemId: 'bone',
                    label: 'Кость',
                    stock: MARKET_MAX_TRADE_QUANTITY,
                    target: MARKET_MAX_TRADE_QUANTITY,
                    capacity: MARKET_MAX_TRADE_QUANTITY,
                    basePrice: 0,
                    fixedPrice: true,
                    consumptionPer10Minutes: 0,
                    buyPrice: 0,
                    sellPrice: null,
                    deliveredLast10Minutes: 0,
                    consumedLast10Minutes: 0,
                    spoiledLast10Minutes: 0,
                },
            ],
        },
        gold: 0,
        sides: ['buy'],
    },
}
