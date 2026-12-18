import type {
    AdventureResourceNode,
    CharacterSnapshot,
    FarmPlotSnapshot,
    WorldSnapshot,
} from '@my-game-ratata/contracts'
import {
    APPLE_HARVEST,
    FARM_RESTORE_ENERGY,
    FARM_SOW_ENERGY,
    FARM_SOW_MS,
    FARM_SOW_SEEDS,
    HUNGRY_SATIETY,
    MAX_SATIETY,
    SLIME_FEEDING_RANGE,
} from '@my-game-ratata/contracts'

import { itemStackLabel } from '@/entities/items'
import { tGame } from '@/shared/lib/i18n'

import { interactionDistance, nearestByKind } from './interactionTargets'
import type { InteractionAction } from './nearbyInteractionActions'

const farmActionsByPhase = {
    overgrown: 'restore',
    bare: 'sow',
    growing: 'sow',
    ripe: 'harvest',
} as const

export function resourceActions(
    snapshot: WorldSnapshot,
    player: CharacterSnapshot
): InteractionAction[] {
    return nearestByKind(
        (snapshot.adventure?.resourceNodes ?? []).filter(
            (node) =>
                node.phase !== 'removed' &&
                node.phase !== 'depleted' &&
                (node.remaining > 0 || node.phase === 'stump' || node.phase === 'growing') &&
                interactionDistance(player, node) <= SLIME_FEEDING_RANGE
        ),
        (node) => `${node.herbKind ?? node.kind}:${node.phase ?? 'ready'}`,
        (node) => interactionDistance(player, node)
    ).flatMap((node) =>
        player.canStartSlimeMeal && node.kind === 'herbs'
            ? [
                  {
                      id: `slime-eat:${node.id}`,
                      label: tGame('game.world.eatWildHerb'),
                      command: slimeEatHerbCommand(node.id),
                  },
              ]
            : [
                  ...forestResourceActions(node, snapshot.serverTime),
                  ...appleTreeActions(node, player),
              ]
    )
}

export function slimeEatHerbCommand(targetId: string): InteractionAction['command'] {
    return { type: 'slime_eat', targetKind: 'herb', targetId }
}

export function pickApplesCommand(nodeId: string): InteractionAction['command'] {
    return { type: 'auto_action', action: { kind: 'gather', nodeId, operation: 'pick_apples' } }
}

function pickApplesAction(
    id: string,
    fruit: NonNullable<AdventureResourceNode['appleHarvest']>,
    now: number
): InteractionAction {
    const command = pickApplesCommand(id)
    if (fruit.quantity > 0)
        return {
            id: `pick-apples:${id}`,
            label: tGame('game.world.pickApples'),
            hint: tGame('game.world.pickApplesHint', {
                count: fruit.quantity,
                energy: APPLE_HARVEST.energy,
            }),
            command,
        }
    const seconds = Math.max(0, Math.ceil((fruit.readyAt - now) / 1000))
    const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
    return {
        id: `ripening:${id}`,
        label: tGame('game.world.applesRipening', { time }),
        disabled: true,
        command,
    }
}

export function forestResourceActions(
    node: AdventureResourceNode,
    now: number
): InteractionAction[] {
    const operation =
        node.phase === 'stump'
            ? 'clear_stump'
            : node.phase === 'growing'
              ? 'cut_sapling'
              : 'harvest'
    const command: InteractionAction['command'] = {
        type: 'auto_action',
        action: { kind: 'gather', nodeId: node.id, operation },
    }
    if (node.appleHarvest)
        return [
            pickApplesAction(node.id, node.appleHarvest, now),
            { id: `gather:${node.id}`, label: tGame('game.world.chopAppleTree'), command },
        ]
    if (node.phase === 'growing')
        return [
            {
                id: `growth:${node.id}`,
                label: tGame('game.world.treeGrowing', {
                    seconds: Math.max(0, Math.ceil(((node.readyAt ?? now) - now) / 1000)),
                }),
                disabled: true,
                command,
            },
            { id: `gather:${node.id}`, label: tGame('game.world.cutWithoutLoot'), command },
        ]
    if (node.kind === 'iron_ore')
        return [{ id: `gather:${node.id}`, label: tGame('game.world.mineIronOre'), command }]
    if (node.kind === 'herbs') {
        const herbLabels = {
            healing: tGame('game.world.gatherHealingHerb'),
            poisonous: tGame('game.world.gatherPoisonousHerb'),
            common: tGame('game.world.gatherCommonHerb'),
            magical: tGame('game.world.gatherMagicalHerb'),
        }
        const material =
            node.herbKind === undefined
                ? tGame('game.world.gatherHerbs')
                : herbLabels[node.herbKind]
        return [
            {
                id: `gather:${node.id}`,
                label: tGame('game.world.gatherMaterial', { material }),
                command,
            },
        ]
    }
    const labels = {
        fiber: tGame('game.world.gatherFiber'),
        scrap: tGame('game.world.gatherMetal'),
        wood: tGame('game.world.gatherTimber'),
        grain: tGame('game.world.gatherGrain'),
        stone: tGame('game.world.gatherStone'),
        sapling: tGame('game.world.gatherSapling'),
        brushwood: tGame('game.world.gatherBrushwood'),
    }
    return [
        {
            id: `gather:${node.id}`,
            label:
                node.phase === 'stump'
                    ? tGame('game.world.removeStump')
                    : tGame('game.world.gatherMaterial', { material: labels[node.kind] }),
            command,
        },
    ]
}
function appleTreeActions(
    node: AdventureResourceNode,
    player: CharacterSnapshot
): InteractionAction[] {
    if (
        node.treeProfile !== 'apple' ||
        node.treeLog !== undefined ||
        node.phase !== 'ready' ||
        (node.appleHarvest?.quantity ?? 0) <= 0
    )
        return []
    const actions: InteractionAction[] = [
        {
            id: `shake:${node.id}`,
            label: tGame('game.world.shakeAppleTree'),
            command: {
                type: 'auto_action',
                action: { kind: 'gather', nodeId: node.id, operation: 'shake_apple_tree' },
            },
        },
    ]
    if (player.canStartSlimeMeal && (player.resources.satiety ?? MAX_SATIETY) <= HUNGRY_SATIETY)
        actions.push({
            id: `slime-eat:${node.id}`,
            label: tGame('game.world.eatTreeApple'),
            command: { type: 'slime_eat', targetKind: 'apple', targetId: node.id },
        })
    return actions
}
export function pickupActions(
    snapshot: WorldSnapshot,
    player: CharacterSnapshot
): InteractionAction[] {
    const item = [...snapshot.items]
        .sort((a, b) => interactionDistance(player, a) - interactionDistance(player, b))
        .find((item) => interactionDistance(player, item) <= 24)
    return item
        ? [
              {
                  id: `pickup:${item.id}`,
                  label: tGame('game.world.pickUp', { item: itemStackLabel(item) }),
                  command: { type: 'pickup_item', worldItemId: item.id },
              },
          ]
        : []
}
export function farmAction(
    plot: FarmPlotSnapshot,
    player: CharacterSnapshot,
    now: number
): InteractionAction {
    const action = farmActionsByPhase[plot.phase]
    const base: Pick<InteractionAction, 'id' | 'command'> = {
        id: `farm:${plot.id}:${action}`,
        command: { type: 'farm_action', plotId: plot.id, action },
    }
    if (action === 'restore') return restoreFarmBedAction(base, player)
    if (action === 'harvest')
        return { ...base, label: tGame('game.world.harvestWheat'), disabled: false }
    if (plot.phase === 'growing' || plot.sowingUntil !== undefined) {
        const deadline = plot.sowingUntil ?? plot.readyAt
        return {
            ...base,
            label: tGame(
                plot.sowingUntil === undefined
                    ? 'game.world.wheatGrowing'
                    : 'game.world.wheatSowing',
                { seconds: Math.max(0, Math.ceil((deadline - now) / 1000)) }
            ),
            disabled: true,
        }
    }
    const seeds = player.inventory.reduce(
        (total, item) => total + (item.itemId === 'wheat_seed' ? (item.quantity ?? 1) : 0),
        0
    )
    const unavailable = sowUnavailable(player, seeds)
    return {
        ...base,
        label: tGame('game.world.sowCost', {
            required: FARM_SOW_SEEDS,
            energy: player.resourceChecks?.sowEnergyCost ?? FARM_SOW_ENERGY,
            seconds: (player.resourceChecks?.sowDurationMs ?? FARM_SOW_MS) / 1000,
            seeds,
            unavailable: unavailable === undefined ? '' : ` · ${unavailable}`,
        }),
        disabled: unavailable !== undefined,
    }
}

function restoreFarmBedAction(
    base: Pick<InteractionAction, 'id' | 'command'>,
    player: CharacterSnapshot
): InteractionAction {
    const check = player.resourceChecks?.farmRestore
    const reason =
        check === 'energy' ? tGame('game.world.notEnoughEnergy') : tGame('game.world.energyUnknown')
    return {
        ...base,
        label: tGame('game.world.restoreFarmBed', {
            energy: FARM_RESTORE_ENERGY,
            unavailable: check === 'ready' ? '' : ` · ${reason}`,
        }),
        disabled: check !== 'ready',
    }
}

function sowUnavailable(player: CharacterSnapshot, seeds: number): string | undefined {
    if (seeds < FARM_SOW_SEEDS) return tGame('game.world.noSeeds')
    if (player.resourceChecks?.sow === 'energy') return tGame('game.world.notEnoughEnergy')
    return player.resourceChecks?.sow === 'ready' ? undefined : tGame('game.world.energyUnknown')
}
