import {
    type AbilityClientMessage,
    type GameEventPayload,
    type MotherPrayerActionId,
    type PrayerActionId,
    type PrayerIntent,
    prayerManaCost,
} from '@my-game-ratata/contracts'

import type { AbilityContext } from './abilityContext'
import { knowsAbility } from './abilityState'
import type { GameCharacter } from './character'
import { constellationModifiers } from './constellationModifiers'
import { canTargetByFaction } from './factions'
import { planMotherPrayer } from './motherPrayerPlan'
import {
    type MotherPrayerTarget,
    selectMotherPrayerTargets,
} from './motherPrayerTargets'
import { pray } from './prayer'
import { canStartPrayer } from './prayerCastStart'
import { prayerParameters } from './prayerParameters'
import { resolvePriorityPrayer } from './prayerSelection'
import { roadSongCanHelp } from './roadPrayerRecovery'

const unfocused = { mode: 'triage' } as const

interface SupportPrayer {
    abilityId: PrayerActionId
    intent: PrayerIntent
    ready: boolean
}

/** Choose one useful prayer; shared ability rules start and finish its cast. */
export function supportPrayerDecision(
    actor: GameCharacter,
    context: AbilityContext,
    requestAbility?: (
        actor: GameCharacter,
        message: AbilityClientMessage,
        now: number
    ) => GameEventPayload[]
): GameEventPayload[] {
    if (actor.abilities.casting !== null) {
        return []
    }
    const health = [
        healthPrayer(actor, context, 'pray_woven'),
        healthPrayer(actor, context, 'pray'),
    ].filter((choice) => choice !== undefined)
    const choice =
        health.find(({ ready, intent }) => ready && intent.mode === 'revive') ??
        health.find(({ ready }) => ready) ??
        (health.length === 0 ? roadPrayer(actor, context) : undefined)
    if (choice === undefined) {
        return []
    }
    const { abilityId, intent } = choice
    return requestAbility === undefined
        ? pray(actor, context.now, context.random, context, intent, abilityId)
        : requestAbility(
              actor,
              { type: 'use_ability', abilityId, intent },
              context.now
          )
}

function healthPrayer(
    actor: GameCharacter,
    context: AbilityContext,
    abilityId: MotherPrayerActionId
): SupportPrayer | undefined {
    if (!knowsAbility(actor, abilityId)) {
        return undefined
    }
    const intent = resolvePriorityPrayer(actor, context, abilityId, unfocused, {
        automatic: true,
    })
    if (intent.mode !== 'restore' && intent.mode !== 'revive') {
        return undefined
    }
    const plan = planMotherPrayer(actor, intent, context, abilityId)
    if (plan !== undefined) {
        return harmsAlly(actor, context, plan.targets)
            ? undefined
            : {
                  abilityId,
                  intent,
                  ready: canStartPrayer(actor, context.now, abilityId),
              }
    }
    const lastLight = constellationModifiers(actor).prayerLastLight
    return selectMotherPrayerTargets(
        actor,
        intent,
        context,
        abilityId,
        lastLight,
        {}
    ) === undefined
        ? undefined
        : { abilityId, intent, ready: false }
}

export function harmsAlly(
    actor: GameCharacter,
    context: AbilityContext,
    targets: readonly MotherPrayerTarget[]
): boolean {
    return targets.some(
        ({ id, kind }) =>
            kind === 'harm' &&
            (id === actor.id ||
                context.characters.some(
                    (target) =>
                        target.id === id &&
                        (target.faction === actor.faction ||
                            !canTargetByFaction(actor, target, context.now))
                ))
    )
}

export function roadPrayer(
    actor: GameCharacter,
    context: AbilityContext
): SupportPrayer | undefined {
    const abilityId = 'pray_road'
    if (
        !canStartPrayer(actor, context.now, abilityId) ||
        actor.mana < prayerManaCost('restore', abilityId)
    ) {
        return undefined
    }
    const { radius, energyRecoveryRadius } = prayerParameters(
        actor,
        context.navigation.grid.tileWidth,
        abilityId
    )
    if (
        !roadSongCanHelp(actor, context, energyRecoveryRadius ?? radius, {
            includeCaster: false,
        })
    ) {
        return undefined
    }
    const intent = resolvePriorityPrayer(actor, context, abilityId, unfocused)
    return intent.mode === 'restore'
        ? { abilityId, intent, ready: true }
        : undefined
}
