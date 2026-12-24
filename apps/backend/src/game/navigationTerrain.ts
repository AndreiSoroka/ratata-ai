import type { WorldObjectBounds } from '@my-game-ratata/contracts'

/** Placement includes visible objects that don't block a walking character. */
export class NavigationTerrain {
    private readonly groups = new Map<string, readonly WorldObjectBounds[]>()
    public revision = 0

    public replace(id: string, ...areas: WorldObjectBounds[]): void {
        if (areas.length === 0) {
            this.groups.delete(id)
        } else {
            this.groups.set(id, areas)
        }
        this.revision++
    }

    public *footprints(): Iterable<WorldObjectBounds> {
        for (const areas of this.groups.values()) {
            yield* areas
        }
    }
}
