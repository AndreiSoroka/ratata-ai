import type { LocalizedMessage } from './locales'
import { THEFT_RULES } from './theft.ts'
import {
    CENTER_LOCATION_ID,
    getWorldLocationDefinition,
    WORLD_LOCATION_DEFINITIONS,
    type WorldDirection,
    type WorldLocationDefinition,
    worldLocationEnglishName,
    worldLocationNeighbor,
} from './world.ts'
import { abandonedFarmSign, worldMapLabels } from './worldMapLabels.ts'
import { worldSignDirections as directions } from './worldSignDirections.ts'

type Pair = readonly [russian: string, english: string]
interface Content {
    name: Pair
    text: Pair
}

const landmarks = {
    shop: {
        name: ['Лавка Саввы', 'Savva’s Shop'],
        text: [
            'Савва продаёт еду, мечи и сапоги.',
            'Savva sells food, swords, and boots.',
        ],
    },
    guild: {
        name: ['Гильдия искателей', 'Seekers’ Guild'],
        text: [
            'Мира принимает обращения жителей и предлагает искателям доступные городские поручения.',
            'Mira hears requests from residents and offers available city jobs to seekers.',
        ],
    },
    chapel: {
        name: ['Часовня памяти', 'Chapel of Memory'],
        text: [
            `Сестра Вера учит молитвам Угольной Матери и Безымянного Путника. Отпущение грехов — ${String(THEFT_RULES.absolutionGold)} золотых.`,
            `Sister Vera teaches prayers to the Coal Mother and Nameless Wanderer. Absolution costs ${String(THEFT_RULES.absolutionGold)} gold.`,
        ],
    },
    library: {
        name: ['Городская библиотека', 'City Library'],
        text: [
            'Арен обучает огненному шару. Здесь можно прочесть три главы о магии.',
            'Aren teaches Firebolt. Three chapters on magic are available here.',
        ],
    },
    tavern: {
        name: ['Таверна «Три дороги»', 'Three Roads Tavern'],
        text: [
            'Здесь останавливаются Бран и Лея. Познакомьтесь, прежде чем звать их в путь.',
            'Bran and Leia stay here. Introduce yourself before asking them to travel with you.',
        ],
    },
    workshops: {
        name: ['Мастерские', 'Workshops'],
        text: [
            'Мастерица Мила работает у станка. Волокно для ремесла найдётся у площади.',
            'Mila works at the loom. Look for crafting fiber near the square.',
        ],
    },
    forge: {
        name: ['Кузница', 'Forge'],
        text: [
            'Здесь работает кузнец Игнат. Металл для ремесла ищите у площади.',
            'Ignat the smith works here. Look for crafting metal near the square.',
        ],
    },
    market: {
        name: ['Торговые ряды', 'Market Stalls'],
        text: [
            'Здесь встречаются горожане и обсуждают городские припасы.',
            'Residents meet here to discuss the city’s supplies.',
        ],
    },
    garden: {
        name: ['Лекарский сад', 'Medicinal Garden'],
        text: [
            'У дома травницы помогают разбираться в целебных травах.',
            'Ask at the herbalist’s house for help identifying medicinal herbs.',
        ],
    },
    cemetery: {
        name: ['Кладбище часовни', 'Chapel Cemetery'],
        text: [
            'Здесь покоятся оставленные тела. Иногда Искра пробуждает одного из них к новой жизни.',
            'Abandoned bodies rest here. Sometimes a Spark wakes one into a new life.',
        ],
    },
    square: {
        name: ['Площадь Новогорода', 'Novogorod Square'],
        text: [
            'Если заметишь кражу, сообщи страже. У каждых ворот Новогорода есть пост.',
            'Report any theft you witness to the city watch. There is a guard post at each gate.',
        ],
    },
    training: {
        name: ['Тренировочный загон', 'Training Yard'],
        text: [
            'Внутри ограды видны области атак и точный урон по манекену.',
            'Inside the fence, you can see attack areas and exact damage dealt to the dummy.',
        ],
    },
    farm: {
        name: ['Пшеничная ферма', 'Wheat Farm'],
        text: [
            'Созревшую пшеницу можно собрать. Засейте пустую грядку для следующего урожая.',
            'Harvest ripe wheat. Sow an empty plot for the next crop.',
        ],
    },
    abandoned_farm: abandonedFarmSign,
} satisfies Record<string, Content>

const landmarkNameKeys = new Map<string, string>([
    ...Object.entries(landmarks).map(
        ([id, { name }]) => [name[0], `authored.sign.${id}.name`] as const
    ),
    ...Object.entries(worldMapLabels).flatMap(([id, [name]]) =>
        id.endsWith('.name') ? [[name, `authored.map.${id}`] as const] : []
    ),
])

/** Resolve the pre-key format used by older Tiled files. */
export function worldLandmarkNameMessage(
    name: string
): LocalizedMessage | undefined {
    const key = landmarkNameKeys.get(name)
    return key === undefined ? undefined : { key }
}

const legacyText = {
    city: [
        'Савва торгует к югу от площади, Арен учит магии на северо-востоке.',
        'Savva trades south of the square. Aren teaches magic to the northeast.',
    ],
    guild: [
        'Мира ищет три слизневых сердца для колокола памяти.',
        'Mira is looking for three slime hearts for the Bell of Memory.',
    ],
    chapel: [
        'Сестра Вера помогает выбрать покровителя и отпускает грехи за 30 золотых.',
        'Sister Vera helps you choose a patron and grants absolution for 30 gold.',
    ],
    market: [
        'Лавка Саввы — к юго-западу, дом Миры — к северо-западу.',
        'Savva’s shop is to the southwest. Mira’s home is to the northwest.',
    ],
    garden: [
        'Здесь живёт говорящая слизь Капля. Она тоже может стать спутником.',
        'Kaplya the talking slime lives here and may travel with you.',
    ],
} satisfies Record<string, Pair>

const borderWarning: Pair = [
    'Дальше живут драконы.',
    'Dragons live beyond this point.',
]

function routeToCity(location: WorldLocationDefinition): Pair {
    if (location.id === CENTER_LOCATION_ID) {
        return [
            'Службы Новогорода отмечены на указателях. Мира принимает обращения в гильдии искателей.',
            'Follow the signs to Novogorod’s services. Mira hears requests at the Seekers’ Guild.',
        ]
    }
    const center = getWorldLocationDefinition(CENTER_LOCATION_ID) ?? location
    const legs: Array<{ distance: number; toward: WorldDirection }> = [
        {
            distance: Math.abs(center.column - location.column),
            toward: center.column > location.column ? 'east' : 'west',
        },
        {
            distance: Math.abs(center.row - location.row),
            toward: center.row > location.row ? 'south' : 'north',
        },
    ]
    const route = legs.filter(({ distance }) => distance !== 0)
    const russian = route.map(
        ({ distance, toward }) =>
            `${distance === 1 ? 'один переход' : 'два перехода'} на ${directions[toward].toward}`
    )
    const english = route.map(
        ({ distance, toward }) =>
            `${String(distance)} ${distance === 1 ? 'crossing' : 'crossings'} ${toward}`
    )
    return [
        `До города: ${russian.join(', затем ')}.`,
        `To the city: ${english.join(', then ')}.`,
    ]
}

const directionNames = Object.keys(directions) as WorldDirection[]
const signsByLocation = new Map<string, Map<string, string>>()
const previousRoadText = new Map<string, string>()
const signs: Record<string, Pair> = Object.fromEntries(
    Object.entries(worldMapLabels).map(([id, pair]) => [
        `authored.map.${id}`,
        pair,
    ])
)

function add(
    location: string,
    key: string,
    content: Content,
    previous?: { name: string; text: string }
): void {
    const id = `authored.sign.${key}`
    const local = signsByLocation.get(location) ?? new Map<string, string>()
    local.set(content.name[0], id)
    if (previous !== undefined) {
        local.set(previous.name, id)
        previousRoadText.set(id, previous.text)
    }
    signsByLocation.set(location, local)
    signs[`${id}.name`] = content.name
    signs[`${id}.text`] = content.text
}

for (const location of WORLD_LOCATION_DEFINITIONS) {
    add(location.id, location.id, {
        name: [location.name, worldLocationEnglishName(location.id)],
        text: routeToCity(location),
    })
    for (const direction of directionNames) {
        const label = directions[direction]
        const neighbor = worldLocationNeighbor(location.id, direction)
        const destination: Pair | undefined =
            neighbor === undefined
                ? undefined
                : [neighbor.name, worldLocationEnglishName(neighbor.id)]
        add(
            location.id,
            `${location.id}-${direction}-road`,
            destination === undefined
                ? {
                      name: ['Конец дороги', 'End of the Road'],
                      text: borderWarning,
                  }
                : {
                      name: destination,
                      text: [
                          `Переход — ${destination[0]}.`,
                          `Next area — ${destination[1]}.`,
                      ],
                  },
            {
                name: label.previousRoadName,
                text:
                    destination === undefined
                        ? `Дальше на ${label.toward} живут драконы.`
                        : `На ${label.where} — ${destination[0]}.`,
            }
        )
        add(location.id, `${location.id}-${direction}-gate`, {
            name: label.gate,
            text:
                destination === undefined
                    ? borderWarning
                    : [
                          `За воротами — ${destination[0]}.`,
                          `Beyond the gate: ${destination[1]}.`,
                      ],
        })
    }
    for (const [key, landmark] of Object.entries(landmarks)) {
        add(location.id, key, landmark)
    }
}

for (const [id, text] of Object.entries(legacyText)) {
    signs[`authored.sign.legacy-${id}.text`] = text
}

export const worldSignMessages: Readonly<Record<string, Pair>> = signs

export function worldMapMessage(key: unknown): LocalizedMessage | undefined {
    return typeof key === 'string' &&
        Object.prototype.hasOwnProperty.call(worldSignMessages, key)
        ? { key }
        : undefined
}

/** Bind older readables as well as newly generated map metadata to their authored entries. */
export function worldSignPresentation(
    locationId: string,
    name: string,
    text?: string
):
    | {
          nameMessage: LocalizedMessage
          textMessage?: LocalizedMessage
      }
    | undefined {
    const id = signsByLocation.get(locationId)?.get(name)
    if (id === undefined) {
        return undefined
    }
    const legacy = Object.entries(legacyText).find(
        ([, pair]) => pair[0] === text
    )
    const textKey =
        legacy === undefined
            ? `${id}.text`
            : `authored.sign.legacy-${legacy[0]}.text`
    return {
        nameMessage: { key: `${id}.name` },
        ...(text === undefined ||
        worldSignMessages[textKey]?.[0] === text ||
        previousRoadText.get(id) === text
            ? { textMessage: { key: textKey } }
            : {}),
    }
}
