import {
    ASH_RULES,
    type GameEventPayload,
    isMotherPrayer,
    type PrayerActionId,
    type PrayerIntent,
    prayerManaCost,
} from '@my-game-ratata/contracts'

import { type AbilityContext, authoredAbilityNotice } from './abilityContext'
import { secondaryAshPrayerTarget } from './ashPrayerTargets'
import type { GameCharacter } from './character'
import { beginRevive } from './characterLife'
import { constellationModifiers } from './constellationModifiers'
import { resolveMiracle } from './deities'
import { wearPrayerAmulet } from './itemDurability'
import {
    advanceMotherPrayerTicks,
    completeMotherPrayer,
} from './motherPrayerEffects'
import {
    hasMotherPrayerAura,
    type MotherPrayerOptions,
} from './motherPrayerPlan'
import {
    ensurePrayerAuraEnvironment,
    hasPrayerAdvantage,
    prayerCheckSample,
} from './prayerAuras'
import { cancelPrayerCast, releasePrayerCast } from './prayerCancellation'
import {
    beginPrayerCast,
    canStartPrayer,
    decorativePrayer,
    prayerTarget,
} from './prayerCastStart'
import {
    type ActivePrayerCast,
    prayerChannelValid,
} from './prayerChannelValidation'
import { resolvePrayerIntent, validPrayerIntent } from './prayerContext'
import { completePrayer } from './prayerEffects'
import { prayerParameters, setPrayerAvailableAt } from './prayerParameters'
export { beginPrayerCast } from './prayerCastStart'
export { validatePrayerChannel } from './prayerChannelValidation'

export function pray(
    actor: GameCharacter,
    now: number,
    random?: () => number,
    context?: AbilityContext,
    pinnedIntent?: PrayerIntent,
    abilityId: PrayerActionId = 'pray',
    options: MotherPrayerOptions = {}
): GameEventPayload[] {
    if (context === undefined) {
        return authoredAbilityNotice(actor, 'combat.choosePrayerTarget')
    }
    const actualContext = {
        ...context,
        now,
        ...(random !== undefined ? { random } : {}),
    }
    ensurePrayerAuraEnvironment(actor, actualContext)
    const intent =
        pinnedIntent ??
        resolvePrayerIntent(actor, actualContext, undefined, abilityId)
    if (!canStartPrayer(actor, now, abilityId)) {
        return authoredAbilityNotice(actor, 'combat.prayerCannotStart')
    }
    if (isMotherPrayer(abilityId)) {
        return startMotherPrayer(
            actor,
            intent,
            actualContext,
            abilityId,
            options
        )
    }
    return startOtherPrayer(actor, intent, actualContext, abilityId)
}

function startMotherPrayer(
    actor: GameCharacter,
    intent: PrayerIntent,
    context: AbilityContext,
    abilityId: PrayerActionId,
    options: MotherPrayerOptions
): GameEventPayload[] {
    const cosmetic =
        intent.mode === 'devotion' &&
        !hasMotherPrayerAura(actor) &&
        !constellationModifiers(actor).prayerLastLight
    return cosmetic
        ? decorativePrayer(actor, context.now, abilityId)
        : beginPrayerCast(actor, intent, context, abilityId, options)
}

function startOtherPrayer(
    actor: GameCharacter,
    intent: PrayerIntent,
    context: AbilityContext,
    abilityId: PrayerActionId
): GameEventPayload[] {
    if (!validPrayerIntent(actor, intent, context, abilityId)) {
        return authoredAbilityNotice(actor, 'combat.prayerIntentUnavailable')
    }
    if (actor.mana < prayerManaCost(intent.mode, abilityId)) {
        return authoredAbilityNotice(actor, 'combat.lowPrayerMana')
    }
    if (intent.mode === 'revive') {
        return startOtherRevival(actor, intent.targetId, context, abilityId)
    }
    return intent.mode === 'devotion'
        ? decorativePrayer(actor, context.now, abilityId)
        : beginPrayerCast(actor, intent, context, abilityId)
}

function startOtherRevival(
    actor: GameCharacter,
    targetId: string | undefined,
    context: AbilityContext,
    abilityId: PrayerActionId
): GameEventPayload[] {
    const target = context.characters.find(
        (candidate) => candidate.id === targetId
    )
    if (
        target === undefined ||
        !beginRevive(actor, target, context.now, context, abilityId)
    ) {
        return authoredAbilityNotice(actor, 'combat.revivalUnavailable')
    }
    return [
        {
            kind: 'cast',
            actorId: actor.id,
            targetId: target.id,
            abilityId,
            statusId: 'reviving',
            phase: 'started',
            expiresAt:
                context.now +
                prayerParameters(
                    actor,
                    context.navigation.grid.tileWidth,
                    abilityId,
                    'revive'
                ).durationMs,
        },
    ]
}

export function advancePrayerCast(
    actor: GameCharacter,
    now: number,
    context?: AbilityContext,
    random?: () => number
): GameEventPayload[] {
    const cast = actor.abilities.casting
    if (cast?.mode !== 'prayer' && cast?.mode !== 'purify_grave') {
        return []
    }
    if (context === undefined) {
        return cancelPrayerCast(actor, now)
    }
    const actualContext = {
        ...context,
        now,
        ...(random !== undefined ? { random } : {}),
    }
    if (!prayerChannelValid(actor, cast, actualContext)) {
        return cancelPrayerCast(actor, now)
    }
    const ticks = advanceMotherPrayerTicks(actor, cast, actualContext)
    if (now < cast.completesAt) {
        return ticks
    }
    return [
        ...ticks,
        ...(cast.plan === undefined
            ? finishOtherPrayer(actor, cast, actualContext)
            : finishMotherPrayer(actor, cast, actualContext)),
    ]
}

function finishMotherPrayer(
    actor: GameCharacter,
    cast: ActivePrayerCast,
    context: AbilityContext
): GameEventPayload[] {
    const plan = cast.plan
    if (plan === undefined) {
        return []
    }
    plan.resolving = true
    try {
        const events = completeMotherPrayer(actor, cast, context)
        actor.abilities.prayerAurasSuppressed = false
        setPrayerAvailableAt(
            actor,
            cast.abilityId,
            context.now + (plan.lastLight ? 10000 : 0)
        )
        return [
            {
                kind: 'cast',
                actorId: actor.id,
                abilityId: cast.abilityId,
                phase: 'completed',
                ...prayerTarget(cast.intent),
            },
            ...events,
            ...wearPrayerAmulet(actor, cast.abilityId, context.now),
        ]
    } finally {
        releasePrayerCast(actor, context.now)
    }
}

function finishOtherPrayer(
    actor: GameCharacter,
    cast: ActivePrayerCast,
    context: AbilityContext
): GameEventPayload[] {
    const baseCost =
        cast.road === undefined
            ? prayerManaCost(cast.intent.mode, cast.abilityId)
            : 0
    const secondaryTargetId =
        cast.ashSecondaryTargetId !== undefined &&
        actor.mana >= baseCost + ASH_RULES.extraHealMana
            ? secondaryAshPrayerTarget(
                  actor,
                  cast.intent,
                  context,
                  cast.ashSecondaryTargetId
              )?.id
            : undefined
    const cost =
        baseCost +
        (secondaryTargetId === undefined ? 0 : ASH_RULES.extraHealMana)
    if (actor.mana < cost) {
        return cancelPrayerCast(actor, context.now)
    }
    const random = context.random ?? Math.random
    const advantage = hasPrayerAdvantage(actor, context.now)
    const roll = prayerCheckSample(random, advantage)
    releasePrayerCast(actor, context.now)
    actor.spendMana(cost, context.now)
    setPrayerAvailableAt(
        actor,
        cast.abilityId,
        context.now +
            (cast.abilityId === 'pray_grave' && cast.intent.mode === 'harm'
                ? ASH_RULES.brandCooldownMs
                : 0)
    )
    const outcome = resolveMiracle(actor, context.now, () => roll, cast.patron)
    return [
        {
            kind: 'cast',
            actorId: actor.id,
            abilityId: cast.abilityId,
            phase: 'completed',
            ...prayerTarget(cast.intent),
        },
        ...completePrayer(
            actor,
            cast.intent,
            { ...context, random: () => prayerCheckSample(random, advantage) },
            roll,
            outcome.quality,
            cast.receiptId,
            cast.abilityId,
            cast.road,
            secondaryTargetId
        ),
        ...wearPrayerAmulet(actor, cast.abilityId, context.now),
    ]
}
