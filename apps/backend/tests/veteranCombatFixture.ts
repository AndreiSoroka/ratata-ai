import { expect } from 'vitest'

import { applyNpcCompanionOrder } from '../src/ai/dialogueOrders'
import type { GameCharacter } from '../src/game/character'
import { equipInventoryItem } from '../src/game/inventory'
import type { GameRoom } from '../src/game/room'
import { registerRoomCharacter } from '../src/game/roomCharacterRegistration'
import { createSkeleton } from '../src/game/spawns'

export function prepareDuel(
    room: GameRoom,
    npc: GameCharacter,
    kind: 'slime' | 'skeleton',
    gap: number
) {
    // Open fields normally spawn wolves. Give this duel a local skeleton.
    // eslint-disable-next-line @typescript-eslint/dot-notation -- Register with the real room and its ordinary controller.
    const frame = room['simulationFrame']()
    npc.position = { x: 176, y: 200 }
    const navigation = room.navigationFor(npc)
    const spawn = createSkeleton(
        navigation,
        '_duel',
        navigation.worldToTile(npc.position)
    )
    expect(registerRoomCharacter(spawn, frame, npc.locationId)).toBe(true)
    const skeleton = spawn.character
    const target =
        kind === 'skeleton'
            ? skeleton
            : room
                  .charactersFor(npc)
                  .find((actor) => actor.archetype === 'slime')
    if (target === undefined) {
        throw new Error('Missing duel opponent')
    }
    // Keep the duel isolated from roaming monsters and local prey the skeleton could chase.
    for (const enemy of frame.characters.values()) {
        const prey =
            enemy.locationId === npc.locationId && enemy.archetype === 'hare'
        if ((enemy.faction === 'monsters' || prey) && enemy !== target) {
            enemy.tags.add('offline')
        }
    }
    target.position = { x: npc.position.x + gap, y: npc.position.y }
    target.maxHp = 100
    target.hp = 100
    const guard = (leader: GameCharacter) => {
        const position = leader.position
        leader.position = { x: npc.position.x - 24, y: npc.position.y }
        expect(
            applyNpcCompanionOrder(
                room,
                frame.companions,
                npc,
                leader,
                'guard',
                room.gameplayNow()
            )
        ).toBe(true)
        leader.position = position
    }
    return { target, skeleton, guard }
}

export function drawBow(npc: GameCharacter) {
    const bow = npc.inventory.find((item) => item.itemId === 'simple_bow')
    const arrows = npc.inventory.find((item) => item.itemId === 'wooden_arrow')
    if (bow === undefined || arrows === undefined) {
        throw new Error('Missing veteran archery supplies')
    }
    equipInventoryItem(npc.inventory, npc.equipment, bow.instanceId)
    expect(npc.equipment.weapon?.itemId).toBe('simple_bow')
    return arrows
}
