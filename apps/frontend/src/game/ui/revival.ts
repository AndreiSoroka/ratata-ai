import {
    type CharacterSnapshot,
    isPrayerAction,
    type PrayerActionId,
    prayerSchoolId,
    profileForPrayer,
    snapshotPrayerParameters,
} from '@my-game-ratata/contracts'

import { abilityName, tGame } from '@/shared/lib/i18n'

import { relation } from './combatTargeting'
import { interactionDistance } from './interactionTargets'
import { prayerUnavailable } from './prayerSelection'

export function canSelectFallen(target: CharacterSnapshot, player: CharacterSnapshot): boolean {
    return rescueSeconds(target) > 0 && relation(target, player) === 'friendly'
}

/** Snapshot time freezes with the world and never grants extra time on the client. */
export function rescueSeconds(target: CharacterSnapshot): number {
    if (
        target.alive ||
        target.life?.retired ||
        target.tags.includes('offline') ||
        target.relationship === 'hostile'
    )
        return 0
    return Math.ceil((target.life?.reviveMsLeft ?? 0) / 1000)
}

/** Last light reserves the first recipient for self-healing. Only Woven can mix in a rescue. */
function interactionPrayer(player: CharacterSnapshot, target: CharacterSnapshot): PrayerActionId {
    if (target.creatureType === 'undead') return 'pray_grave'
    if (
        player.abilities?.known.includes('pray_woven') &&
        lastLightBlocksRevival('pray', snapshotPrayerParameters(player, 'pray')) &&
        (snapshotPrayerParameters(player, 'pray_woven').targetLimit ?? 1) >= 2
    )
        return 'pray_woven'
    return 'pray'
}

/** Project the same life, range and cost checks for the HUD, interaction menu and manual prayer. */
export function revivalChoice(
    player: CharacterSnapshot,
    target: CharacterSnapshot,
    abilityId: PrayerActionId = interactionPrayer(player, target)
) {
    const parameters = snapshotPrayerParameters(player, abilityId)
    const { radius } = parameters.ashRevival ?? parameters
    const inReach = interactionDistance(player, target) <= radius
    const hint = revivalRefusal(player, target, abilityId, inReach, parameters)
    return {
        inReach,
        radius,
        action: {
            id: `revive:${abilityId}:${target.id}`,
            label:
                abilityId === 'pray_woven'
                    ? `${tGame('game.world.resurrect')} · ${abilityName(abilityId)}`
                    : tGame('game.world.resurrect'),
            disabled: hint !== undefined,
            hint,
            command: {
                type: 'use_ability',
                abilityId,
                intent: { mode: 'revive', targetId: target.id },
            } as const,
        },
    }
}

function revivalRefusal(
    player: CharacterSnapshot,
    target: CharacterSnapshot,
    abilityId: PrayerActionId,
    inReach: boolean,
    parameters: ReturnType<typeof snapshotPrayerParameters>
): string | undefined {
    if (!canSelectFallen(target, player)) return tGame('game.world.revivalEnded')
    const { durationMs } = parameters.ashRevival ?? parameters
    if ((target.life?.reviveMsLeft ?? 0) <= durationMs) return tGame('game.world.revivalTooLate')
    if (
        !profileForPrayer(abilityId).reviveTypes.includes(target.creatureType) ||
        (abilityId !== 'pray_grave' && player.faction !== target.faction)
    )
        return tGame('game.world.revivalSchool')
    const qualification = revivalQualification(player, abilityId)
    if (qualification) return qualification
    if (!inReach) return tGame('game.world.approachFallen')
    if (lastLightBlocksRevival(abilityId, parameters)) return tGame('game.world.revivalLastLight')
    return prayerUnavailable(player, abilityId, 'revive')
}

function revivalQualification(player: CharacterSnapshot, abilityId: PrayerActionId) {
    if (!player.abilities?.known.includes(abilityId))
        return tGame(
            player.abilities?.known.some(isPrayerAction)
                ? 'game.world.revivalSchool'
                : 'game.world.learnPrayerFirst'
        )
    const school = prayerSchoolId(abilityId)
    const unlocked =
        player.progression?.resurrectionSchools?.includes(school) ??
        (school === 'pray' && player.progression?.resurrectionUnlocked)
    if (!unlocked) return tGame('game.world.revivalMastery')
}

function lastLightBlocksRevival(
    abilityId: PrayerActionId,
    parameters: ReturnType<typeof snapshotPrayerParameters>
) {
    return (
        (parameters.cost?.healingManaFraction ?? 0) > 0 &&
        (abilityId === 'pray' || (parameters.targetLimit ?? 1) < 2)
    )
}
