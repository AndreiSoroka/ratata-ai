import type {
    AdventureResourceNode,
    CharacterAutoAction,
} from '@my-game-ratata/contracts'
import { vi } from 'vitest'

import { AdventureService } from '../src/game/adventure'
import { GameCharacter } from '../src/game/character'
import {
    advanceCharacterControl,
    setCharacterControl,
} from '../src/game/characterControl'
import type { ControlWorld } from '../src/game/controlWorld'
import { createItemInstance } from '../src/game/inventory'
import { NavigationService } from '../src/game/navigation'

export function forestAutoActionFixture(
    remaining = 2,
    source: 'tree' | 'stone' | 'bush' | 'branches' = 'tree',
    treeProfile?: AdventureResourceNode['treeProfile']
) {
    const node: AdventureResourceNode = {
        id: 'selected',
        source,
        phase: 'ready',
        remaining,
        treeSize: 'adult',
        ...(treeProfile === undefined ? {} : { treeProfile }),
        kind:
            source === 'tree'
                ? 'wood'
                : source === 'stone'
                  ? 'stone'
                  : 'brushwood',
        locationId: 'map-2-2',
        position: { x: 184, y: 184 },
        bounds: { x: 160, y: 160, width: 48, height: 32 },
        matureBounds: { x: 160, y: 160, width: 48, height: 32 },
        ...(source === 'tree' || source === 'stone'
            ? { collisionBounds: { x: 160, y: 160, width: 48, height: 32 } }
            : {}),
    }
    const actor = new GameCharacter({
        id: 'worker',
        nickname: 'Worker',
        archetype: 'human',
        controllerKind: 'network_player',
        spawnPosition: { x: 184, y: 224 },
    })
    actor.equipment.weapon = createItemInstance(
        source === 'stone' ? 'pickaxe' : 'axe'
    )
    const navigation = new NavigationService({
        id: 'map-2-2',
        width: 40,
        height: 40,
        tileWidth: 16,
        tileHeight: 16,
        solid: Array<boolean>(1600).fill(false),
        plantable: Array<boolean>(1600).fill(true),
        solidLayerNames: [],
    })
    const service = new AdventureService({
        resourceNodes: [node],
        worldObjects: [],
        now: () => 0,
    })
    const world: ControlWorld = {
        getCharacter: () => undefined,
        navigationFor: () => navigation,
        adventureForWorkers: () => service,
        publishEvents: vi.fn(),
        requestAttack: vi.fn(),
    }
    service.update(0, () => navigation, [actor])
    const start = (
        action: CharacterAutoAction = { kind: 'gather', nodeId: node.id },
        now = 0
    ) => setCharacterControl(actor, { type: 'auto_action', action }, world, now)
    const tick = (now: number) => advanceCharacterControl(actor, world, now)
    const read = () =>
        service
            .resourceSnapshot(actor.locationId)
            .find((entry) => entry.id === node.id)
    return { actor, navigation, service, world, start, tick, read }
}
