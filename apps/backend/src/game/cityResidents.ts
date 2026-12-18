import {
    authoredRussian,
    type CharacterVisualId,
    type CreatureType,
    NPC_NAMES,
} from '@my-game-ratata/contracts'

import type { TileCoordinate } from './navigation'

export const clericPatrolRules = {
    restMs: 60_000,
    stops: [
        'service.guild',
        'service.library',
        'service.shop',
        'service.inn',
        'spawn.grave-1',
    ],
} as const

export const residentWellVisitRules = {
    cityDelayMinutes: [2, 4],
    residentDelayMinutes: [5, 8],
    timeoutMs: 45_000,
    satietyThreshold: 85,
} as const

interface CityResident {
    anchorId?: string
    spawnOffset?: { x: number; y: number }
    idleRouteAnchors?: readonly string[]
    id: string
    nickname: string
    tile: TileCoordinate
    creatureType: CreatureType
    visualId: CharacterVisualId
    greeting: string
    personality: string
    idleRouteTiles?: readonly TileCoordinate[]
}

export const cityResidents: CityResident[] = [
    {
        creatureType: 'humanoid',
        id: 'npc_wanderer_1',
        anchorId: 'service.inn',
        spawnOffset: { x: -16, y: 0 },
        idleRouteAnchors: [
            'service.inn',
            'resource.fiber',
            'service.guild',
            'service.herbalist',
        ],
        nickname: NPC_NAMES.npc_wanderer_1[0],
        tile: { x: 39, y: 48 },
        visualId: 'male_player_2',
        greeting: authoredRussian('resident.wanderer1'),
        personality: 'Бродит по городским улицам.',
        idleRouteTiles: [
            { x: 39, y: 48 },
            { x: 45, y: 48 },
            { x: 45, y: 55 },
            { x: 39, y: 55 },
        ],
    },
    {
        creatureType: 'humanoid',
        id: 'npc_wanderer_2',
        anchorId: 'service.inn',
        spawnOffset: { x: -16, y: 16 },
        idleRouteAnchors: [
            'service.inn',
            'resource.herbs',
            'service.shop',
            'service.library',
        ],
        nickname: NPC_NAMES.npc_wanderer_2[0],
        tile: { x: 36, y: 53 },
        visualId: 'female_player',
        greeting: authoredRussian('resident.wanderer2'),
        personality: 'Бродит по городу без работы.',
        idleRouteTiles: [
            { x: 36, y: 53 },
            { x: 36, y: 59 },
            { x: 43, y: 59 },
            { x: 43, y: 53 },
        ],
    },
    {
        creatureType: 'humanoid',
        id: 'npc_weaver_1',
        anchorId: 'service.workshop',
        nickname: NPC_NAMES.npc_weaver_1[0],
        tile: { x: 21, y: 31 },
        visualId: 'female_player',
        greeting: authoredRussian('resident.weaver'),
        personality:
            'Практичная мастерица любит порядок и остаётся у своего станка.',
    },
    {
        creatureType: 'humanoid',
        id: 'npc_smith_1',
        anchorId: 'service.smithy',
        nickname: NPC_NAMES.npc_smith_1[0],
        tile: { x: 77, y: 50 },
        visualId: 'male_player_2',
        greeting: authoredRussian('resident.smith'),
        personality:
            'Немногословный кузнец ценит подготовку и не бросает горн ради приключений.',
    },
    {
        creatureType: 'humanoid',
        id: 'npc_herbalist_1',
        anchorId: 'service.herbalist',
        nickname: NPC_NAMES.npc_herbalist_1[0],
        tile: { x: 56, y: 60 },
        visualId: 'female_mage',
        greeting: authoredRussian('resident.herbalist'),
        personality:
            'Заботливая травница бережёт жителей и предпочитает свой тихий дом.',
    },
    {
        creatureType: 'humanoid',
        id: 'npc_baker_1',
        anchorId: 'service.baker',
        nickname: NPC_NAMES.npc_baker_1[0],
        tile: { x: 26, y: 18 },
        visualId: 'male_player_2',
        greeting: authoredRussian('resident.baker'),
        personality:
            'Приветливый пекарь любит домашний покой и слушает истории путешественников.',
    },
    {
        creatureType: 'humanoid',
        id: 'npc_cartographer_1',
        anchorId: 'service.cartographer',
        nickname: NPC_NAMES.npc_cartographer_1[0],
        tile: { x: 77, y: 29 },
        visualId: 'male_mage',
        greeting: authoredRussian('resident.cartographer'),
        personality:
            'Осторожный картограф изучает рассказы вернувшихся и не выдаёт догадки за открытия.',
    },
    {
        creatureType: 'humanoid',
        id: 'npc_tailor_1',
        anchorId: 'service.weaver',
        nickname: NPC_NAMES.npc_tailor_1[0],
        tile: { x: 66, y: 18 },
        visualId: 'male_player_2',
        greeting: authoredRussian('resident.tailor'),
        personality:
            'Спокойный ткач рад гостям, но не считает себя бойцом и не покидает дом.',
    },
]
