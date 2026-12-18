import {
    type CharacterSnapshot,
    GRAVE_INTERACTION_RANGE,
    isMotherPrayer,
    type PrayerActionId,
    type PrayerPreview,
    previewPrayerFromSnapshots,
    snapshotPrayerParameters,
    type WorldChestSnapshot,
    type WorldGraveSnapshot,
    type WorldSnapshot,
} from '@my-game-ratata/contracts'

import { graveName } from '@/entities/graves'
import { tGame } from '@/shared/lib/i18n'

import { chestActions } from './chestActions'
import { interactionDistance } from './interactionTargets'
import type { InteractionTarget } from './nearbyInteractionActions'
import { prayerUnavailable } from './prayerSelection'

/** Explicit selection pins the grave even while the ordinary prayer preview changes. */
export function gravePrayerPreview(
    player: CharacterSnapshot,
    grave: WorldGraveSnapshot,
    canReach = true,
    characters: readonly CharacterSnapshot[] = [],
    canReachCharacter?: (target: CharacterSnapshot) => boolean,
    abilityId: PrayerActionId = 'pray'
): PrayerPreview {
    const parameters = snapshotPrayerParameters(player, abilityId)
    if (!isMotherPrayer(abilityId))
        return {
            abilityId,
            intent: null,
            manaCost: parameters.manaCost,
            radius: parameters.radius,
            durationMs: parameters.durationMs,
            harmfulTargets: 0,
            includesAllies: false,
            includesSelf: false,
            unavailableReason: tGame('game.world.prayerCannotCleanse'),
        }
    const wave = previewPrayerFromSnapshots(player, characters, grave.id, {
        abilityId,
        canReach: canReachCharacter,
        graves: [grave],
        canReachGrave: () => canReach,
    })
    return {
        abilityId,
        intent: { mode: 'purify_grave', target: { kind: 'grave', id: grave.id } },
        manaCost: parameters.manaCost,
        radius: snapshotPrayerParameters(player, 'pray').radius,
        durationMs: parameters.durationMs,
        targetCount: wave.targetCount,
        harmfulTargets: wave.harmfulTargets,
        harmfulTargetIds: wave.harmfulTargetIds,
        includesAllies: wave.includesAllies,
        includesSelf: wave.includesSelf,
        ...(parameters.cost === undefined ? {} : { cost: parameters.cost }),
        unavailableReason: purificationUnavailable(player, grave, canReach, abilityId),
    }
}

function purificationUnavailable(
    player: CharacterSnapshot,
    grave: WorldGraveSnapshot,
    canReach: boolean,
    abilityId: PrayerActionId = 'pray'
): string | null {
    if (grave.phase === 'purified') return tGame('game.world.alreadyCleansed')
    const requirement = purificationQualification(player)
    if (requirement) return requirement
    const availability = prayerUnavailable(player, abilityId, 'purify_grave')
    if (availability) return availability
    if (
        !canReach ||
        interactionDistance(player, grave) > snapshotPrayerParameters(player, 'pray').radius
    )
        return tGame('game.world.approachGrave')
    return null
}
function purificationQualification(player: CharacterSnapshot): string | null {
    if (!player.abilities?.known.includes('pray')) return tGame('game.world.learnPrayerFirst')
    return null
}

export function graveTargets(
    snapshot: WorldSnapshot,
    player: CharacterSnapshot
): (InteractionTarget & { range: number })[] {
    return (snapshot.graves ?? [])
        .filter(
            (grave) =>
                grave.phase !== 'purified' &&
                interactionDistance(player, grave) <=
                    snapshotPrayerParameters(player, 'pray').radius
        )
        .map((grave) => ({
            key: `grave:${grave.id}`,
            kind: 'object',
            name: graveName(grave),
            position: grave.position,
            bounds: { x: grave.position.x - 8, y: grave.position.y - 8, width: 16, height: 16 },
            range: snapshotPrayerParameters(player, 'pray').radius,
            actions: snapshot.chests
                .filter((chest) => corpseSharesGrave(chest, grave, player))
                .flatMap((chest) => chestActions({ ...snapshot, chests: [chest] }, player)),
        }))
}

/** One physical interaction surface, with each corpse retaining its own command identity. */
export function corpseSharesGrave(
    chest: WorldChestSnapshot,
    grave: WorldGraveSnapshot,
    player: CharacterSnapshot
): boolean {
    return (
        chest.kind === 'corpse' &&
        grave.phase !== 'purified' &&
        chest.position.x === grave.position.x &&
        chest.position.y === grave.position.y &&
        interactionDistance(player, grave) <= GRAVE_INTERACTION_RANGE
    )
}
