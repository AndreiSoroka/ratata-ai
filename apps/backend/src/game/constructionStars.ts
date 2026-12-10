import {
    buildingThresholds,
    planningThresholds,
    plotAreas,
} from '@my-game-ratata/contracts'

import type { StarText } from './constellationEnglishText'

const plans = [
    'шкафы и замки',
    'печи и горны',
    'каменные стены',
    'большой двор',
    'усадьба',
]
const building = [
    'время работы −20%',
    'затраты сил −25%',
    'время работы −40%',
    'затраты сил −50%',
]
const planningEn = [
    'cabinets and locks',
    'ovens and furnaces',
    'stone walls',
    'large yards',
    'estates',
]
const buildingEn = [
    '20% shorter work time',
    '25% less energy',
    '40% shorter work time',
    '50% less energy',
]
export const planningBranch = planningThresholds.map((threshold, i) => {
    const size = String(plotAreas[i + 1])
    const level = String(i + 1)
    return {
        id: 'artisan.planner.' + level,
        track: 'planner' as const,
        threshold,
        name: 'Планировщик ' + level,
        description:
            'Завершённых этапов по вашим планам — ' +
            String(threshold) +
            '. До ' +
            size +
            ' клеток, ' +
            String(plans[i]) +
            '.',
        english: [
            'Planner ' + level,
            'Project milestones required ' +
                String(threshold) +
                '. Up to ' +
                size +
                ' tiles, ' +
                String(planningEn[i]) +
                '.',
        ] as StarText,
        position: { x: -300 - i * 250, y: 0 },
    }
})
export const buildingBranch = buildingThresholds.map((threshold, i) => {
    const level = String(i + 1)
    return {
        id: 'artisan.builder.' + level,
        track: 'builder' as const,
        threshold,
        name: 'Строитель ' + level,
        description:
            'Построено деталей — ' +
            String(threshold) +
            ', ' +
            String(building[i]) +
            '.',
        english: [
            'Builder ' + level,
            'Pieces required ' +
                String(threshold) +
                ', ' +
                String(buildingEn[i]) +
                '.',
        ] as StarText,
        position: { x: -40, y: -275 - i * 245 },
    }
})
export const constructionStars = [...planningBranch, ...buildingBranch]
