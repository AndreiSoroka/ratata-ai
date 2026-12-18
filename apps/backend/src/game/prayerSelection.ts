import {
    chooseMotherPrayerPriority,
    isMotherPrayer,
    type PrayerActionId,
    type PrayerIntent,
    type PrayerParametersSnapshot,
    type PrayerPreview,
    prayerPreviewRefusal,
    type PrayerTargeting,
    type PrayerUnavailableKey,
} from '@my-game-ratata/contracts'

import type { AbilityContext } from './abilityContext'
import { knowsAbility } from './abilityState'
import { previewPrayerGiftCost } from './ashPrayerTargets'
import type { GameCharacter } from './character'
import { canUseCombat } from './combatPermission'
import { constellationModifiers } from './constellationModifiers'
import { canPurifyGrave } from './gravePrayer'
import {
    hasMotherPrayerAura,
    motherPrayerCandidates,
    planMotherPrayer,
} from './motherPrayerPlan'
import { resolveOtherPrayer } from './otherPrayerSelection'
import {
    ashPrayerLacksHealth,
    prayerHarmTargets,
    previewHarmTargets,
    validPrayerIntent,
} from './prayerContext'
import { prayerAvailableAt, prayerParameters } from './prayerParameters'
import { roadSongCanHelp } from './roadPrayerRecovery'
import { canPerformSkillAction } from './skillProgression'

export function resolvePriorityPrayer(
    actor: GameCharacter,
    context: AbilityContext,
    abilityId: PrayerActionId,
    targeting: PrayerTargeting,
    options: { automatic?: boolean } = {}
): PrayerIntent {
    const canHarm = canUseCombat(actor)
    const automatic = options.automatic === true
    if (isMotherPrayer(abilityId)) {
        return chooseMotherPrayerPriority(
            motherPrayerCandidates(actor, context, abilityId, true),
            targeting,
            { canHarm, automatic }
        )
    }
    if (automatic && abilityId === 'pray_road') {
        const parameters = prayerParameters(
            actor,
            context.navigation.grid.tileWidth,
            abilityId
        )
        if (
            parameters.satietyProtection === undefined &&
            !roadSongCanHelp(
                actor,
                context,
                parameters.energyRecoveryRadius ?? parameters.radius
            )
        ) {
            return { mode: 'devotion' }
        }
    }
    return resolveOtherPrayer(
        actor,
        context,
        abilityId,
        targeting.preferredTargetId,
        { canHarm, automatic }
    )
}

function graveIntent(id: string): PrayerIntent {
    return { mode: 'purify_grave', target: { kind: 'grave', id } }
}

export function resolvePrayerIntent(
    actor: GameCharacter,
    context: AbilityContext,
    selectedTargetId?: string,
    abilityId: PrayerActionId = 'pray'
): PrayerIntent {
    if (selectedTargetId !== undefined) {
        return (
            selectedPrayerIntent(
                actor,
                context,
                selectedTargetId,
                abilityId
            ) ?? { mode: 'devotion' }
        )
    }
    if (isMotherPrayer(abilityId)) {
        const target = motherPrayerCandidates(actor, context, abilityId)[0]
        return target === undefined
            ? { mode: 'devotion' }
            : target.kind === 'purify_grave'
              ? graveIntent(target.id)
              : { mode: target.kind, targetId: target.id }
    }
    return resolveOtherPrayer(actor, context, abilityId, undefined, {
        canHarm: true,
        automatic: false,
    })
}

export function previewPrayer(
    actor: GameCharacter,
    context: AbilityContext,
    selectedTargetId?: string,
    abilityId: PrayerActionId = 'pray'
): PrayerPreview {
    const intent = resolvePrayerIntent(
        actor,
        context,
        selectedTargetId,
        abilityId
    )
    const targets = previewHarmTargets(actor, context, intent, abilityId)
    const parameters = prayerParameters(
        actor,
        context.navigation.grid.tileWidth,
        abilityId,
        intent.mode
    )
    if (isMotherPrayer(abilityId)) {
        return previewMother(
            actor,
            context,
            intent,
            parameters,
            abilityId,
            selectedTargetId
        )
    }
    const cost = previewPrayerGiftCost(actor, intent, context, abilityId)
    return {
        abilityId,
        intent,
        ...cost,
        radius: parameters.radius,
        durationMs: intent.mode === 'devotion' ? 400 : parameters.durationMs,
        harmfulTargets: targets.length,
        includesSelf: targets.some((target) => target.id === actor.id),
        includesAllies: targets.some(
            (target) =>
                target.id !== actor.id && target.faction === actor.faction
        ),
        ...prayerPreviewRefusal(
            prayerUnavailable(actor, context.now, cost.manaCost, abilityId) ??
                (ashPrayerLacksHealth(actor, intent, context, abilityId)
                    ? 'prayer.preview.ashHealHp'
                    : null)
        ),
    }
}

function prayerUnavailable(
    actor: GameCharacter,
    now: number,
    manaCost: number,
    abilityId: PrayerActionId
): PrayerUnavailableKey | null {
    if (!knowsAbility(actor, abilityId)) {
        return 'prayer.preview.notLearned'
    }
    if (
        !canPerformSkillAction(actor, now) ||
        actor.abilities.casting !== null
    ) {
        return 'prayer.preview.cannotPray'
    }
    if (now < prayerAvailableAt(actor, abilityId)) {
        return 'prayer.preview.cooldown'
    }
    return actor.mana < manaCost ? 'prayer.preview.mana' : null
}

function selectedPrayerIntent(
    actor: GameCharacter,
    context: AbilityContext,
    targetId: string,
    abilityId: PrayerActionId
): PrayerIntent | undefined {
    if (isMotherPrayer(abilityId) && canPurifyGrave(actor, targetId, context)) {
        return graveIntent(targetId)
    }
    if (isMotherPrayer(abilityId)) {
        const target = motherPrayerCandidates(actor, context, abilityId).find(
            (candidate) =>
                candidate.id === targetId && candidate.kind !== 'purify_grave'
        )
        if (target !== undefined && target.kind !== 'purify_grave') {
            return { mode: target.kind, targetId }
        }
    }
    for (const mode of ['revive', 'restore'] as const) {
        const intent = { mode, targetId }
        if (validPrayerIntent(actor, intent, context, abilityId)) {
            return intent
        }
    }
    return prayerHarmTargets(actor, context, abilityId).some(
        (target) => target.id === targetId
    )
        ? { mode: 'harm', targetId }
        : undefined
}

function previewMother(
    actor: GameCharacter,
    context: AbilityContext,
    intent: PrayerIntent,
    parameters: PrayerParametersSnapshot,
    abilityId: PrayerActionId,
    selectedTargetId?: string
): PrayerPreview {
    const decorative = isDecorativePreview(actor, intent)
    const plan = planMotherPrayer(actor, intent, context, abilityId)
    const harmful =
        plan?.targets.filter((target) => target.kind === 'harm') ?? []
    return {
        abilityId,
        intent,
        manaCost: decorative ? 0 : (plan?.manaCost ?? parameters.manaCost),
        cost: { manaPerTarget: 5, ...parameters.cost },
        radius: parameters.radius,
        durationMs: decorative ? 400 : parameters.durationMs,
        targetCount: plan?.targets.length ?? 0,
        harmfulTargets: harmful.length,
        harmfulTargetIds: harmful.map((target) => target.id),
        includesSelf: harmful.some((target) => target.id === actor.id),
        includesAllies: harmful.some(
            (target) =>
                context.characters.find(
                    (character) => character.id === target.id
                )?.faction === actor.faction
        ),
        ...prayerPreviewRefusal(
            motherUnavailable(
                actor,
                context,
                abilityId,
                selectedTargetId,
                intent,
                decorative ? 0 : (plan?.manaCost ?? Number.POSITIVE_INFINITY)
            )
        ),
    }
}

function isDecorativePreview(
    actor: GameCharacter,
    intent: PrayerIntent
): boolean {
    return (
        intent.mode === 'devotion' &&
        !hasMotherPrayerAura(actor) &&
        !constellationModifiers(actor).prayerLastLight
    )
}
function motherUnavailable(
    actor: GameCharacter,
    context: AbilityContext,
    action: PrayerActionId,
    selected: string | undefined,
    intent: PrayerIntent,
    cost: number
): PrayerUnavailableKey | null {
    return selected !== undefined &&
        selected !== actor.id &&
        intent.mode === 'devotion'
        ? 'prayer.preview.targetUnavailable'
        : prayerUnavailable(actor, context.now, cost, action)
}
