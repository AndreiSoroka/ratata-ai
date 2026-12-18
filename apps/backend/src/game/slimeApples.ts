import {
    type AdventureResourceNode,
    type GameEventPayload,
    type Vector2,
    WILDERNESS_AGGRO_POLICY,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { satietyNeedsFood } from './characterHunger'
import { eatTreeApple } from './foodRecovery'
import { standingAppleTree, takeRipeApple } from './harvestLifecycle'
import { distance } from './math'
import type { NavigationService } from './navigation'
import { resourceApproach, resourceReachable } from './resourcePlacement'

export interface AppleMealTarget {
    kind: 'apple'
    id: string
    position: Vector2
    inReach: boolean
}

export class SlimeApples {
    private readonly trees = new Map<string, AdventureResourceNode[]>()
    private readonly byId = new Map<string, AdventureResourceNode>()
    public constructor(nodes: readonly AdventureResourceNode[]) {
        for (const node of nodes) {
            if (node.treeProfile !== 'apple') {
                continue
            }
            const local = this.trees.get(node.locationId) ?? []
            local.push(node)
            this.trees.set(node.locationId, local)
            this.byId.set(node.id, node)
        }
    }

    public list(
        actor: GameCharacter,
        navigation: NavigationService
    ): AppleMealTarget[] {
        if (!satietyNeedsFood(actor) || actor.soul.controlSource !== 'script') {
            return []
        }
        return (this.trees.get(actor.locationId) ?? []).flatMap(
            (node) => this.target(actor, node, navigation) ?? []
        )
    }

    public get(
        actor: GameCharacter,
        id: string,
        navigation: NavigationService
    ): AppleMealTarget | undefined {
        const node = this.byId.get(id)
        return node?.locationId === actor.locationId && satietyNeedsFood(actor)
            ? this.target(actor, node, navigation)
            : undefined
    }

    private target(
        actor: GameCharacter,
        node: AdventureResourceNode,
        navigation: NavigationService
    ): AppleMealTarget | undefined {
        if (
            !standingAppleTree(node) ||
            (node.appleHarvest?.quantity ?? 0) <= 0 ||
            node.bounds === undefined
        ) {
            return undefined
        }
        const range = WILDERNESS_AGGRO_POLICY.sightRadius
        if (
            distance(actor.position, node.position) >
            range + Math.max(node.bounds.width, node.bounds.height)
        ) {
            return undefined
        }
        if (resourceReachable(actor, node.bounds, navigation)) {
            return {
                id: node.id,
                kind: 'apple',
                position: node.position,
                inReach: true,
            }
        }
        const position = resourceApproach(actor, node.bounds, navigation, range)
        return position === undefined
            ? undefined
            : { id: node.id, kind: 'apple', position, inReach: false }
    }

    public eat(
        actor: GameCharacter,
        id: string,
        navigation: NavigationService,
        now: number
    ): GameEventPayload[] {
        const node = this.byId.get(id)
        if (
            actor.archetype !== 'slime' ||
            node === undefined ||
            this.get(actor, id, navigation)?.inReach !== true
        ) {
            return []
        }
        return eatTreeApple(actor, now, () => takeRipeApple(node, now))
    }
}
