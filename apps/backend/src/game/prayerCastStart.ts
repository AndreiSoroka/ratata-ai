import {
    ABILITY_DEFINITIONS,
    type GameEventPayload,
    isMotherPrayer,
    PRAYER_SCHOOL_DEFINITIONS,
    type PrayerActionId,
    type PrayerIntent,
    prayerManaCost,
    type PrayerParametersSnapshot,
    prayerSchoolId,
} from '@my-game-ratata/contracts'

import { type AbilityContext, authoredAbilityNotice } from './abilityContext'
import { knowsAbility, nextPrayerReceipt } from './abilityState'
import { planAshSecondaryHeal } from './ashPrayerTargets'
import type { GameCharacter } from './character'
import { canWalkDuringPrayer } from './combatMovement'
import { ashParameters } from './constellationModifiers'
import { hasStar } from './constellations'
import {
    motherPrayerAuraState,
    type MotherPrayerOptions,
    type MotherPrayerPlan,
    planMotherPrayer,
} from './motherPrayerPlan'
import { ensurePrayerAuraEnvironment } from './prayerAuras'
import { ashPrayerLacksHealth, validPrayerIntent } from './prayerContext'
import {
    prayerAvailableAt,
    prayerParameters,
    setPrayerAvailableAt,
} from './prayerParameters'
import { canPerformSkillAction } from './skillProgression'
import { revealOnNoise } from './stealth'
import { parkCart } from './worldCart'

export function canStartPrayer(
    actor: GameCharacter,
    now: number,
    action: PrayerActionId
): boolean {
    return (
        actor.abilities.casting === null &&
        knowsAbility(actor, action) &&
        canPerformSkillAction(actor, now) &&
        now >= prayerAvailableAt(actor, action)
    )
}

export function beginPrayerCast(
    actor: GameCharacter,
    intent: PrayerIntent,
    context: AbilityContext,
    abilityId: PrayerActionId = 'pray',
    options: MotherPrayerOptions = {}
): GameEventPayload[] {
    if (!canStartPrayer(actor, context.now, abilityId)) {
        return authoredAbilityNotice(actor, 'combat.prayerUnavailable')
    }
    ensurePrayerAuraEnvironment(actor, context)
    const plan = isMotherPrayer(abilityId)
        ? planMotherPrayer(actor, intent, context, abilityId, options)
        : undefined
    if (!validCastPlan(actor, intent, context, abilityId, plan)) {
        return authoredAbilityNotice(actor, 'combat.prayerInvalidPlan')
    }
    if (ashPrayerLacksHealth(actor, intent, context, abilityId)) {
        return authoredAbilityNotice(actor, 'combat.lowAshHealingHp')
    }
    const parameters = prayerParameters(
        actor,
        context.navigation.grid.tileWidth,
        abilityId,
        intent.mode
    )
    const durationMs = plan?.durationMs ?? parameters.durationMs
    const secondaryTargetId = planAshSecondaryHeal(
        actor,
        intent,
        context,
        abilityId,
        parameters.manaCost
    )
    revealOnNoise(actor, 'prayer')
    parkCart(actor)
    installCast(
        actor,
        intent,
        context.now,
        abilityId,
        parameters,
        plan,
        secondaryTargetId
    )
    if (plan !== undefined) {
        actor.spendMana(plan.manaCost, context.now)
    } else if (abilityId === 'pray_road') {
        actor.spendMana(prayerManaCost(intent.mode, abilityId), context.now)
        actor.movement.dashUntil = 0
    }
    actor.abilities.lastPrayerAbilityId = abilityId
    actor.lockAction(context.now, durationMs)
    if (!canWalkDuringPrayer(actor)) {
        actor.setAnimation('attack', context.now, durationMs)
    }
    return [
        {
            kind: 'cast',
            actorId: actor.id,
            abilityId,
            phase: 'started',
            ...prayerTarget(intent),
            expiresAt: context.now + durationMs,
            durationMs,
        },
    ]
}

function validCastPlan(
    actor: GameCharacter,
    intent: PrayerIntent,
    context: AbilityContext,
    action: PrayerActionId,
    plan: MotherPrayerPlan | undefined
): boolean {
    if (isMotherPrayer(action)) {
        return plan !== undefined
    }
    return (
        intent.mode !== 'devotion' &&
        intent.mode !== 'revive' &&
        validPrayerIntent(actor, intent, context, action) &&
        actor.mana >= prayerManaCost(intent.mode, action)
    )
}

function installCast(
    actor: GameCharacter,
    intent: PrayerIntent,
    now: number,
    abilityId: PrayerActionId,
    parameters: PrayerParametersSnapshot,
    plan: MotherPrayerPlan | undefined,
    secondaryTargetId?: string
): void {
    const walkWhileCasting = walkingChannel(actor, intent, abilityId)
    if (!walkWhileCasting) {
        actor.clearPath()
        actor.setMoveInput({ x: 0, y: 0 })
    }
    actor.abilities.casting = {
        mode: intent.mode === 'purify_grave' ? 'purify_grave' : 'prayer',
        abilityId,
        intent: structuredClone(intent),
        targetId: plan?.targets[0]?.id ?? intentTarget(actor, intent),
        receiptId: nextPrayerReceipt(actor),
        startedAt: now,
        completesAt: now + (plan?.durationMs ?? parameters.durationMs),
        patron: PRAYER_SCHOOL_DEFINITIONS[prayerSchoolId(abilityId)].deityId,
        origin: { ...actor.position },
        locationId: actor.locationId,
        hpAtStart: actor.hp,
        radius: parameters.radius,
        ...(secondaryTargetId === undefined
            ? {}
            : { ashSecondaryTargetId: secondaryTargetId }),
        ...(walkWhileCasting ? { walkWhileCasting } : {}),
        ...(parameters.energyRecoveryRadius === undefined
            ? {}
            : {
                  road: {
                      recoveryRadius: parameters.energyRecoveryRadius,
                      restoredTarget: false,
                      usefulRecovery: 0,
                      shoulder: hasStar(actor, 'prayer_road.shoulder'),
                      satietyProtection: parameters.satietyProtection,
                  },
              }),
        ...(plan === undefined
            ? {}
            : { plan, mother: motherPrayerAuraState(actor, plan) }),
    }
}

function walkingChannel(
    actor: GameCharacter,
    intent: PrayerIntent,
    abilityId: PrayerActionId
): boolean {
    return (
        (abilityId === 'pray_road' && hasStar(actor, 'prayer_road.walk')) ||
        (abilityId === 'pray_grave' &&
            intent.mode === 'restore' &&
            ashParameters(actor).healWalking)
    )
}

function intentTarget(actor: GameCharacter, intent: PrayerIntent): string {
    return intent.mode === 'purify_grave'
        ? intent.target.id
        : (intent.targetId ?? actor.id)
}

export function decorativePrayer(
    actor: GameCharacter,
    now: number,
    abilityId: PrayerActionId
): GameEventPayload[] {
    revealOnNoise(actor, 'prayer')
    parkCart(actor)
    setPrayerAvailableAt(
        actor,
        abilityId,
        now + ABILITY_DEFINITIONS[abilityId].cooldownMs
    )
    actor.abilities.lastPrayerAbilityId = abilityId
    actor.lockAction(now, 400)
    actor.setAnimation('idle', now, 400)
    return [
        {
            kind: 'cast',
            actorId: actor.id,
            abilityId,
            phase: 'completed',
            castMode: 'devotion',
        },
    ]
}

export function prayerTarget(intent: PrayerIntent) {
    return intent.mode === 'purify_grave'
        ? { target: intent.target }
        : intent.targetId === undefined
          ? {}
          : { targetId: intent.targetId }
}
