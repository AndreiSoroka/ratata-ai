import type { AdventureResourceNode } from '@my-game-ratata/contracts'
import { vi } from 'vitest'

import { AdventureResources } from '../src/game/adventureResources'
import { createAdventureState } from '../src/game/adventureState'
import { GameCharacter } from '../src/game/character'
import {
    createItemInstance,
    type InventoryItemInstance,
} from '../src/game/inventory'
import { NavigationService } from '../src/game/navigation'
import { WorldInventory } from '../src/game/worldInventory'

export function appleHarvestFixture(
    profile: 'apple' | 'forest' | 'pine' = 'apple',
    remaining = 8,
    roll = 0,
    actorId = 'woodcutter'
) {
    const bounds = { x: 160, y: 160, width: 48, height: 32 }
    const node: AdventureResourceNode = {
        id: 'tree',
        treeProfile: profile,
        source: 'tree',
        kind: 'wood',
        phase: 'ready',
        remaining,
        locationId: 'map-2-2',
        position: { x: 184, y: 184 },
        bounds,
        matureBounds: bounds,
        collisionBounds: bounds,
    }
    const navigation = new NavigationService({
        id: node.locationId,
        width: 32,
        height: 32,
        tileWidth: 16,
        tileHeight: 16,
        solidLayerNames: [],
        solid: Array<boolean>(1024).fill(false),
        plantable: Array<boolean>(1024).fill(true),
    })
    const actor = new GameCharacter({
        id: actorId,
        nickname: 'Woodcutter',
        archetype: 'human',
        controllerKind: 'scripted',
        spawnPosition: { x: 184, y: 224 },
    })
    actor.inventory = []
    actor.equipment.weapon = createItemInstance('axe')
    const clock = { now: 1000 }
    const realNow = () => clock.now + 10_000
    const inventory = new WorldInventory(
        navigation,
        undefined,
        undefined,
        undefined,
        false,
        undefined,
        realNow
    )
    const random = vi.fn(() => roll)
    const dropped: InventoryItemInstance[] = []
    const resources = new AdventureResources([node], undefined, {
        random,
        realNow,
        drop: (who, item) => {
            dropped.push(item)
            return inventory.dropNear(item, who.position).id
        },
    })
    const state = createAdventureState()
    // The initial crop is rolled once at world creation, independently of logging.
    random.mockClear()
    const update = () => resources.update(clock.now, () => navigation, [actor])
    update()
    const gather = () =>
        resources.gather(actor, state, node.id, clock.now, navigation)
    const pick = (picker = actor, pickerState = state) =>
        resources.gather(
            picker,
            pickerState,
            node.id,
            clock.now,
            navigation,
            'pick_apples'
        )
    const gatherLog = () => {
        gather()
        clock.now += 2_000
        gather()
        clock.now += 2_000
        return gather()
    }
    return {
        actor,
        inventory,
        random,
        resources,
        state,
        clock,
        realNow,
        update,
        gather,
        pick,
        gatherLog,
        dropped,
        node,
        navigation,
    }
}
