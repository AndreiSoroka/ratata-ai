export const playableArchetypes = [
    'human',
    'slime',
    'skeleton',
    'fat_zombie',
] as const

export const characterArchetypes = [
    ...playableArchetypes,
    'wolf',
    'hare',
] as const

export type CharacterArchetype = (typeof characterArchetypes)[number]

/** D&D 5e creature categories; behavior and allegiances are independent data. */
export const creatureTypes = [
    'aberration',
    'beast',
    'celestial',
    'construct',
    'dragon',
    'elemental',
    'fey',
    'fiend',
    'giant',
    'humanoid',
    'monstrosity',
    'ooze',
    'plant',
    'undead',
] as const

export type CreatureType = (typeof creatureTypes)[number]

export const creatureTypeLabels: Record<CreatureType, string> = {
    aberration: 'Аберрация',
    beast: 'Зверь',
    celestial: 'Небожитель',
    construct: 'Конструкт',
    dragon: 'Дракон',
    elemental: 'Элементаль',
    fey: 'Фея',
    fiend: 'Исчадие',
    giant: 'Великан',
    humanoid: 'Гуманоид',
    monstrosity: 'Чудовище',
    ooze: 'Слизь',
    plant: 'Растение',
    undead: 'Нежить',
}

export const archetypeCreatureTypes: Record<CharacterArchetype, CreatureType> =
    {
        human: 'humanoid',
        skeleton: 'undead',
        fat_zombie: 'undead',
        slime: 'ooze',
        wolf: 'beast',
        hare: 'beast',
    }

export function isCreatureType(value: unknown): value is CreatureType {
    return (
        typeof value === 'string' &&
        creatureTypes.some((type) => type === value)
    )
}

/** Hunting depends on the creature, independently of its controller or allegiance. */
export function canHuntHare(
    actor: { archetype: CharacterArchetype; creatureType: CreatureType },
    target: { archetype: CharacterArchetype }
): boolean {
    return (
        target.archetype === 'hare' &&
        actor.archetype === 'human' &&
        actor.creatureType === 'humanoid'
    )
}

/** A rules-defined group for these patrons, not a universal biological property. */
export const livingCreatureTypes: readonly CreatureType[] =
    creatureTypes.filter((type) => type !== 'undead' && type !== 'construct')

export const SLIME_FEEDING_RANGE = 48

export interface SlimeEatClientMessage {
    type: 'slime_eat'
    targetKind: 'herb' | 'corpse' | 'apple'
    targetId: string
}
