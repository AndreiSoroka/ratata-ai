import {
    ABILITY_DEFINITIONS,
    type CombatHitQuality,
    type GameEventPayload,
    HUMAN_MELEE_RULES,
    isArrowAbility,
    isBladeAttackAbility,
    ITEM_DEFINITIONS,
    magicWeaponMultiplier,
} from '@my-game-ratata/contracts'

import { usableBow } from './attackEquipment'
import type { GameCharacter } from './character'
import type { PendingAttackHit } from './characterState'
import { resolveCharacterStats } from './characterStats'
import { combatHitQuality } from './combatHitQuality'
import { clearCombatTransient } from './combatState'
import { constellationModifiers } from './constellationModifiers'
import { arrowDamageRange } from './effectiveArrowParameters'
import { fatZombieBonuses } from './fatZombieModifiers'
import { magicRootedUntil } from './magicState'
import {
    type PrayerAuraEffects,
    prayerAuraEffects,
    prayerStunImmune,
    rollCharacterCheck,
} from './prayerAuras'
import { hasEquippedSword } from './skillProgression'
import { slimeBonuses } from './slimeProgression'
import { boneStrikeStunBonus } from './undeadCombat'

export interface ImpactTarget {
    target: GameCharacter
    chained: boolean
}

/** Damage to a channeling mage can end Chains midway through the same hit. */
export function captureImpactTargets(
    targets: readonly GameCharacter[],
    now: number
): ImpactTarget[] {
    return targets.map((target) => ({
        target,
        chained: magicRootedUntil(target, now) > now,
    }))
}

export function criticalDamage(actor: GameCharacter, roll: number): number {
    return roll * actor.config.combat.critMultiplier
}

interface AttackDamageOptions {
    effects?: PrayerAuraEffects
    critBonus?: number
    chained?: boolean
}

export function resolveRawAttackDamage(
    actor: GameCharacter,
    attack: PendingAttackHit,
    random: () => number,
    now = Date.now(),
    {
        effects = prayerAuraEffects(actor, now),
        critBonus = 0,
        chained = false,
    }: AttackDamageOptions = {}
): { amount: number; critical: boolean; hitQuality: CombatHitQuality } {
    const stats = resolveCharacterStats(actor.config, actor.equipment)
    const { low, high } = attackDamageRange(attack, stats)
    const roll = chained
        ? high
        : effects.minimumDamage
          ? low
          : Math.floor(low + random() * (high - low + 1))
    const critical =
        chained ||
        attackCritical(
            actor,
            attack,
            stats.critChance + critBonus,
            random,
            now,
            effects
        )
    const amount = critical ? criticalDamage(actor, roll) : roll
    return {
        amount: Math.max(0, applyAttackBonuses(actor, attack, amount)),
        critical,
        hitQuality: combatHitQuality(
            roll,
            low,
            high,
            critical,
            attack.underpowered === true
        ),
    }
}
function attackDamageRange(
    attack: PendingAttackHit,
    stats: ReturnType<typeof resolveCharacterStats>
) {
    if (attack.arrow !== undefined) {
        return arrowDamageRange(attack.arrow.abilityId, attack.arrow.ammunition)
    }
    const definition =
        attack.abilityId === undefined
            ? undefined
            : ABILITY_DEFINITIONS[attack.abilityId]
    return {
        low: definition?.damage ?? stats.minDamage,
        high: definition?.maxDamage ?? stats.maxDamage,
    }
}
function applyAttackBonuses(
    actor: GameCharacter,
    attack: PendingAttackHit,
    amount: number
): number {
    const slimeMultiplier =
        attack.abilityId === undefined
            ? slimeBonuses(actor).damageMultiplier
            : 1
    return (
        amount *
        slimeMultiplier *
        (attack.damageMultiplier * attackBonus(actor, attack) +
            (attack.comboBonus ?? 0))
    )
}
/** Compatibility/read-only roll; contact resolution rounds once after target mitigation. */
export function resolveAttackDamage(
    actor: GameCharacter,
    attack: PendingAttackHit,
    random: () => number,
    now = Date.now(),
    effects: PrayerAuraEffects = prayerAuraEffects(actor, now)
) {
    const result = resolveRawAttackDamage(actor, attack, random, now, {
        effects,
    })
    return { ...result, amount: Math.max(1, Math.round(result.amount)) }
}
function swordBonus(
    actor: GameCharacter,
    stat: 'critBonus' | 'stunBonus'
): number {
    const item = actor.equipment.weapon
    return item !== undefined
        ? (ITEM_DEFINITIONS[item.itemId].weapon?.[stat] ?? 0)
        : 0
}

function attackCritical(
    actor: GameCharacter,
    attack: PendingAttackHit,
    chance: number,
    random: () => number,
    now: number,
    effects: PrayerAuraEffects
): boolean {
    const modifiers = constellationModifiers(actor)
    let bonus = 0
    if (isArrowAbility(attack.abilityId)) {
        bonus =
            (usableBow(actor)?.critBonus ?? 0) +
            (attack.abilityId === 'shot'
                ? modifiers.shotCritBonus
                : modifiers.sniperCritBonus)
        if (attack.arrow?.moved === true) {
            bonus += modifiers.movingShotCritBonus
        }
    } else if (
        (attack.abilityId === undefined ||
            isBladeAttackAbility(attack.abilityId)) &&
        hasEquippedSword(actor)
    ) {
        bonus = modifiers.swordCritBonus + swordBonus(actor, 'critBonus')
    }
    return (
        !effects.minimumDamage &&
        rollCharacterCheck(
            actor,
            Math.min(0.95, chance + bonus),
            random,
            now,
            effects.advantage
        )
    )
}
function attackBonus(actor: GameCharacter, attack: PendingAttackHit): number {
    const modifiers = constellationModifiers(actor)
    if (isArrowAbility(attack.abilityId)) {
        return (
            (attack.abilityId === 'shot' ? modifiers.shotDamageMultiplier : 1) *
            (usableBow(actor)?.damageMultiplier ?? 1)
        )
    }
    if (attack.abilityId === 'spark') {
        return (
            modifiers.sparkDamageMultiplier *
            magicWeaponMultiplier(actor.equipment, 'spark')
        )
    }
    return (attack.abilityId === undefined ||
        isBladeAttackAbility(attack.abilityId)) &&
        hasEquippedSword(actor)
        ? modifiers.swordDamageMultiplier
        : 1
}
export function applyAttackStun(
    actor: GameCharacter,
    target: GameCharacter,
    attack: PendingAttackHit,
    now: number,
    random: () => number,
    advantage = prayerAuraEffects(actor, now).advantage,
    stunImmune = prayerStunImmune(target, now)
): GameEventPayload[] {
    if (stunUnavailable(target, attack, now, stunImmune)) {
        return []
    }
    const heavy = attack.abilityId === 'skeleton_strike'
    const pommel = attack.abilityId === 'pommel_strike'
    const chance = hasEquippedSword(actor)
        ? constellationModifiers(actor).bladeStunChance +
          swordBonus(actor, 'stunBonus')
        : actor.config.combat.stunChance
    if (
        !heavy &&
        !pommel &&
        !rollCharacterCheck(actor, chance, random, now, advantage)
    ) {
        return []
    }
    const baseDuration =
        attackStunDuration(actor, attack, random) +
        (heavy ? boneStrikeStunBonus(actor, target, now) : 0)
    const duration = Math.round(
        baseDuration *
            constellationModifiers(target).stunDurationMultiplier *
            (1 - fatZombieBonuses(target).stunReduction)
    )
    target.stunUntil = now + duration
    target.combat.stunImmuneUntil =
        target.stunUntil + HUMAN_MELEE_RULES.stunImmunityMs
    clearCombatTransient(target, now)
    target.clearPath()
    target.setMoveInput({ x: 0, y: 0 })
    target.clearPendingAttackHit()
    return [
        {
            kind: 'status',
            actorId: actor.id,
            targetId: target.id,
            statusId: 'stun',
            expiresAt: target.stunUntil,
        },
    ]
}

function stunUnavailable(
    target: GameCharacter,
    attack: PendingAttackHit,
    now: number,
    immune: boolean
): boolean {
    return (
        !attack.canStun ||
        !target.alive ||
        target.trainingTarget !== undefined ||
        immune ||
        target.stunUntil > now ||
        target.combat.stunImmuneUntil > now
    )
}
function attackStunDuration(
    actor: GameCharacter,
    attack: PendingAttackHit,
    random: () => number
): number {
    if (attack.abilityId === 'pommel_strike') {
        return attack.stunDurationMs ?? 400
    }
    if (attack.abilityId === 'skeleton_strike') {
        return 800
    }
    if (actor.archetype === 'human') {
        return HUMAN_MELEE_RULES.stunMs
    }
    return Math.floor(
        actor.config.combat.stunMinDurationMs +
            random() *
                (actor.config.combat.stunMaxDurationMs -
                    actor.config.combat.stunMinDurationMs +
                    1)
    )
}
