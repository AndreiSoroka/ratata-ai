import type { DungeonRevealSnapshot, Vector2 } from '@my-game-ratata/contracts'

import { dungeonDraftLevel } from './dungeonDraft'
import type { DungeonSecretDefinition } from './dungeonSecretData'
import { createItemInstance } from './inventory'
import type { NavigationService } from './navigation'
import type { WorldInventory } from './worldInventory'

export class DungeonSecrets {
    private opened: DungeonRevealSnapshot[] = []
    public spawnGuards?: (
        secretId: string,
        positions: readonly Vector2[]
    ) => void

    public constructor(
        private readonly definitions: readonly DungeonSecretDefinition[],
        private readonly navigation: NavigationService,
        private readonly inventory: WorldInventory,
        private readonly realNow = Date.now
    ) {}

    public get closedWall(): DungeonSecretDefinition | undefined {
        return this.definitions[this.opened.length]
    }

    public get snapshot(): DungeonRevealSnapshot[] {
        return this.opened
    }

    public draftAt(position: Vector2): number {
        const wall = this.closedWall
        if (wall === undefined) {
            return 0
        }

        const { grid } = this.navigation
        const { tileWidth, tileHeight } = grid
        const tile = this.navigation.worldToTile(wall.position)
        // Generated secret passages open to the south. The draft leaves the
        // exposed face, so it can spread sideways along the room's upper wall.
        const left = tile.x * tileWidth
        const mouth = {
            x: Math.max(
                left + 0.5,
                Math.min(position.x, left + tileWidth - 0.5)
            ),
            y: (tile.y + 1) * tileHeight,
        }
        return position.y < mouth.y
            ? 0
            : dungeonDraftLevel(grid, position, mouth)
    }

    public damage(id: string, amount: number): boolean {
        const secret = this.closedWall
        if (secret?.id !== id || !Number.isFinite(amount) || amount <= 0) {
            return false
        }
        const { cells, reward } = secret
        this.navigation.applyDungeonReveal(cells)
        this.opened = [...this.opened, { id, cells }]
        if (reward !== undefined) {
            const { x, y, items } = reward.chest
            const realNow = this.realNow()
            this.inventory.containers.register({
                id: `${id}:chest`,
                position: { x, y },
                opened: false,
                contents: items.map(({ itemId, quantity }) =>
                    createItemInstance(itemId, quantity, realNow)
                ),
            })
            this.spawnGuards?.(id, reward.guards)
        }
        return true
    }
}
