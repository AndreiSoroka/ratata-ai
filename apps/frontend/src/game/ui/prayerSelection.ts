import {
    type CharacterSnapshot,
    isPrayerAction,
    type PrayerActionId,
} from '@my-game-ratata/contracts'

import { tGame } from '@/shared/lib/i18n'

export function prayerUnavailable(
    player: CharacterSnapshot,
    abilityId: PrayerActionId,
    mode: 'revive' | 'purify_grave'
): string | undefined {
    if (!player.alive || player.cooldowns.stunMsLeft > 0 || player.abilities?.casting)
        return tGame('game.world.cannotPray')
    if ((player.abilities?.cooldowns[abilityId] ?? 0) > 0) return tGame('game.world.prayerCooldown')
    if (player.resourceChecks?.prayers[abilityId]?.[mode] !== 'ready')
        return tGame('game.world.prayerNotEnoughMana')
}

/** Presentation follows an accepted school; changing affiliation never changes a spell. */
export function preferredPrayer(
    player: CharacterSnapshot,
    candidates?: readonly PrayerActionId[]
): PrayerActionId | undefined {
    const known = player.abilities?.known.filter(isPrayerAction) ?? []
    const available = candidates ? known.filter((id) => candidates.includes(id)) : known
    const casting = player.abilities?.casting?.abilityId
    const action = player.control?.action
    const automatic = action?.kind === 'prayer' ? (action.abilityId ?? 'pray') : undefined
    return [casting, automatic, player.abilities?.lastPrayerAbilityId, 'pray', ...available].find(
        (id): id is PrayerActionId => isPrayerAction(id) && available.includes(id)
    )
}
