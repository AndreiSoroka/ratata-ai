import { randomUUID } from 'node:crypto'

import {
    type AdventureMaterial,
    type AdventureRecipe,
    type AdventureResourceNode,
    ARROW_BUNDLE_SIZE,
    authoredMessage,
    CENTER_LOCATION_ID,
    WORLD_LOCATION_DEFINITIONS,
} from '@my-game-ratata/contracts'

import { placeHerbPlants } from './herbPlacement'
import { loadNavigationService, type NavigationService } from './navigation'

const recipes: AdventureRecipe[] = [
    {
        cost: { stone: 2, wood: 1 },
        id: 'stone_axe',
        itemId: 'stone_axe',
        label: 'Сделать каменный топор',
    },
    {
        cost: { herbs: 3 },
        id: 'food',
        itemId: 'food',
        label: 'Приготовить походную еду',
    },
    {
        cost: { fiber: 3 },
        id: 'boots',
        itemId: 'boots',
        label: 'Сплести сапоги',
    },
    {
        cost: { scrap: 3, wood: 2 },
        id: 'simple_sword',
        itemId: 'simple_sword',
        label: 'Собрать простой меч',
    },
    {
        cost: { brushwood: 3 },
        id: 'slingshot',
        itemId: 'slingshot',
        label: 'Сделать рогатку',
    },
    {
        cost: { wood: 1 },
        id: 'wooden_arrow',
        itemId: 'wooden_arrow',
        outputQuantity: ARROW_BUNDLE_SIZE,
        label: 'Сделать деревянные стрелы',
    },
    {
        cost: { wood: 1, scrap: 1 },
        id: 'iron_arrow',
        itemId: 'iron_arrow',
        outputQuantity: ARROW_BUNDLE_SIZE,
        label: 'Сделать стрелы с железным наконечником',
    },
    {
        cost: { scrap: 3, wood: 2 },
        id: 'axe',
        itemId: 'axe',
        label: 'Сделать топор',
    },
    {
        cost: { scrap: 3, wood: 2 },
        id: 'pickaxe',
        itemId: 'pickaxe',
        label: 'Сделать кирку',
    },
]

export const adventureRecipes = recipes.map((recipe) => ({
    ...recipe,
    labelMessage: authoredMessage(`recipe.${recipe.id}`),
}))

export const adventureMaterialLabels: Record<AdventureMaterial, string> = {
    fiber: 'волокно',
    grain: 'зерно',
    herbs: 'травы',
    scrap: 'железо',
    iron_ore: 'железная руда',
    wood: 'дерево',
    stone: 'камень',
    sapling: 'саженцы',
    brushwood: 'хворост',
}

const authoredPlantSeed = randomUUID()
let authoredNodes: AdventureResourceNode[] | undefined

export function createAdventureResourceNodes(
    navigationFor?: (locationId: string) => NavigationService,
    seed: string = authoredPlantSeed
): AdventureResourceNode[] {
    if (navigationFor !== undefined) {
        return buildResourceNodes(navigationFor, seed)
    }
    authoredNodes ??= buildResourceNodes(loadNavigationService, seed)
    return structuredClone(authoredNodes)
}

function buildResourceNodes(
    navigationFor: (locationId: string) => NavigationService,
    seed: string
): AdventureResourceNode[] {
    return WORLD_LOCATION_DEFINITIONS.flatMap(({ id: locationId }) => {
        const navigation = navigationFor(locationId)
        const position = (locationId === CENTER_LOCATION_ID
            ? navigation.grid.cityAnchors?.['resource.fiber']
            : undefined) ?? { x: 648, y: 728 }
        return [
            ...placeHerbPlants(locationId, navigation, seed, position),
            {
                id: `${locationId}-fiber`,
                kind: 'fiber' as const,
                locationId,
                position: { ...position },
                remaining: 8,
            },
        ]
    })
}
