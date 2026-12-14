import {
    ABANDONED_FARM_PLOTS,
    type CharacterSnapshot,
    FARM_PLOTS,
    type Vector2,
    type WorldObjectBounds,
    type WorldSnapshot,
} from '@my-game-ratata/contracts'

import { containerLabel } from '@/entities/items'
import type { ScenarioVisibleTarget } from '@/entities/scenarios'
import { herbItemForNode } from '@/game/assets/herbAppearance'
import { relation } from '@/game/ui/combatTargeting'
import { characterName, itemName, tGame } from '@/shared/lib/i18n'

const scenarioFarmPlotIds = new Set([...FARM_PLOTS, ...ABANDONED_FARM_PLOTS].map(({ id }) => id))

export function scenarioVisibleTargets(
    snapshot: WorldSnapshot,
    player: CharacterSnapshot,
    characters: readonly CharacterSnapshot[],
    visible: (position: Vector2, bounds?: WorldObjectBounds) => boolean
): ScenarioVisibleTarget[] {
    const result: ScenarioVisibleTarget[] = []
    const locationId = snapshot.location?.id
    result.push(...resourceTargets(snapshot, visible))
    result.push(...enemyTargets(characters, player, visible, locationId))
    result.push(...containerTargets(snapshot, visible))
    for (const item of snapshot.items) {
        if (visible(item.position))
            result.push({
                kind: 'item',
                id: item.id,
                label: itemName(item.itemId),
                locationId,
            })
    }
    for (const plot of snapshot.adventure?.farmPlots ?? []) {
        if (
            plot.phase !== 'overgrown' &&
            scenarioFarmPlotIds.has(plot.id) &&
            visible(plot.position)
        )
            result.push({
                kind: 'grain',
                id: plot.id,
                label: tGame('game.automation.farmPlot'),
                locationId,
            })
    }
    return result
}
function containerTargets(
    snapshot: WorldSnapshot,
    visible: (position: Vector2, bounds?: WorldObjectBounds) => boolean
): ScenarioVisibleTarget[] {
    const result: ScenarioVisibleTarget[] = []
    const locationId = snapshot.location?.id
    for (const chest of snapshot.chests) {
        if (chest.mealOnly) continue
        if (chest.kind === 'cart') {
            if (visible(chest.position, chest.bounds)) {
                result.push({
                    kind: 'cart',
                    id: chest.id,
                    label: `${containerLabel(chest)} · ${Math.round(chest.position.x)}, ${Math.round(chest.position.y)}`,
                })
            }
            continue
        }
        if (visible(chest.position))
            result.push({
                kind: 'chest',
                id: chest.id,
                label: containerLabel(chest),
                locationId,
            })
    }
    return result
}
function resourceTargets(
    snapshot: WorldSnapshot,
    visible: (position: Vector2, bounds?: WorldObjectBounds) => boolean
): ScenarioVisibleTarget[] {
    const result: ScenarioVisibleTarget[] = []
    for (const node of snapshot.adventure?.resourceNodes ?? []) {
        if (node.kind === 'sapling' || node.remaining <= 0 || !visible(node.position, node.bounds))
            continue
        result.push({
            kind: node.kind === 'wood' ? 'tree' : node.kind,
            id: node.id,
            label: `${itemName(node.kind === 'herbs' ? herbItemForNode(node) : node.kind)} · ${Math.round(node.position.x)}, ${Math.round(node.position.y)}`,
            locationId: snapshot.location?.id,
        })
    }
    return result
}
function enemyTargets(
    characters: readonly CharacterSnapshot[],
    player: CharacterSnapshot,
    visible: (position: Vector2) => boolean,
    locationId: string | undefined
): ScenarioVisibleTarget[] {
    const result: ScenarioVisibleTarget[] = []
    for (const actor of characters) {
        if (actor.alive && relation(actor, player) === 'hostile' && visible(actor.position))
            result.push({
                kind: 'enemy',
                id: actor.id,
                label: characterName(actor.id, actor.nickname),
                locationId,
            })
    }
    return result
}
