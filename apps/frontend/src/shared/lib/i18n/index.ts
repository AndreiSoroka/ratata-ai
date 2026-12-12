import {
    authoredMessages,
    type CartographyItemSummary,
    type CombatWeapon,
    type ConstellationId,
    DISCLOSED_AUTHORED_TEXT_KEY,
    type FarmPlotSnapshot,
    type GameLocale,
    getWorldLocationDefinition,
    type HeroClass,
    isGameLocale,
    ITEM_DEFINITIONS,
    type ItemId,
    type LocalizedMessage,
    npcDisplayName,
    type PortalEndpointSnapshot,
    REGION_NAME,
    worldLocationEnglishName,
} from '@my-game-ratata/contracts'
import { readonly } from 'vue'
import { createI18n } from 'vue-i18n'

import { automationMessages } from './automationMessages'
import { canvasMessages } from './canvasMessages'
import { cartographyMessages } from './cartographyMessages'
import { characterMessages } from './characterMessages'
import { chatMessages } from './chatMessages'
import { constellationBladeMessages } from './constellationBladeMessages'
import { constellationDebugMessages } from './constellationDebugMessages'
import { constellationFormulaMessages } from './constellationFormulaMessages'
import { constructionMessages } from './constructionMessages'
import { conversationMessages } from './conversationMessages'
import { joinMessages, menuMessages, worldSettingsMessages } from './coreMessages'
import {
    abilityMessages,
    backgroundDescriptions,
    backgroundMessages,
    deityDomains,
    deityMessages,
    deityOmens,
    itemDescriptions,
    itemMessages,
    masteryMessages,
} from './gameCatalogs'
import { invitationMessages } from './invitationMessages'
import { knowledgeMessages } from './knowledgeMessages'
import { questsMessages } from './questsMessages'
import { tradeMessages } from './tradeMessages'
import { worldActionMessages } from './worldActionMessages'
import { worldMessages } from './worldMessages'

type MessagePair = readonly [russian: string, english: string]
type GameMessages = typeof messages
export type GameMessageKey = {
    [Group in keyof GameMessages]: `game.${Group}.${keyof GameMessages[Group] & string}`
}[keyof GameMessages]
type MessageParams = Record<string, string | number>

const preferenceKey = 'ratata.locale'
const defaultLocale = 'en' as GameLocale
const messages = {
    ability: abilityMessages,
    automation: automationMessages,
    background: backgroundMessages,
    backgroundDescription: backgroundDescriptions,
    canvas: canvasMessages,
    cartography: cartographyMessages,
    character: characterMessages,
    constellationDebug: constellationDebugMessages,
    constellationFormula: constellationFormulaMessages,
    chat: chatMessages,
    constellationBlade: constellationBladeMessages,
    construction: constructionMessages,
    conversation: conversationMessages,
    deity: deityMessages,
    deityDomain: deityDomains,
    invitation: invitationMessages,
    item: itemMessages,
    itemDescription: itemDescriptions,
    join: joinMessages,
    knowledge: knowledgeMessages,
    mastery: masteryMessages,
    menu: menuMessages,
    omen: deityOmens,
    quests: questsMessages,
    trade: tradeMessages,
    world: { ...worldMessages, ...worldActionMessages },
    worldSettings: worldSettingsMessages,
}

export const gameLocales = ['ru', 'en'] as const
export const gameLocaleNames = { ru: 'Русский', en: 'English' } as const

function catalog(language: GameLocale) {
    const index = language === 'ru' ? 0 : 1
    return {
        ...authoredMessages[language],
        [DISCLOSED_AUTHORED_TEXT_KEY]: '{text}',
        game: Object.fromEntries(
            Object.entries(messages).map(([group, groupMessages]) => [
                group,
                Object.fromEntries(
                    Object.entries<MessagePair>(groupMessages).map(([key, pair]) => [
                        key,
                        pair[index],
                    ])
                ),
            ])
        ),
    }
}

/** Russian choice formats use one/few/many. Two-form entries use singular/plural. */
function russianPlural(
    choice: number,
    choicesLength: number,
    originalRule?: (value: number, length: number) => number
): number {
    if (choicesLength !== 3) return originalRule?.(choice, choicesLength) ?? Number(choice !== 1)
    const units = Math.abs(choice) % 10
    const tens = Math.abs(choice) % 100
    if (units === 1 && tens !== 11) return 0
    if (units >= 2 && units <= 4 && (tens < 12 || tens > 14)) return 1
    return 2
}

export const gameI18n = createI18n({
    legacy: false,
    locale: defaultLocale,
    fallbackLocale: false,
    flatJson: true,
    messages: { ru: catalog('ru'), en: catalog('en') },
    pluralRules: { ru: russianPlural },
})

const composer = gameI18n.global
export const gameLocale = readonly(composer.locale)

export function formatGameNumber(
    value: number | bigint,
    options?: Intl.NumberFormatOptions
): string {
    return new Intl.NumberFormat(gameLocale.value, options).format(value)
}

export function tGame(key: GameMessageKey, params?: MessageParams | number): string {
    if (typeof params === 'number') return composer.t(key, params)
    return params === undefined ? composer.t(key) : composer.t(key, params)
}

const missingMessages = new Set<string>()

export function tLocalized(message: LocalizedMessage | undefined, fallback = ''): string {
    if (!message) return fallback
    if (message.key === DISCLOSED_AUTHORED_TEXT_KEY && gameLocale.value === 'ru')
        return String(message.params?.['original'] ?? fallback)
    if (!composer.te(message.key, gameLocale.value)) {
        if (!missingMessages.has(message.key)) {
            missingMessages.add(message.key)
            console.warn('Unknown game translation key', message.key)
        }
        return tGame('game.canvas.unavailableText')
    }
    const params = {
        ...message.params,
        ...Object.fromEntries(
            Object.entries(message.messageParams ?? {}).map(([name, value]) => [
                name,
                tLocalized(value),
            ])
        ),
    }
    const text = composer.t(message.key, params)
    return [text, ...(message.following ?? []).map((part) => tLocalized(part))].join(' ')
}

export const abilityName = (id: string, fallback = id) =>
    composer.te(`game.ability.${id}`, gameLocale.value)
        ? tLocalized({ key: `game.ability.${id}` })
        : fallback
export const backgroundName = (id: HeroClass) => tGame(`game.background.${id}`)
export const backgroundDescription = (id: HeroClass) => tGame(`game.backgroundDescription.${id}`)
export const itemName = (id: ItemId) => tGame(`game.item.${id}`)
export const itemDescription = (id: ItemId) =>
    composer.te(`game.itemDescription.${id}`, gameLocale.value)
        ? tLocalized({ key: `game.itemDescription.${id}` })
        : ''
export function clothingDescription(id: ItemId): string | undefined {
    const slots = ITEM_DEFINITIONS[id].equipmentSlots
    if (slots?.includes('boots') || slots?.includes('body')) return itemDescription(id)
}

export const locationName = (id: string, fallback = id) =>
    gameLocale.value === 'en'
        ? worldLocationEnglishName(id, fallback)
        : (getWorldLocationDefinition(id)?.name ?? fallback)

export function cartographyName({ key, name }: { key?: string | undefined; name: string }): string {
    if (key === 'surface' && name === REGION_NAME) return tGame('game.cartography.atlas')
    return key ? locationName(key, name) : name
}

export function cartographyEntries(summary: CartographyItemSummary): string[] {
    return summary.areaIds
        ? summary.areaIds.map((id, index) => locationName(id, summary.entries[index]))
        : summary.entries
}

export function farmPlotName(
    plot: Pick<FarmPlotSnapshot, 'locationId' | 'name' | 'number'>
): string {
    return plot.number === undefined
        ? plot.name
        : tGame('game.world.namedFarmPlot', {
              location: locationName(plot.locationId),
              number: plot.number,
          })
}

export function portalName(portal: PortalEndpointSnapshot): string {
    const destination = tLocalized(
        portal.destinationNameMessage,
        locationName(portal.destinationLocationId, portal.destinationName)
    )
    return tGame('game.world.portalDestination', { destination })
}
export const characterName = (id: string, fallback = id) =>
    npcDisplayName(id, gameLocale.value) ?? fallback
export const masteryName = (id: ConstellationId) => tGame(`game.mastery.${id}`)

export function weaponName(kind: CombatWeapon['kind']): string {
    const keys = {
        knife: 'game.character.knifeAttack',
        natural: 'game.character.normalAttack',
        sword: 'game.character.swordAttack',
        axe: 'game.character.axeAttack',
        other: 'game.character.weaponAttack',
    } as const satisfies Record<CombatWeapon['kind'], GameMessageKey>
    return tGame(keys[kind])
}

function applyGameLocale(locale: GameLocale): void {
    composer.locale.value = locale
    if (typeof document === 'undefined') return
    document.documentElement.lang = locale
    document.title = tGame('game.join.title')
}

export function initializeGameLocale(): void {
    let locale = defaultLocale
    try {
        const preference = window.localStorage.getItem(preferenceKey)
        if (isGameLocale(preference)) {
            locale = preference
        }
    } catch {
        // Storage may be disabled. The language still works for this session.
    }
    applyGameLocale(locale)
}

export function setGameLocale(locale: GameLocale): void {
    applyGameLocale(locale)
    try {
        window.localStorage.setItem(preferenceKey, locale)
    } catch {
        // Keep the current choice even when the browser cannot persist it.
    }
}
