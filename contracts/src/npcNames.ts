import { type GameLocale, localizedTextPair } from './locales.ts'
type CharacterNamePair = readonly [russian: string, english: string]

export const NPC_NAMES = {
    npc_friendly_girl_1: ['Mira', 'Mira'],
    npc_magic_slime_1: ['Капля', 'Kaplya'],
    npc_cleric_1: ['Сестра Вера', 'Sister Vera'],
    npc_merchant_1: ['Торговец Савва', 'Merchant Savva'],
    npc_debug_merchant: ['Мегаторговец', 'Supply merchant'],
    npc_necromancer_1: ['Савва', 'Savva'],
    npc_scholar_1: ['Учёный Арен', 'Scholar Aren'],
    npc_princess_1: ['Принцесса Лея', 'Princess Leia'],
    npc_veteran_1: ['Ветеран Бран', 'Veteran Bran'],
    npc_guard_1: ['Стражница Рада', 'Guard Rada'],
    npc_guard_east: ['Стражница Яна', 'Guard Yana'],
    npc_guard_south: ['Стражница Алёна', 'Guard Alyona'],
    npc_guard_west: ['Стражница Лада', 'Guard Lada'],
    npc_wanderer_1: ['Бродяга Прохор', 'Prokhor the Wanderer'],
    npc_wanderer_2: ['Бродяжка Дарья', 'Darya the Wanderer'],
    npc_weaver_1: ['Мастерица Мила', 'Artisan Mila'],
    npc_smith_1: ['Кузнец Игнат', 'Ignat the Smith'],
    npc_herbalist_1: ['Травница Злата', 'Zlata the Herbalist'],
    npc_baker_1: ['Пекарь Елисей', 'Elisey the Baker'],
    npc_cartographer_1: ['Картограф Нестор', 'Nestor the Cartographer'],
    npc_tailor_1: ['Ткач Тихон', 'Tikhon the Weaver'],
    npc_lumberjack_1: ['Лесник Данила', 'Forester Danila'],
    npc_miner_1: ['Каменщик Гордей', 'Mason Gordey'],
    npc_farmer_1: ['Фермер Агафья', 'Farmer Agafya'],
} as const satisfies Record<string, CharacterNamePair>

export const GENERATED_NPC_NAMES = {
    wolf: ['Волк', 'Wolf'],
    hare: ['Заяц', 'Hare'],
    skeleton: ['Скелет', 'Skeleton'],
    slime: ['Слизень', 'Slime'],
    fatZombie: ['Жирный зомби', 'Fat Zombie'],
    raisedSkeleton: ['Поднятый скелет', 'Raised Skeleton'],
    trainingDummy: ['Тренировочный манекен', 'Training Dummy'],
} as const satisfies Record<string, CharacterNamePair>

export const GENERATED_NPC_ID_PREFIXES = {
    wolf: 'mob_wolf_1',
    hare: 'mob_hare_1',
    skeleton: 'mob_skeleton_1',
    slime: 'mob_slime_1',
    fatZombie: 'mob_fat_zombie_1',
    raisedSkeleton: 'ash-skeleton-',
} as const

const authoredNames = new Map<string, CharacterNamePair>(
    Object.entries(NPC_NAMES)
)
const generatedPrefixes = Object.entries(GENERATED_NPC_ID_PREFIXES).map(
    ([kind, prefix]) =>
        [
            prefix,
            GENERATED_NPC_NAMES[kind as keyof typeof GENERATED_NPC_ID_PREFIXES],
        ] as const
)

export const NPC_ENGLISH_NAMES: Readonly<Record<string, string>> =
    Object.fromEntries<string>(
        Object.entries(NPC_NAMES).map(([id, [, english]]) => [id, english])
    )

export function npcDisplayName(
    id: string,
    locale: GameLocale
): string | undefined {
    const pair =
        authoredNames.get(id) ??
        generatedPrefixes.find(([prefix]) => id.startsWith(prefix))?.[1] ??
        (id === 'debug:training-dummy' ||
        /^map-\d+-\d+:training:dummy-\d+$/u.test(id)
            ? GENERATED_NPC_NAMES.trainingDummy
            : undefined)
    return pair?.[locale === 'ru' ? 0 : 1]
}

export function npcNameMessage(id: string, fallback: string) {
    return localizedTextPair(
        npcDisplayName(id, 'ru') ?? fallback,
        npcDisplayName(id, 'en') ?? fallback
    )
}
