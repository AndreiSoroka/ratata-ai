import {
    ARTISAN_STARS,
    ASTRAL_SATIETY_STAR,
    COOKING_STARS,
} from '@my-game-ratata/contracts'
import { describe, expect, it } from 'vitest'

import { FARMING_STARS } from '../src/game/constellationFarming'
import {
    constellationWireId,
    fullConstellationCatalog,
} from '../src/game/constellationNodes'
import { syncAbilityConstellations } from '../src/game/constellations'
import { snapshotConstellations } from '../src/game/constellationSnapshot'
import { recordCookSuccess } from '../src/game/cookingPractice'
import { recordFarmPractice } from '../src/game/farmingPractice'
import { prepareConstellationLayout } from '../src/game/personalConstellationSky'
import { abilityHero as unpreparedHero } from './abilityTestHelpers'

function abilityHero(...args: Parameters<typeof unpreparedHero>) {
    const actor = unpreparedHero(...args)
    prepareConstellationLayout(actor)
    return actor
}

function requiredCard(actor: ReturnType<typeof abilityHero>, id: string) {
    const card = snapshotConstellations(actor).nodes.find(
        (node) => node.id === constellationWireId(id)
    )
    if (card === undefined) {
        throw new Error(`Missing card: ${id}`)
    }
    return card
}

describe('effect-only known card copy', () => {
    it('keeps acquisition instructions out of general roots and both fireball cards', () => {
        const actor = abilityHero('vanguard')
        const ids = [
            'blade.root',
            'magic.root',
            'arrow.root',
            'life.root',
            'shadow.root',
            'theft.root',
            'magic.fireball',
            'magic.greater_fireball',
        ]
        for (const id of ids) {
            actor.progression.constellations.opened.add(id)
        }
        actor.abilities.known.add('fireball')
        actor.abilities.known.add('greater_fireball')
        const visibleIds = new Set(ids.map(constellationWireId))
        const cards = snapshotConstellations(actor).nodes.filter((node) =>
            visibleIds.has(node.id)
        )
        expect(cards).toHaveLength(8)
        for (const card of cards) {
            expect(card.unlocked).toBe(true)
            expect(card.description).toEqual(expect.any(String))
            expect(card.description).not.toMatch(
                /доступ|изуч|обуч|открыва|уровн|предшествен|класс|практик/i
            )
        }
    })
})

describe('earned constellation metadata', () => {
    it('keeps farming practice private and reveals only the earned farm cards', () => {
        const actor = abilityHero('vanguard')
        actor.progression.constellations.opened.add(ARTISAN_STARS.root)
        recordFarmPractice(actor, 'sow')
        const closed = requiredCard(actor, FARMING_STARS.thriftySowing)
        expect(closed).toMatchObject({ unlocked: false, levelLocked: true })
        expect(closed).not.toHaveProperty('name')
        expect(closed).not.toHaveProperty('descriptionMessage')

        recordFarmPractice(actor, 'harvest')
        expect(requiredCard(actor, FARMING_STARS.thriftySowing)).toMatchObject({
            unlocked: true,
            name: 'Бережный сев',
            nameMessage: { params: { text: 'Thrifty Sowing' } },
        })
        expect(requiredCard(actor, FARMING_STARS.measuredSowing)).toMatchObject(
            {
                unlocked: false,
                levelLocked: true,
            }
        )
        expect(
            snapshotConstellations(actor).nodes.map(({ id }) => id)
        ).not.toContain(constellationWireId(FARMING_STARS.quickSprout))
        expect(actor.snapshot(1_000).progression).not.toHaveProperty(
            'farmPractice'
        )
        expect(actor.snapshot(1_000, false).progression).not.toHaveProperty(
            'constellations'
        )
    })
})

describe('cooking constellation metadata', () => {
    it('opens cooking and its parallel recipe cards while keeping success counts private', () => {
        const actor = abilityHero('vanguard')
        actor.progression.constellations.opened.add(ARTISAN_STARS.root)
        for (let count = 0; count < 2; count += 1) {
            recordCookSuccess(actor)
        }
        expect(requiredCard(actor, COOKING_STARS.root)).toMatchObject({
            unlocked: false,
            levelLocked: true,
        })
        recordCookSuccess(actor)
        expect(requiredCard(actor, COOKING_STARS.root)).toMatchObject({
            unlocked: true,
            name: 'Готовка',
            nameMessage: { params: { text: 'Cooking' } },
        })
        recordCookSuccess(actor)
        recordCookSuccess(actor)
        for (const id of [
            COOKING_STARS.rusks,
            COOKING_STARS.applePie,
            COOKING_STARS.flatbread,
        ]) {
            expect(requiredCard(actor, id)).toMatchObject({
                unlocked: true,
                parents: [constellationWireId(COOKING_STARS.root)],
            })
        }
        expect(requiredCard(actor, COOKING_STARS.bitterBun)).toMatchObject({
            unlocked: false,
            levelLocked: true,
        })
        expect(actor.snapshot(1_000).progression).not.toHaveProperty(
            'cookPractice'
        )
    })
})

describe('constellation requirements and disclosure', () => {
    it('indicates unmet mastery on a closed neighbor without publishing its level or name', () => {
        const actor = abilityHero('cleric')
        actor.progression.constellations.opened.add('prayer.harm')
        actor.progression.masteries.prayer.level = 5
        const locked = requiredCard(actor, 'prayer.harm1')
        expect(locked).toMatchObject({ unlocked: false, levelLocked: true })
        expect(locked.name).toBeUndefined()
        expect(locked).not.toHaveProperty('minimumLevel')

        actor.progression.masteries.prayer.level = 6
        expect(requiredCard(actor, 'prayer.harm1')).toEqual({
            id: locked.id,
            constellationId: locked.constellationId,
            x: locked.x,
            y: locked.y,
            unlocked: false,
            parents: locked.parents,
        })
        expect(requiredCard(actor, 'prayer.revive')).toMatchObject({
            unlocked: true,
        })
        expect(requiredCard(actor, 'prayer.revive')).not.toHaveProperty(
            'levelLocked'
        )
    })

    it('hides names, descriptions, kind, effects and active/passive type for every unknown node including roots', () => {
        const actor = abilityHero('vanguard')
        const snapshot = snapshotConstellations(actor)
        const roots = snapshot.nodes.filter((node) => node.parents.length === 0)
        expect(roots).toHaveLength(13)
        for (const node of snapshot.nodes) {
            expect(node.id).toMatch(/^node-\d+$/)
            if (node.unlocked) {
                continue
            }
            for (const field of [
                'name',
                'description',
                'nameMessage',
                'descriptionMessage',
                'kind',
                'effectType',
                'effects',
                'effectMessages',
            ]) {
                expect(Object.hasOwn(node, field)).toBe(false)
            }
        }
        for (const path of snapshot.paths.filter((path) => !path.unlocked)) {
            expect(Object.hasOwn(path, 'name')).toBe(false)
            expect(Object.hasOwn(path, 'description')).toBe(false)
        }
        const json = JSON.stringify(snapshot)
        expect(json).not.toContain('Огненная стрела')
        expect(json).not.toContain('Картограф')
        expect(json).not.toContain('Молитва праха')
        expect(json).not.toContain('Возвращение праха')
        expect(json).not.toContain('magic.fireball')
        expect(json).not.toContain('prayer_grave.revive')
    })

    it('discloses an unknown ability only at the immediate frontier, with stable opaque identity', () => {
        const actor = abilityHero('arcanist')
        const fireballId = constellationWireId('magic.fireball')
        const greaterId = constellationWireId('magic.greater_fireball')
        const before = snapshotConstellations(actor)
        expect(
            before.nodes.find((node) => node.id === fireballId)
        ).toMatchObject({ unlocked: false })
        expect(JSON.stringify(before)).not.toContain('Firebolt')
        expect(
            before.nodes.find((node) => node.id === greaterId)
        ).toBeUndefined()
        actor.abilities.known.add('fireball')
        const after = snapshotConstellations(actor)
        expect(
            after.nodes.find((node) => node.id === fireballId)
        ).toMatchObject({
            unlocked: true,
            effectType: 'active',
            name: 'Огненная стрела',
            nameMessage: { params: { text: 'Firebolt' } },
        })
        const next = after.nodes.find((node) => node.id === greaterId)
        expect(next).toMatchObject({ unlocked: false })
        expect(next?.name).toBeUndefined()
        expect(next?.nameMessage).toBeUndefined()
        expect(next?.descriptionMessage).toBeUndefined()
        expect(next?.kind).toBeUndefined()
        expect(next?.effectType).toBeUndefined()
    })
})

describe('Stealth and Thievery constellation text', () => {
    it('provides localized text for both roots and all eighteen learned stars', () => {
        const actor = abilityHero('vanguard')
        const nodes = fullConstellationCatalog.filter(
            ({ constellationId }) =>
                constellationId === 'shadow' || constellationId === 'theft'
        )
        expect(nodes).toHaveLength(20)
        for (const node of nodes) {
            actor.progression.constellations.opened.add(node.id)
        }
        const cardsById = new Map(
            snapshotConstellations(actor).nodes.map((node) => [node.id, node])
        )
        for (const node of nodes) {
            const card = cardsById.get(constellationWireId(node.id))
            expect(card).toMatchObject({
                unlocked: true,
                name: node.name,
                description: node.description,
            })
            expect(card?.nameMessage?.params?.['text']).toMatch(/^[A-Za-z]/)
            expect(card?.descriptionMessage?.params?.['text']).toMatch(
                /^[A-Za-z]/
            )
        }
        expect(
            cardsById.get(constellationWireId('shadow.root'))?.nameMessage
                ?.params?.['text']
        ).toBe('Stealth')
        expect(
            cardsById.get(constellationWireId('theft.root'))?.nameMessage
                ?.params?.['text']
        ).toBe('Thievery')
    })
})

describe('dynamic active card capabilities', () => {
    it('publishes only earned extra capabilities in the active card, including automatic cleric resurrection', () => {
        const actor = abilityHero('cleric')
        actor.progression.constellations.opened.add('prayer.insight3')
        const card = () => requiredCard(actor, 'prayer.root')
        expect(card().effects).toEqual([
            'Лечит вас или союзника.',
            'Очищает могилы от тёмных сил.',
            'Основное чудо действует на одну цель за молитву.',
            'Воскрешает павших товарищей, душа которых ещё не ушла в мир иной.',
        ])
        expect(JSON.stringify(card())).not.toContain('кар')
        actor.progression.constellations.opened.add('prayer.harm')
        expect(card().effects).toContain(
            'Кара автоматически задевает нежить в радиусе молитвы, включая союзную. Стоит 5 маны за цель сверх цены основного чуда.'
        )
        actor.progression.constellations.opened.delete('prayer.harm')
        expect(card().effects).not.toContain(
            'Кара автоматически задевает нежить в радиусе молитвы, включая союзную. Стоит 5 маны за цель сверх цены основного чуда.'
        )
        const unknown = requiredCard(actor, 'prayer.harm')
        expect(unknown.unlocked).toBe(false)
        expect(Object.hasOwn(unknown, 'effects')).toBe(false)
    })
    it('keeps a newly learned non-cleric prayer at its base list until resurrection is actually earned', () => {
        const actor = abilityHero('vanguard')
        actor.abilities.known.add('pray')
        syncAbilityConstellations(actor)
        actor.progression.constellations.opened.add('prayer.insight3')
        const card = requiredCard(actor, 'prayer.root')
        expect(card.unlocked).toBe(true)
        expect(card.effects).toEqual([
            'Лечит вас или союзника.',
            'Очищает могилы от тёмных сил.',
            'Основное чудо действует на одну цель за молитву.',
        ])
        const revive = requiredCard(actor, 'prayer.revive')
        expect(revive.unlocked).toBe(false)
        expect(Object.hasOwn(revive, 'effects')).toBe(false)
        expect(Object.hasOwn(revive, 'name')).toBe(false)
    })
})

describe('known prayer school cards', () => {
    it('publishes the exact healing root and twenty-node catalogue with correct active and passive cards', () => {
        const actor = abilityHero('cleric')
        const healingNodes = fullConstellationCatalog.filter(
            (node) => node.constellationId === 'prayer'
        )
        expect(healingNodes).toHaveLength(42)
        for (const node of healingNodes) {
            actor.progression.constellations.opened.add(node.id)
        }
        const snapshot = snapshotConstellations(actor)
        const root = snapshot.nodes.find(
            (node) => node.id === constellationWireId('prayer.root')
        )
        expect(root).toMatchObject({
            unlocked: true,
            name: 'Молитва',
            effectType: 'active',
            description:
                'Вы можете помолиться за живых или мёртвых. Есть шанс, что божество ответит на ваши просьбы.',
        })
        expect(root?.effects).toEqual(
            expect.arrayContaining([
                'Лечит вас или союзника.',
                'Очищает могилы от тёмных сил.',
                'Воскрешает павших товарищей, душа которых ещё не ушла в мир иной.',
                'Кара автоматически задевает нежить в радиусе молитвы, включая союзную. Стоит 5 маны за цель сверх цены основного чуда.',
            ])
        )
        const revive = snapshot.nodes.find(
            (node) => node.id === constellationWireId('prayer.revive')
        )
        expect(revive).toMatchObject({
            unlocked: true,
            effectType: 'passive',
            description:
                'Молитва зовёт обратно павшего товарища, пока его душа ещё не ушла в иной мир.',
        })
        for (const node of healingNodes.filter(
            (node) => node.kind === 'passive' || node.kind === 'joint'
        )) {
            expect(
                snapshot.nodes.find(
                    (entry) => entry.id === constellationWireId(node.id)
                )
            ).toMatchObject({
                unlocked: true,
                effectType: 'passive',
                description: node.description,
            })
            expect(node.description).not.toMatch(
                /уровн|miracles|faith|шанс.*открыт|Предшествен/i
            )
        }
        expect(
            snapshot.nodes
                .find(
                    (node) =>
                        node.id === constellationWireId('prayer.last_light')
                )
                ?.effects?.join(' ')
        ).toContain('на 1000% сильнее')
    })

    it('reveals the separate new roots on learning and only their own explicit abilities', () => {
        const actor = abilityHero('cleric')
        actor.abilities.known.add('pray_road')
        actor.abilities.known.add('pray_lantern')
        actor.abilities.known.add('pray_grave')
        actor.progression.masteries.prayer_grave.level = 5
        syncAbilityConstellations(actor)
        const snapshot = snapshotConstellations(actor)
        for (const [path, name] of [
            ['prayer_road', 'Молитва странника'],
            ['prayer_lantern', 'Молитва ясности'],
            ['prayer_grave', 'Молитва праха'],
        ] as const) {
            expect(
                snapshot.nodes.find(
                    (node) => node.id === constellationWireId(`${path}.root`)
                )
            ).toMatchObject({ unlocked: true, effectType: 'active', name })
        }
        expect(
            snapshot.nodes.find(
                (node) => node.id === constellationWireId('prayer_grave.revive')
            )
        ).toMatchObject({
            unlocked: true,
            effectType: 'passive',
            name: 'Возвращение праха',
        })
        const nextRoadStar = requiredCard(actor, 'prayer_road.walk')
        expect(nextRoadStar.unlocked).toBe(false)
        expect(nextRoadStar.effects).toBeUndefined()
        expect(requiredCard(actor, 'prayer_road.bard')).toMatchObject({
            unlocked: false,
            parents: [constellationWireId('prayer_road.root')],
        })
        expect(
            snapshot.nodes.some(
                (node) =>
                    node.id === constellationWireId('prayer_road.shoulder')
            )
        ).toBe(false)
        expect(
            fullConstellationCatalog.filter(
                (node) => node.constellationId === 'prayer_lantern'
            )
        ).toHaveLength(1)
        expect(
            fullConstellationCatalog.filter(
                (node) => node.constellationId === 'prayer_grave'
            )
        ).toHaveLength(48)
        expect(requiredCard(actor, ASTRAL_SATIETY_STAR)).toMatchObject({
            unlocked: false,
            parents: [constellationWireId('prayer_grave.root')],
        })
    })
})

it('marks only standalone hotbar bindings active, never enhancement prerequisites or prayer modes', () => {
    const expected = new Map([
        ['blade.wide_swing', 'wide_swing'],
        ['blade.circular_swing', 'circular_swing'],
        ['blade.lunge', 'lunge'],
        ['blade.pommel_strike', 'pommel_strike'],
        ['blade.defensive_stance', 'defensive_stance'],
        ['arrow.root', 'shot'],
        ['arrow.sniper_shot', 'sniper_shot'],
        ['prayer.root', 'pray'],
        ['prayer.area', 'pray_woven'],
        ['prayer_road.root', 'pray_road'],
        ['prayer_lantern.root', 'pray_lantern'],
        ['prayer_grave.root', 'pray_grave'],
        ['prayer_grave.raise', 'ash_raise'],
        ['prayer_grave.orders', 'ash_order'],
        ['prayer_grave.tame', 'ash_tame'],
        ['prayer_grave.exhaustion1', 'ash_exhaustion'],
        ['prayer_grave.donate', 'ash_gift'],
        ['prayer_grave.sacrifice', 'ash_sacrifice'],
        ['prayer_grave.heart', 'ash_heart'],
        ['magic.chains', 'chains'],
        ['magic.blink', 'blink'],
        ['magic.dispel_magic', 'dispel_magic'],
        ['magic.city_portal', 'city_portal'],
        ['magic.fireball', 'fireball'],
        ['magic.greater_fireball', 'greater_fireball'],
    ])
    for (const node of fullConstellationCatalog) {
        expect(node.activationAbilityId).toBe(expected.get(node.id))
        expect(node.effectType).toBe(
            expected.has(node.id) ? 'active' : 'passive'
        )
    }
    const enhancement = fullConstellationCatalog.find(
        (node) => node.id === 'magic.fire_damage'
    )
    expect(enhancement?.ability).toBe('fireball')
    expect(enhancement?.activationAbilityId).toBeUndefined()
    expect(enhancement?.effectType).toBe('passive')
})

it('keeps shared catalog definitions deeply frozen while independent personal skies are projected', () => {
    const before = structuredClone(fullConstellationCatalog)
    const first = abilityHero('arcanist')
    const second = abilityHero('cleric')
    snapshotConstellations(first)
    snapshotConstellations(second)
    first.abilities.known.add('fireball')
    snapshotConstellations(first)
    expect(fullConstellationCatalog).toEqual(before)
    expect(Object.isFrozen(fullConstellationCatalog)).toBe(true)
    for (const node of fullConstellationCatalog) {
        expect(Object.isFrozen(node)).toBe(true)
        expect(Object.isFrozen(node.parents)).toBe(true)
        expect(Object.isFrozen(node.evidence)).toBe(true)
        if (node.effects !== undefined) {
            expect(Object.isFrozen(node.effects)).toBe(true)
        }
        expect(Reflect.set(node, 'name', 'Changed shared metadata')).toBe(false)
        expect(Reflect.set(node.parents, '0', 'foreign.root')).toBe(false)
    }
    expect(fullConstellationCatalog).toEqual(before)
})
