import type { GameEventPayload } from '@my-game-ratata/contracts'

import type { PlayerAdventure } from './adventureState'
import type { GameCharacter } from './character'
import { beginEquipmentChange, canWearEquipmentSlot } from './equipmentChange'
import { addInventoryItem, createItemInstance, equipDirect } from './inventory'
import type { NavigationService } from './navigation'
import { setAuthoredNotice, setNotice } from './notices'
import { revealOnNoise } from './stealth'
import type { WorldObjectDefinition } from './worldObjectData'
import { canInteractWithWorldObject } from './worldObjectReach'
import { withWorldSound } from './worldSound'

export function takeWallTorch(
    actor: GameCharacter,
    state: PlayerAdventure,
    takenTorches: Set<string>,
    {
        object,
        navigation,
        now,
    }: {
        object: WorldObjectDefinition
        navigation: NavigationService | undefined
        now: number
    }
): GameEventPayload[] {
    const torchId = object.id
    if (takenTorches.has(torchId)) {
        setAuthoredNotice(state, 'world.wallTorchTaken')
        return []
    }
    const torch = createItemInstance('torch')
    const take = (): GameEventPayload[] => {
        revealOnNoise(actor)
        takenTorches.add(torchId)
        setNotice(state, null)
        return [
            withWorldSound(
                { kind: 'item_pickup', actorId: actor.id, itemId: 'torch' },
                'pickup',
                actor.locationId,
                actor.position,
                { sourceActorId: actor.id }
            ),
        ]
    }
    if (
        actor.equipment.light === undefined &&
        canWearEquipmentSlot(actor, 'light')
    ) {
        const change = beginEquipmentChange(
            actor,
            {
                slot: 'light',
                itemId: 'torch',
                action: 'equip',
                complete: (at) => {
                    if (takenTorches.has(torchId)) {
                        setAuthoredNotice(state, 'world.wallTorchTaken')
                        return undefined
                    }
                    if (
                        actor.equipment.light !== undefined ||
                        !canWearEquipmentSlot(actor, 'light') ||
                        !canInteractWithWorldObject(
                            actor,
                            object,
                            navigation,
                            at
                        ) ||
                        !equipDirect(actor.equipment, torch)
                    ) {
                        return undefined
                    }
                    return take()
                },
            },
            now
        )
        if (!change.accepted) {
            setAuthoredNotice(state, 'world.wallTorchBusy')
        }
        return change.events
    }
    if (!addInventoryItem(actor.inventory, torch)) {
        setAuthoredNotice(state, 'trade.bagFull')
        return []
    }
    return take()
}
