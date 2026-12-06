import {
    type AbilityId,
    type CharacterAutoAction,
    type CharacterSnapshot,
    type EdibleItemId,
    gravePurifyCastMs,
    isEdibleItem,
    isPrayerAction,
    type PrayerPreview,
    ROAD_PRAYER_RULES,
    type WorldGraveSnapshot,
} from '@my-game-ratata/contracts'

import { characterName, tGame, tLocalized } from '@/shared/lib/i18n'

export type HotbarItemId = EdibleItemId | 'sapling'

export function isHotbarItem(value: unknown): value is HotbarItemId {
    return value === 'sapling' || isEdibleItem(value)
}

export type HotbarBinding =
    { kind: 'attack' } | { kind: 'ability'; id: AbilityId } | { kind: 'item'; id: HotbarItemId }
export function bindingMatchesAction(
    binding: HotbarBinding | null,
    action: CharacterAutoAction | undefined
): boolean {
    if (!binding || !action || binding.kind === 'item') return false
    if (binding.kind === 'attack') return action.kind === 'attack'
    return action.kind === 'prayer'
        ? isPrayerAction(binding.id) && binding.id === (action.abilityId ?? 'pray')
        : action.kind === 'ability' && binding.id === action.abilityId
}

export function prayerDescription(
    preview: PrayerPreview,
    characters: CharacterSnapshot[],
    player: CharacterSnapshot,
    grave?: WorldGraveSnapshot
): string {
    const refusal = prayerPreviewUnavailable(preview)
    if (refusal) return refusal
    const intent = preview.intent
    const cost = prayerPrice(preview)
    const channel = prayerChannelDescription(preview, player, grave)
    const collateral = collateralDescription(preview)
    if (channel !== undefined) return [channel, collateral].filter(Boolean).join(' · ')
    const gift = prayerGift(intent, characters, player)
    return [
        `${gift} · ${cost}`,
        preview.durationMs
            ? tGame('game.world.secondsValue', { seconds: preview.durationMs / 1000 })
            : '',
        preview.abilityId === 'pray_road'
            ? tGame('game.world.recoveryAura', {
                  multiplier: ROAD_PRAYER_RULES.energyRegenMultiplier,
              })
            : '',
        collateral,
    ]
        .filter(Boolean)
        .join(' · ')
}

export function prayerPreviewUnavailable(preview: PrayerPreview): string | undefined {
    return (
        tLocalized(preview.unavailableReasonMessage, preview.unavailableReason ?? '') || undefined
    )
}

function prayerChannelDescription(
    preview: PrayerPreview,
    player: CharacterSnapshot,
    grave?: WorldGraveSnapshot
): string | undefined {
    const mode = preview.intent?.mode
    const cost = prayerPrice(preview)
    if (mode === 'devotion')
        return preview.manaCost > 0
            ? tGame('game.world.prayerAuras', {
                  mana: preview.manaCost,
                  seconds: (preview.durationMs ?? 3000) / 1000,
              })
            : tGame('game.world.prayWithoutEffect', { mana: preview.manaCost })
    if (mode === 'purify_grave')
        return tGame('game.world.cleanseGrave', {
            cost,
            seconds: (preview.durationMs ?? gravePurifyCastMs(grave?.phase ?? 'active')) / 1000,
            cancel: player.abilities?.casting?.uninterruptible
                ? ''
                : tGame('game.world.interruptShortcut'),
        })
    return undefined
}

function prayerPrice(preview: PrayerPreview): string {
    if (preview.cost?.healingManaFraction)
        return tGame('game.world.mixedManaCost', {
            percent: Math.round(preview.cost.healingManaFraction * 100),
            mana: preview.cost.manaPerTarget,
        })
    const perTarget =
        preview.abilityId === 'pray_woven' ||
        (preview.abilityId === 'pray' && (preview.targetCount ?? 0) > 1)
    const mana = perTarget ? (preview.cost?.manaPerTarget ?? preview.manaCost) : preview.manaCost
    const cost = `${mana} MP${perTarget ? tGame('game.world.perTarget') : ''}`
    return preview.spendsCasterHp
        ? tGame('game.world.prayerHealthTransferCost', { mana: cost })
        : cost
}

function prayerGift(
    intent: PrayerPreview['intent'],
    characters: CharacterSnapshot[],
    player: CharacterSnapshot
): string {
    const target = characters.find((actor) => actor.id === intent?.targetId) ?? player
    const name = characterName(target.id, target.nickname)
    const verbs = {
        revive: tGame('game.world.resurrect'),
        harm: tGame('game.world.punishingWave'),
        ward: tGame('game.world.repelUndead'),
        restore: tGame('game.world.recoverResources'),
        devotion: tGame('game.world.pray'),
        purify_grave: tGame('game.world.cleanseGraveAction'),
    }
    const mode = intent?.mode ?? 'restore'
    const verb = verbs[mode]
    return mode === 'harm' || mode === 'ward' ? verb : `${verb} ${name}`
}

function collateralDescription(preview: PrayerPreview): string {
    return preview.harmfulTargets > 0
        ? [
              tGame('game.world.targetsInWave', { count: preview.harmfulTargets }),
              preview.includesAllies ? tGame('game.world.includingAllies') : '',
              preview.includesSelf ? tGame('game.world.includingYou') : '',
          ]
              .filter(Boolean)
              .join(', ')
        : ''
}
