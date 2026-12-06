import {
    type AdventureClientMessage,
    type AdventureRecipeId,
    type AdventureResourceNode,
    authoredPhrase,
    type FarmPlotSnapshot,
    type GameEventPayload,
    type GatherOperation,
    type Vector2,
    type WorldObjectBounds,
} from '@my-game-ratata/contracts'

import { craftAdventureRecipe } from './adventureCrafting'
import {
    adventureMaterialLabels,
    createAdventureResourceNodes,
} from './adventureResourceData'
import {
    bestResourceSnapshot,
    type ResourcePriority,
    type ResourceTieBreak,
    snapshotResources,
} from './adventureResourceSelection'
import { resetMartyrStreak } from './martyr'
export {
    adventureRecipes,
    createAdventureResourceNodes,
} from './adventureResourceData'

import { AdventureFarming } from './adventureFarming'
import type { PlayerAdventure } from './adventureState'
import type { GameCharacter } from './character'
import { loadHarvestSources } from './harvestData'
import { genericGatherNotice } from './harvestFeedback'
import { HarvestResources, type PlantInspection } from './harvestResources'
import {
    type GatherInspection,
    type HarvestDrops,
    inspectGather,
} from './harvestWork'
import { canGatherNode, gatherHerb, refreshHerbPlants } from './herbHarvest'
import { addInventoryItems, createItemInstance } from './inventory'
import { distance } from './math'
import type { NavigationService } from './navigation'
import { setAuthoredNotice, setNotice } from './notices'
import { canPerformSkillAction } from './skillProgression'
import { SlimeHerbs } from './slimeHerbs'

export const resourceInteractionRange = 48

export class AdventureResources {
    public readonly slimeHerbs: SlimeHerbs
    private readonly nodes: AdventureResourceNode[]
    public readonly farms: AdventureFarming
    private readonly harvesting: HarvestResources
    private readonly random: () => number

    public constructor(
        nodes?: AdventureResourceNode[],
        private readonly onCraft?: (
            actor: GameCharacter,
            recipeId: AdventureRecipeId,
            instanceId: string
        ) => void,
        drops?: HarvestDrops,
        farmRandom?: () => number,
        private readonly herbRegrowMs?: number,
        private readonly realNow = Date.now
    ) {
        this.nodes = structuredClone(
            nodes ?? [
                ...createAdventureResourceNodes(),
                ...loadHarvestSources(),
            ]
        )
        this.harvesting = new HarvestResources(this.nodes, drops)
        this.slimeHerbs = new SlimeHerbs(
            this.nodes,
            resourceInteractionRange,
            herbRegrowMs
        )
        this.random = drops?.random ?? Math.random
        this.farms = new AdventureFarming(undefined, farmRandom)
    }

    public update(
        now: number,
        navigationFor: (id: string) => NavigationService,
        characters: Iterable<GameCharacter>,
        occupants: (
            locationId: string
        ) => readonly WorldObjectBounds[] = () => []
    ): void {
        refreshHerbPlants(this.nodes, now)
        this.harvesting.update(now, navigationFor, characters, occupants)
    }

    public snapshot(locationId?: string, nodeId?: string) {
        return snapshotResources(this.nodes, locationId, nodeId)
    }

    public selectSnapshot(
        priority: ResourcePriority,
        tieBreak: ResourceTieBreak
    ): AdventureResourceNode | undefined {
        return bestResourceSnapshot(this.nodes, priority, tieBreak)
    }

    public snapshotFarms(locationId: string, now: number): FarmPlotSnapshot[] {
        return this.farms.snapshot(locationId, now)
    }

    public handle(
        actor: GameCharacter,
        state: PlayerAdventure,
        message: Extract<
            AdventureClientMessage,
            { type: 'gather' | 'craft' | 'farm_action' | 'plant_tree' }
        >,
        now: number,
        navigation?: NavigationService
    ): GameEventPayload[] {
        switch (message.type) {
            case 'gather':
                return this.gather(
                    actor,
                    state,
                    message.nodeId,
                    now,
                    navigation,
                    message.operation
                )
            case 'plant_tree':
                return this.harvesting.plant(
                    actor,
                    state,
                    message.position,
                    now,
                    navigation
                )
            case 'craft':
                return this.craft(actor, state, message.recipeId, now)
            case 'farm_action':
                return this.farms.act(actor, state, message, now, navigation)
        }
    }

    public gather(
        actor: GameCharacter,
        state: PlayerAdventure,
        nodeId: string,
        now: number,
        navigation?: NavigationService,
        operation: GatherOperation = 'harvest'
    ): GameEventPayload[] {
        const node = this.nodes.find((candidate) => candidate.id === nodeId)
        if (node?.source !== undefined) {
            return this.harvesting.gather(
                actor,
                state,
                node,
                now,
                navigation,
                operation
            )
        }

        if (node === undefined || operation !== 'harvest') {
            return []
        }
        if (!materialGatherReady(actor, state, node, now, navigation)) {
            return []
        }
        if (node.herbKind !== undefined) {
            return gatherHerb(
                actor,
                state,
                node,
                node.herbKind,
                now,
                this.random,
                this.herbRegrowMs
            )
        }
        const output = createItemInstance(node.kind, 1, this.realNow())
        if (!addInventoryItems(actor.inventory, [output])) {
            setAuthoredNotice(state, 'resource.noSpace')
            return []
        }
        resetMartyrStreak(actor)
        node.remaining -= 1
        state.gatherAllowedAt = now + 800
        const notice = genericGatherNotice(
            node.kind,
            adventureMaterialLabels[node.kind]
        )
        setNotice(state, notice.text, notice.textMessage)
        return []
    }

    public previewPlant(
        actor: GameCharacter,
        position: Vector2,
        navigation: NavigationService
    ): PlantInspection {
        return this.harvesting.previewPlant(actor, position, navigation)
    }

    public inspectGather(
        actor: GameCharacter,
        state: PlayerAdventure,
        nodeId: string,
        operation: GatherOperation,
        now: number,
        navigation: NavigationService
    ): GatherInspection {
        const node = this.nodes.find((candidate) => candidate.id === nodeId)
        if (node === undefined) {
            const notice = authoredPhrase('resource.sourceGone')
            return {
                status: 'stop',
                reason: notice.text,
                reasonMessage: notice.textMessage,
            }
        }
        if (node.source !== undefined) {
            return inspectGather(actor, state, node, operation, now, navigation)
        }
        if (
            operation !== 'harvest' ||
            !canGatherNode(node, now) ||
            actor.locationId !== node.locationId
        ) {
            return { status: 'stop' }
        }
        if (now < state.gatherAllowedAt) {
            return { status: 'cooldown' }
        }
        if (!canPerformSkillAction(actor, now)) {
            return { status: 'stop' }
        }
        if (!navigation.hasLineOfSight(actor.position, node.position)) {
            return { status: 'stop' }
        }
        if (
            distance(actor.position, node.position) <= resourceInteractionRange
        ) {
            return { status: 'ready' }
        }
        return navigation.findPathWorld(actor.position, node.position).length >
            0
            ? { status: 'range', target: node.position }
            : { status: 'stop' }
    }

    public craft(
        actor: GameCharacter,
        state: PlayerAdventure,
        recipeId: AdventureRecipeId,
        now = Date.now()
    ): GameEventPayload[] {
        return craftAdventureRecipe(
            actor,
            state,
            recipeId,
            now,
            this.realNow(),
            this.onCraft
        )
    }
}

function materialGatherReady(
    actor: GameCharacter,
    state: PlayerAdventure,
    node: AdventureResourceNode,
    now: number,
    navigation: NavigationService | undefined
): boolean {
    if (
        !canPerformSkillAction(actor, now) ||
        actor.locationId !== node.locationId ||
        distance(actor.position, node.position) > resourceInteractionRange ||
        (navigation !== undefined &&
            !navigation.hasLineOfSight(actor.position, node.position))
    ) {
        setAuthoredNotice(state, 'resource.nearby')
    } else if (!canGatherNode(node, now)) {
        setAuthoredNotice(
            state,
            node.herbKind === undefined
                ? 'resource.depleted'
                : 'resource.herbRegrowing'
        )
    } else if (now < state.gatherAllowedAt) {
        setAuthoredNotice(state, 'notice.waitToGather')
    } else {
        return true
    }
    return false
}

export function isResourceCommand(
    message: AdventureClientMessage
): message is Extract<
    AdventureClientMessage,
    { type: 'gather' | 'plant_tree' | 'farm_action' | 'craft' }
> {
    return (
        message.type === 'gather' ||
        message.type === 'plant_tree' ||
        message.type === 'farm_action' ||
        message.type === 'craft'
    )
}
