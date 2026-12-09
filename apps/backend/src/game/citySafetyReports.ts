import { formatAuthoredText, type GameLocale } from '@my-game-ratata/contracts'

import type { MapBuildingDefinition } from './mapBuildings'
import type { NpcHeardSpeech } from './roomNpcConversations'

export function reportsSkeleton(text: string): boolean {
    const words = reportWords(text)
    if (
        !/(?:^| )(?:скелет\p{L}*|skeletons?)(?: |$)/u.test(words) ||
        negatedSighting(words) ||
        /^(?:откуда|почему|как|что|где|есть ли|бывают ли|видел\p{L}* ли|ты|вы|where|why|how|what|did (?:any(?:one|body)?|you)|are there|is there|have you|has any(?:one|body)?)(?: |$)/u.test(
            words
        )
    ) {
        return false
    }
    return (
        /(?:^| )(?:я (?:только что )?(?:вижу|видел\p{L}*|заметил\p{L}*|увидел\p{L}*)|i (?:just )?(?:saw|see|spotted|noticed)|i ve (?:just )?seen)(?: |$)/u.test(
            words
        ) ||
        (!text.includes('?') &&
            /(?:^| )(?:вижу|видел\p{L}*|заметил\p{L}*|увидел\p{L}*|появил\p{L}*|напал\p{L}*|там|тут|здесь|рядом|возле|около|у|в|saw|seen|near|by|at|in|there|attacked|spotted)(?: |$)/u.test(
                words
            ))
    )
}

function negatedSighting(words: string): boolean {
    return /(?:^| )(?:не (?:\p{L}+ ){0,2}(?:было|вижу|видел\p{L}*|увидел\p{L}*|заметил\p{L}*|встретил\p{L}*)|нет (?:никак\p{L}* )?скелет\p{L}*|скелет\p{L}*(?: \p{L}+){0,3} нет|(?:not|never) (?:\p{L}+ ){0,3}(?:see|seen|saw|spotted|notice|think)|(?:didn|don|haven|hasn|hadn|couldn) t(?: \p{L}+){0,3} (?:see|seen|saw|spot|notice|think)|no(?: \p{L}+){0,2} skeletons?)(?: |$)/u.test(
        words
    )
}

export function continuesThreatReport(
    text: string,
    hasLandmark: boolean
): boolean {
    const words = reportWords(text)
    if (text.includes('?') || negatedSighting(words)) {
        return false
    }
    if (/^(?:(?:да|yes) )?(?:там где|there where|where) .+/u.test(words)) {
        return true
    }
    return (
        (hasLandmark &&
            /^(?:(?:да|yes) )?(?:там|тут|здесь|возле|рядом|около|у|внутри|в|near|by|outside|at|in|inside|the)(?: |$)/u.test(
                words
            )) ||
        /^(?:(?:да|yes) )?(?:(?:возле|около|у|рядом с|внутри|в|near|by|at|inside|in) (?:the )?)?(?:дом\p{L}*|пекар\p{L}*|кузниц\p{L}*|гильди\p{L}*|часовн\p{L}*|трактир\p{L}*|лавк\p{L}*|мастерск\p{L}*|склад\p{L}*|bakery|smithy|guild|chapel|inn|shop|workshop|warehouse)(?: |$)/u.test(
            words
        )
    )
}

export function reportedCityBuilding(
    event: NpcHeardSpeech,
    buildings: readonly MapBuildingDefinition[]
): MapBuildingDefinition | undefined {
    if (event.focus?.kind === 'building') {
        return buildings.find(({ id }) => id === event.focus?.id)
    }
    const words = normalize(event.text)
    const matches = buildings.filter((building) => {
        const names = [building.name, buildingName(building, 'en')]
        return (
            names.some((name) => {
                const normalized = normalize(name)
                return (
                    normalized.length > 0 &&
                    ` ${words} `.includes(` ${normalized} `)
                )
            }) ||
            (building.nameMessage?.key.endsWith('bakerHouse.name') === true &&
                /(?:^| )(?:пекар\p{L}*|bakery|baker)(?: |$)/u.test(words)) ||
            (building.kind === 'smithy' &&
                /(?:^| )(?:кузниц\p{L}*|smithy|forge)(?: |$)/u.test(words))
        )
    })
    return matches.length === 1 ? matches[0] : undefined
}

export function buildingName(
    building: MapBuildingDefinition,
    locale: GameLocale
): string {
    return building.nameMessage === undefined
        ? building.name
        : formatAuthoredText(building.nameMessage, locale, building.name)
}

export function reportsInsideBuilding(text: string): boolean {
    return /(?:^| )(?:внутри|в доме|в пекарне|в кузнице|inside)(?: |$)/u.test(
        normalize(text)
    )
}

function normalize(text: string): string {
    return text
        .toLowerCase()
        .replaceAll('ё', 'е')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim()
}

function reportWords(text: string): string {
    return normalize(text).replace(/^(?:мира|mira) /u, '')
}
