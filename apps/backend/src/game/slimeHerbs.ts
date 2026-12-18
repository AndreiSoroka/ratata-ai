import type { AdventureResourceNode, HerbKind } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { canGatherNode, depleteHerb } from './herbHarvest'
import { distance } from './math'
import type { NavigationService } from './navigation'
import { SlimeApples } from './slimeApples'

type WildHerb = AdventureResourceNode & { herbKind: HerbKind }

export class SlimeHerbs {
    private readonly byLocation = new Map<string, WildHerb[]>()
    private readonly byId = new Map<string, WildHerb>()

    public constructor(
        nodes: readonly AdventureResourceNode[],
        private readonly reach: number,
        private readonly regrowMs?: number
    ) {
        for (const node of nodes) {
            if (isWildHerb(node)) {
                const inLocation = this.byLocation.get(node.locationId) ?? []
                inLocation.push(node)
                this.byLocation.set(node.locationId, inLocation)
                this.byId.set(node.id, node)
            }
        }
    }

    public list(locationId: string, now: number): readonly WildHerb[] {
        return (this.byLocation.get(locationId) ?? []).filter((node) =>
            canGatherNode(node, now)
        )
    }

    public get(
        locationId: string,
        id: string,
        now: number
    ): WildHerb | undefined {
        const node = this.byId.get(id)
        return node?.locationId === locationId && canGatherNode(node, now)
            ? node
            : undefined
    }

    public eat(
        actor: GameCharacter,
        id: string,
        navigation: NavigationService,
        now: number
    ): HerbKind | undefined {
        const node = this.get(actor.locationId, id, now)
        if (
            actor.archetype !== 'slime' ||
            !actor.alive ||
            node === undefined ||
            distance(actor.position, node.position) > this.reach ||
            !navigation.hasLineOfSight(actor.position, node.position)
        ) {
            return undefined
        }
        depleteHerb(node, now, this.regrowMs)
        return node.herbKind
    }
}

function isWildHerb(node: AdventureResourceNode): node is WildHerb {
    return node.herbKind !== undefined
}

export function createSlimeForage(
    nodes: readonly AdventureResourceNode[],
    reach: number,
    herbRegrowMs?: number
) {
    return {
        herbs: new SlimeHerbs(nodes, reach, herbRegrowMs),
        apples: new SlimeApples(nodes),
    }
}
