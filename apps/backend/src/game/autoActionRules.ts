import {
    type AutoActionWaiting,
    type CharacterAutoAction,
    isAttackAbility,
    isMotherPrayer,
    prayerManaCost,
    type PrayerTargeting,
} from '@my-game-ratata/contracts'

export type CombatAction = Exclude<
    CharacterAutoAction,
    { kind: 'gather' | 'plant_tree' }
>
type PriorityPrayer = Extract<CombatAction, { targeting: PrayerTargeting }>
type PinnedAction = Exclude<CombatAction, PriorityPrayer>

import type { AbilityContext } from './abilityContext'
import { activeBarrier, knowsAbility } from './abilityState'
import { basicEquipmentReady } from './attackEquipment'
import { resolvedActionCosts } from './autoActionCosts'
import { pendingAutoAction } from './autoActionExecution'
import {
    availableActor,
    availableOffensiveAbility,
    legalPrayerTarget,
    reachedAutoActionTarget,
    untargetedAction,
    visibleTarget,
} from './autoActionTargets'
import { autoWorldTarget, legalAutoWorldTarget } from './autoActionWorldTargets'
import type { GameCharacter } from './character'
import { availableToAttack } from './combat'
import { canUseCombat } from './combatPermission'
import { canAttackCharacter } from './combatTargets'
import { planMotherPrayer } from './motherPrayerPlan'
import { canStartPrayer } from './prayerCastStart'
import { ashPrayerLacksHealth, prayerHarmTargets } from './prayerContext'
import { prayerAvailableAt } from './prayerParameters'
import { resolvePriorityPrayer } from './prayerSelection'

export type AutoActionStatus = 'stop' | 'ready' | NonNullable<AutoActionWaiting>
export function isRepeatedAttack(
    action: CharacterAutoAction | null | undefined
): action is Extract<CombatAction, { kind: 'attack'; once?: never }> {
    return action?.kind === 'attack' && action.once !== true
}

export function keepsRepeatedMeleeOnRejection(
    actor: GameCharacter,
    current: CombatAction | undefined,
    next: CombatAction,
    context: AbilityContext
): boolean {
    return (
        isRepeatedAttack(current) &&
        isRepeatedAttack(next) &&
        autoActionStatus(actor, current, context) !== 'stop'
    )
}

export function autoTargetId(action: CharacterAutoAction): string | undefined {
    if (action.kind === 'gather') {
        return action.nodeId
    }
    if (action.kind === 'plant_tree') {
        return undefined
    }
    return action.kind === 'prayer'
        ? 'intent' in action
            ? action.intent.targetId
            : undefined
        : action.targetId
}
export function autoActionStatus(
    actor: GameCharacter,
    action: CombatAction,
    context: AbilityContext
): AutoActionStatus {
    if (!available(actor, action, context.now)) {
        return 'stop'
    }
    return 'targeting' in action
        ? priorityPrayerStatus(actor, action, context)
        : pinnedActionStatus(actor, action, context)
}
function pinnedActionStatus(
    actor: GameCharacter,
    action: PinnedAction,
    context: AbilityContext
): AutoActionStatus {
    const targetId = autoTargetId(action)
    const target =
        targetId === undefined
            ? undefined
            : targetId === actor.id
              ? actor
              : context.characters.find(
                    (candidate) => candidate.id === targetId
                )
    if (
        !legalAutoTarget(actor, action, target, context) ||
        refusesAutoCombat(actor, action, context)
    ) {
        return 'stop'
    }
    if (pendingAutoAction(actor, action, context.now)) {
        return 'action'
    }
    if (!reachedAutoActionTarget(actor, action, target, context)) {
        return 'range'
    }
    if (cooldownAt(actor, action) > context.now) {
        return 'cooldown'
    }
    if (!hasResources(actor, action, context)) {
        return 'resources'
    }
    if (isBarrierAction(action) && activeBarrier(actor, context.now) !== null) {
        return 'cooldown'
    }
    return 'ready'
}
function priorityPrayerStatus(
    actor: GameCharacter,
    action: PriorityPrayer,
    context: AbilityContext
): AutoActionStatus {
    if (pendingAutoAction(actor, action, context.now)) {
        return 'action'
    }
    if (cooldownAt(actor, action) > context.now) {
        return 'cooldown'
    }
    if (!canStartPrayer(actor, context.now, action.abilityId)) {
        return 'action'
    }
    const intent = resolvePriorityPrayer(
        actor,
        context,
        action.abilityId,
        action.targeting,
        { automatic: true }
    )
    if (intent.mode === 'devotion') {
        return 'target'
    }
    if (!isMotherPrayer(action.abilityId)) {
        return actor.mana >= prayerManaCost(intent.mode, action.abilityId)
            ? 'ready'
            : 'resources'
    }
    const plan = planMotherPrayer(actor, intent, context, action.abilityId, {
        priority: true,
        automatic: true,
    })
    return plan === undefined ? 'resources' : 'ready'
}
function hasResources(
    actor: GameCharacter,
    action: PinnedAction,
    context: AbilityContext
): boolean {
    if (action.kind === 'attack' && action.once === true) {
        return true
    }
    const costs = resolvedActionCosts(actor, action, context)
    if (isBarrierAction(action)) {
        return actor.mana > costs.mana
    }
    if (
        action.kind === 'prayer' &&
        ashPrayerLacksHealth(
            actor,
            action.intent,
            context,
            action.abilityId ?? 'pray'
        )
    ) {
        return false
    }
    return actor.mana >= costs.mana && actor.energy >= costs.energy
}
function isBarrierAction(action: CombatAction): boolean {
    return action.kind === 'ability' && action.abilityId === 'barrier'
}
function legalAutoTarget(
    actor: GameCharacter,
    action: PinnedAction,
    target: GameCharacter | undefined,
    context: AbilityContext
): boolean {
    if (autoWorldTarget(action) !== undefined) {
        return legalAutoWorldTarget(actor, action, context)
    }
    const untargeted = untargetedAction(actor, action, context)
    if (untargeted !== undefined) {
        return untargeted
    }
    if (!visibleTarget(actor, target, context)) {
        return false
    }
    if (action.kind === 'prayer') {
        return legalPrayerTarget(actor, action, target, context)
    }
    return target.alive && canAttackCharacter(actor, target, context.now)
}
function cooldownAt(actor: GameCharacter, action: CombatAction): number {
    if (action.kind === 'attack') {
        return actor.combat.readyAt
    }
    if (action.kind === 'prayer') {
        return Math.max(
            actor.combat.readyAt,
            prayerAvailableAt(actor, action.abilityId ?? 'pray')
        )
    }

    if (
        action.abilityId === 'fireball' ||
        action.abilityId === 'greater_fireball'
    ) {
        return Math.max(
            actor.combat.readyAt,
            actor.progression.spellAvailableAt
        )
    }
    return Math.max(
        actor.combat.readyAt,
        actor.abilities.availableAt[action.abilityId] ?? 0
    )
}
function refusesAutoCombat(
    actor: GameCharacter,
    action: PinnedAction,
    context: AbilityContext
): boolean {
    if (canUseCombat(actor)) {
        return false
    }
    if (action.kind === 'prayer') {
        if (isMotherPrayer(action.abilityId ?? 'pray')) {
            return (
                planMotherPrayer(
                    actor,
                    action.intent,
                    context,
                    action.abilityId ?? 'pray'
                )?.targets.some((target) => target.kind === 'harm') ?? false
            )
        }
        return (
            action.intent.mode !== 'devotion' &&
            prayerHarmTargets(actor, context, action.abilityId ?? 'pray')
                .length > 0
        )
    }
    return action.kind === 'attack' || action.abilityId !== 'barrier'
}
function available(
    actor: GameCharacter,
    action: CombatAction,
    now: number
): boolean {
    if (!availableActor(actor, now)) {
        return false
    }
    if (action.kind === 'attack') {
        if (!basicEquipmentReady(actor)) {
            return false
        }
        return (
            action.once !== true ||
            (actor.config.basicAttackKind === 'melee' &&
                !actor.combat.defensiveStance &&
                availableToAttack(actor, now))
        )
    }
    if (action.kind === 'ability' && isAttackAbility(action.abilityId)) {
        return availableOffensiveAbility(actor, action.abilityId, now)
    }
    return knowsAbility(
        actor,
        action.kind === 'prayer'
            ? (action.abilityId ?? 'pray')
            : action.abilityId
    )
}
