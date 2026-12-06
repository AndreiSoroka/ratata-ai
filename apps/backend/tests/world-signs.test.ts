import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
    CENTER_LOCATION_ID,
    THEFT_RULES,
    WORLD_DIRECTIONS,
    WORLD_LOCATION_DEFINITIONS,
    type WorldDirection,
    worldLocationEnglishName,
    worldLocationNeighbor,
    worldSignMessages,
    worldSignPresentation,
} from '@my-game-ratata/contracts'
import { describe, expect, it } from 'vitest'

interface AuthoredSign {
    name: string
    type: string
    properties: Array<{ name: string; value: string }>
}
interface AuthoredMap {
    layers: Array<{ name: string; objects?: AuthoredSign[] }>
}
const root = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../frontend/public/game/map'
)
function signs(id: string): AuthoredSign[] {
    const map = JSON.parse(
        fs.readFileSync(path.join(root, `${id}.json`), 'utf8')
    ) as AuthoredMap
    return (
        map.layers
            .find((layer) => layer.name === 'World interactions')
            ?.objects?.filter((object) => object.type === 'sign') ?? []
    )
}
function value(sign: AuthoredSign | undefined, name: string): string {
    return (
        sign?.properties.find((property) => property.name === name)?.value ?? ''
    )
}
function body(sign: AuthoredSign | undefined): string {
    return value(sign, 'text')
}

describe('authored sign readings', () => {
    it('keeps every reading concise without repeating its title or generic region advice', () => {
        for (const location of WORLD_LOCATION_DEFINITIONS) {
            const readings = signs(location.id)
            expect(readings.length).toBeGreaterThanOrEqual(5)
            for (const sign of readings) {
                const text = body(sign)
                const key = value(sign, 'textMessageKey')
                const localized = worldSignMessages[key]
                expect(text, key).toBe(localized?.[0])
                expect(text.length).toBeGreaterThan(10)
                expect(text.length).toBeLessThanOrEqual(100)
                expect(localized?.[1].length, key).toBeLessThanOrEqual(100)
                expect(text.startsWith(`${sign.name}.`)).toBe(false)
                expect(text).not.toMatch(
                    /Земли Новогорода|держитесь вместе|четырёх предместьях/
                )
                expect(
                    text.split(/[.!?]/u).filter(Boolean).length
                ).toBeLessThanOrEqual(2)
            }
        }
    })
    it('names the destination on each transition and marks road ends with a dragon warning', () => {
        const directions = Object.keys(WORLD_DIRECTIONS) as WorldDirection[]
        for (const location of WORLD_LOCATION_DEFINITIONS) {
            const readings = signs(location.id)
            for (const direction of directions) {
                const id = `authored.sign.${location.id}-${direction}-road`
                const sign = readings.find(
                    (item) => value(item, 'nameMessageKey') === `${id}.name`
                )
                const neighbor = worldLocationNeighbor(location.id, direction)
                const english =
                    neighbor === undefined
                        ? 'End of the Road'
                        : worldLocationEnglishName(neighbor.id)
                expect(sign?.name).toBe(neighbor?.name ?? 'Конец дороги')
                expect(body(sign)).toBe(
                    neighbor === undefined
                        ? 'Дальше живут драконы.'
                        : `Переход — ${neighbor.name}.`
                )
                expect(
                    worldSignMessages[value(sign, 'nameMessageKey')]?.[1]
                ).toBe(english)
                expect(
                    worldSignMessages[value(sign, 'textMessageKey')]?.[1]
                ).toBe(
                    neighbor === undefined
                        ? 'Dragons live beyond this point.'
                        : `Next area — ${english}.`
                )
            }
        }
    })
    it('resolves previous unkeyed road sign readings to the destination or warning', () => {
        expect(
            worldSignPresentation(
                'map-0-0',
                'Восточный путь',
                'На востоке — Мёртвый бор.'
            )
        ).toEqual({
            nameMessage: { key: 'authored.sign.map-0-0-east-road.name' },
            textMessage: { key: 'authored.sign.map-0-0-east-road.text' },
        })
        expect(
            worldSignPresentation(
                'map-0-0',
                'Северный путь',
                'Дальше на север живут драконы.'
            )
        ).toEqual({
            nameMessage: { key: 'authored.sign.map-0-0-north-road.name' },
            textMessage: { key: 'authored.sign.map-0-0-north-road.text' },
        })
    })
    it('gives distinct city destinations and real chapel, library and tavern services', () => {
        const city = signs(CENTER_LOCATION_ID)
        const texts = city.map(body)
        expect(new Set(texts).size).toBe(texts.length)
        const textFor = (id: string): string =>
            body(
                city.find(
                    (sign) =>
                        value(sign, 'textMessageKey') ===
                        `authored.sign.${id}.text`
                )
            )
        expect(textFor('chapel')).toContain(
            `${String(THEFT_RULES.absolutionGold)} золотых`
        )
        expect(textFor('chapel')).toContain('Сестра Вера')
        expect(textFor('chapel')).not.toMatch(/исцел|лечит/iu)
        expect(worldSignMessages['authored.sign.chapel.text']?.[1]).toContain(
            `Absolution costs ${String(THEFT_RULES.absolutionGold)} gold.`
        )
        expect(textFor('library')).toContain('Арен')
        expect(textFor('tavern')).toContain('Бран и Лея')
        expect(signs('map1')).toEqual(city)
    })
})
