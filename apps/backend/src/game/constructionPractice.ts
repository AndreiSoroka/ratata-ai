import {
    ARTISAN_STARS,
    buildingThresholds,
    type ConstructionSnapshot,
    isStorageKind,
    planningThresholds,
    type PlotPiece,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { effectiveWorkEnergy } from './effectiveParameters'
import { canReceiveMastery } from './skillProgression'

type Practice = Pick<
    ConstructionSnapshot,
    'planning' | 'building' | 'plannerLevel' | 'builderLevel'
>
const practice = new WeakMap<GameCharacter, Practice>()
export function practiceFor(actor: GameCharacter): Practice {
    let result = practice.get(actor)
    if (result === undefined) {
        result = { planning: 0, building: 0, plannerLevel: 0, builderLevel: 0 }
        practice.set(actor, result)
    }
    return result
}
function credit(actor: GameCharacter, track: 'planner' | 'builder') {
    const data = practiceFor(actor)
    const count = track === 'planner' ? ++data.planning : ++data.building
    const thresholds =
        track === 'planner' ? planningThresholds : buildingThresholds
    const level = thresholds.filter((threshold) => count >= threshold).length
    if (track === 'planner') {
        data.plannerLevel = level
    } else {
        data.builderLevel = level
    }
    const stars = actor.progression.constellations.opened
    stars.add(ARTISAN_STARS.root)
    if (level > 0) {
        stars.add('artisan.' + track + '.' + String(level))
    }
}

function milestone(piece: PlotPiece) {
    if (piece.kind === 'roof' || piece.kind === 'farm') {
        return piece.kind
    }
    if (piece.kind === 'oven' || piece.kind === 'furnace') {
        return 'workshop'
    }
    if (piece.kind === 'chest' || isStorageKind(piece.kind)) {
        return 'storage'
    }
    return undefined
}

export function recordConstruction(
    actor: GameCharacter,
    planner: GameCharacter | undefined,
    receipts: Set<string>,
    piece: PlotPiece
) {
    const built = 'built:' + piece.id
    if (
        !receipts.has(built) &&
        piece.kind !== 'passage' &&
        canReceiveMastery(actor, undefined)
    ) {
        receipts.add(built)
        credit(actor, 'builder')
    }
    const event = milestone(piece)
    if (event !== undefined && planner !== undefined && !receipts.has(event)) {
        receipts.add(event)
        credit(planner, 'planner')
    }
}
export function operationCost(actor: GameCharacter) {
    const level = practiceFor(actor).builderLevel
    const duration = level >= 3 ? 1200 : level >= 1 ? 1600 : 2000
    const energy = effectiveWorkEnergy(
        actor,
        level >= 4 ? 2 : level >= 2 ? 3 : 4
    )
    return { duration, energy }
}
