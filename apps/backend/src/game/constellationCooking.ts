import {
    ARTISAN_STARS,
    COOKING_STAR_TEXT,
    COOKING_STARS,
    type CookingStarId,
} from '@my-game-ratata/contracts'

import type { ConstellationStar } from './constellationDefinition'
import type { StarText } from './constellationEnglishText'
import type { SkyPoint } from './constellationGeometry'

const stars = COOKING_STARS
export const cookPracticeThresholds = {
    [stars.root]: 3,
    [stars.steadyHand]: 12,
    [stars.hotHearth]: 8,
    [stars.dryStore]: 16,
    [stars.rusks]: 5,
    [stars.applePie]: 5,
    [stars.flatbread]: 5,
    [stars.bitterBun]: 6,
    [stars.charmBun]: 6,
} as const satisfies Record<CookingStarId, number>

const descriptions = {
    [stars.root]: [
        'Шанс успешно испечь партию повышается до 75%.',
        'The chance to bake a batch successfully rises to 75%.',
    ],
    [stars.steadyHand]: [
        'Шанс успешно испечь партию повышается до 90%.',
        'The chance to bake a batch successfully rises to 90%.',
    ],
    [stars.hotHearth]: [
        'Выпечка готовится 40 секунд вместо 50.',
        'Baking takes 40 seconds instead of 50.',
    ],
    [stars.dryStore]: [
        'Твоя выпечка хранится вдвое дольше.',
        'Your baked goods stay fresh twice as long.',
    ],
    [stars.rusks]: [
        'В печи можно сушить сухари из свежего хлеба.',
        'You can turn fresh bread into rusks in the oven.',
    ],
    [stars.applePie]: [
        'В печи можно приготовить яблочный пирог.',
        'You can bake apple pie in the oven.',
    ],
    [stars.flatbread]: [
        'В печи можно приготовить лепёшку, восстанавливающую энергию.',
        'You can bake flatbread that restores energy.',
    ],
    [stars.bitterBun]: [
        'Вместе с «Лечебной парой» даёт рецепт горькой булочки.',
        'Together with Medicinal Pair, unlocks the bitter bun recipe.',
    ],
    [stars.charmBun]: [
        'Вместе с «Травником» даёт рецепт чародейской булочки.',
        'Together with Herbalist, unlocks the charm bun recipe.',
    ],
} as const satisfies Record<CookingStarId, StarText>

export const cookingStars: ConstellationStar[] = Object.values(stars).map(
    (id) => ({
        id,
        name: COOKING_STAR_TEXT[id][0],
        description: descriptions[id][0],
        parents: [id === stars.root ? ARTISAN_STARS.root : stars.root],
        acquisition: 'event',
        minimumLevel: 0,
        constellationId: 'artisan',
        evidence: [],
        kind: 'passive',
        effectType: 'passive',
    })
)

export const cookingEnglishText: Readonly<Record<string, StarText>> =
    Object.fromEntries(
        Object.values(stars).map((id) => [
            id,
            [COOKING_STAR_TEXT[id][1], descriptions[id][1]],
        ])
    )

export const cookingTemplatePositions: Readonly<
    Record<CookingStarId, SkyPoint>
> = {
    [stars.root]: { x: 0, y: 410 },
    [stars.steadyHand]: { x: -205, y: 430 },
    [stars.hotHearth]: { x: -260, y: 565 },
    [stars.dryStore]: { x: -250, y: 740 },
    [stars.rusks]: { x: -165, y: 880 },
    [stars.applePie]: { x: -20, y: 970 },
    [stars.flatbread]: { x: 130, y: 920 },
    [stars.bitterBun]: { x: 240, y: 800 },
    [stars.charmBun]: { x: 265, y: 630 },
}
