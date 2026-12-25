import {
    displacedEquipmentSlots,
    type EquipmentSlotId,
    type EquipmentSnapshot,
    HUMAN_MELEE_RULES,
    ITEM_DEFINITIONS,
    type ItemId,
    type ItemInstanceSnapshot,
} from '@my-game-ratata/contracts'

import { itemName, tGame } from '@/shared/lib/i18n'

export function equipmentSummary({ itemId }: ItemInstanceSnapshot) {
    const { hands, weapon, blade } = ITEM_DEFINITIONS[itemId]
    const parts: string[] = []
    if (hands) parts.push(tGame(hands === 2 ? 'game.character.twoHands' : 'game.character.oneHand'))
    if (weapon) {
        parts.push(
            tGame('game.character.weaponDamage', { min: weapon.minDamage, max: weapon.maxDamage })
        )
        if (blade)
            parts.push(
                tGame('game.character.weaponInterval', {
                    time: weapon.cycleMs ?? HUMAN_MELEE_RULES.cycleMs,
                })
            )
    }
    return parts.join(' · ')
}

export function equipChoices(itemId: ItemId, equipment: EquipmentSnapshot) {
    const { equipmentSlots, amulet } = ITEM_DEFINITIONS[itemId]
    return (equipmentSlots ?? []).map((slot) => {
        const other = slot === 'weapon' ? equipment.offhand : equipment.weapon
        const forbidden = Boolean(amulet && other && ITEM_DEFINITIONS[other.itemId].amulet)
        const returns = displacedEquipmentSlots(equipment, itemId, slot)
            .map((key) => equipment[key])
            .flatMap((item) => (item ? [itemName(item.itemId)] : []))
        return {
            slot,
            label: amulet ? handLabel(slot) : tGame('game.character.equipItem'),
            forbidden,
            hint: forbidden
                ? tGame('game.character.onlyOneAmulet')
                : returns.length
                  ? tGame('game.character.bagReturn', { items: returns.join(', ') })
                  : undefined,
        }
    })
}

function handLabel(slot: EquipmentSlotId) {
    return tGame(slot === 'weapon' ? 'game.character.handMain' : 'game.character.handOther')
}
