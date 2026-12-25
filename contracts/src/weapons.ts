import type {
    AbilityId,
    CharacterArchetype,
    DeityId,
    EquipmentSlotId,
    EquipmentSnapshot,
    ItemId,
} from './index'
import { isItemBroken, ITEM_DEFINITIONS, type ItemCondition } from './inventory'

/** One ordinary human strike, before earned constellation modifiers. */
export const HUMAN_MELEE_RULES = {
    cycleMs: 450,
    hitMs: 50,
    movementMs: 450,
    energy: 15,
    critChance: 0.15,
    critMultiplier: 1.6,
    dodgeChance: 0.05,
    stunChance: 0.01,
    stunMs: 500,
    targetEnergyDrain: 8,
    stunImmunityMs: 2000,
} as const
export const BACKUP_KNIFE = {
    name: 'Удар ножом',
    description:
        'Когда другое оружие не выбрано, вы пользуетесь походным ножом. Такой нож есть у каждого героя.',
    minDamage: 2,
    maxDamage: 4,
} as const
export interface CombatWeapon {
    meleeCompatible: boolean
    kind: 'knife' | 'sword' | 'axe' | 'other' | 'natural'
    name: string
    description?: string
    minDamage?: number
    maxDamage?: number
    bladeCompatible: boolean
    broken: boolean
}

/** These melee sprites depict the entire strike without a weapon arc or swing sound. */
export function usesUnarmedAnimation(
    archetype: CharacterArchetype,
    weapon?: ItemCondition
): boolean {
    return (
        archetype === 'wolf' ||
        (archetype === 'skeleton' && weapon === undefined)
    )
}

/** Identity and equipment, never a controller or starting background, determine the weapon. */
export function resolveCombatWeapon(
    archetype: CharacterArchetype,
    weapon?: ItemCondition
): CombatWeapon {
    if (weapon === undefined) {
        return archetype === 'human'
            ? {
                  ...BACKUP_KNIFE,
                  kind: 'knife',
                  meleeCompatible: true,
                  bladeCompatible: true,
                  broken: false,
              }
            : {
                  kind: 'natural',
                  meleeCompatible: true,
                  name: 'Обычный удар',
                  bladeCompatible: false,
                  broken: false,
              }
    }
    const sword = ITEM_DEFINITIONS[weapon.itemId].blade === true
    const axe = weapon.itemId === 'axe' || weapon.itemId === 'stone_axe'
    const definition = ITEM_DEFINITIONS[weapon.itemId]
    return {
        kind: sword ? 'sword' : axe ? 'axe' : 'other',
        name: sword ? 'Удар мечом' : axe ? 'Удар топором' : 'Удар оружием',
        ...definition.weapon,
        bladeCompatible: sword,
        meleeCompatible: definition.weapon !== undefined,
        broken: isItemBroken(weapon),
    }
}

export function displacedEquipmentSlots(
    equipment: EquipmentSnapshot,
    itemId: ItemId,
    slot: EquipmentSlotId
): EquipmentSlotId[] {
    const slots: EquipmentSlotId[] = equipment[slot] !== undefined ? [slot] : []
    if (
        slot === 'weapon' &&
        ITEM_DEFINITIONS[itemId].hands === 2 &&
        equipment.offhand !== undefined
    ) {
        slots.push('offhand')
    }
    if (
        slot === 'offhand' &&
        equipment.weapon !== undefined &&
        ITEM_DEFINITIONS[equipment.weapon.itemId].hands === 2
    ) {
        slots.push('weapon')
    }
    return slots
}

export function magicWeaponMultiplier(
    equipment: EquipmentSnapshot,
    id: AbilityId
): number {
    const weapon = equipment.weapon
    if (weapon === undefined || isItemBroken(weapon)) {
        return 1
    }
    const magic = ITEM_DEFINITIONS[weapon.itemId].magic
    return magic !== undefined &&
        (id === 'fireball' ||
            id === 'greater_fireball' ||
            (id === 'spark' && !magic.fireOnly))
        ? magic.multiplier
        : 1
}

export function matchingAmulet(equipment: EquipmentSnapshot, deityId: DeityId) {
    for (const slot of ['weapon', 'offhand'] as const) {
        const item = equipment[slot]
        if (item === undefined || isItemBroken(item)) {
            continue
        }
        const amulet = ITEM_DEFINITIONS[item.itemId].amulet
        if (amulet?.deityId === deityId) {
            return { slot, ...amulet }
        }
    }
    return undefined
}
