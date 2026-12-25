import type {
    GameEventPayload,
    ResurrectionResources,
} from '@my-game-ratata/contracts'

import {
    activeBarrier,
    clearAbilityEffects,
    consumeHealingProvenance,
} from './abilityState'
import type { GameCharacter } from './character'
import { restoreLifeSatiety } from './characterHunger'
import { regen } from './characterState'
import { refreshCombatState } from './combatState'
import { constellationModifiers } from './constellationModifiers'
import { clearDeath, currentDeathIsPermanent } from './deathCause'
import { effectiveMaxEnergy, effectiveMaxMana } from './effectiveResources'
import { fatZombieBonuses } from './fatZombieModifiers'
import { fieldWorkEnergyRate } from './fieldWorkRecovery'
import { magicManaRegenSuppressed } from './magicState'
import { recordMartyrRecovery, resetMartyrStreak } from './martyr'
import { zeroVector } from './math'
import { createMovementState } from './movementActions'
import { markPositionDiscontinuity } from './positionDiscontinuity'
import { clearPursuit } from './pursuitState'
import {
    clearResourcePractice,
    consumeResourceRecovery,
    restoreEnergy,
} from './resourcePractice'
import { slimeRecoveryRate } from './slimeCombat'
import {
    repairRestingUndead,
    undeadEnergyRecoveryMultiplier,
} from './undeadSurvivalRecovery'
import { recordVitalityRecovery, restBonusTime } from './vitalityPractice'

export function tickCharacterTimedState(
    character: GameCharacter,
    now: number
): void {
    refreshCombatState(character, now)
    const barrier = character.abilities.barrier
    if (barrier !== null && activeBarrier(character, now) === null) {
        if (barrier.expiresAt <= now) {
            character.recoveryBlockedUntil.mana = Math.max(
                character.recoveryBlockedUntil.mana,
                barrier.expiresAt
            )
        }
        character.abilities.barrier = null
    }
    // Movement/timed-state runs before hit resolution, including ticks later than the deadline.
    if (
        character.pendingAttack === undefined &&
        character.attackZoneUntil > 0 &&
        now >= character.attackZoneUntil
    ) {
        character.attackZones = []
        character.attackZoneUntil = 0
    }
    if (
        !currentDeathIsPermanent(character) &&
        character.respawnPolicy === 'automatic' &&
        !character.alive &&
        character.respawnAt > 0 &&
        now >= character.respawnAt
    ) {
        restoreCharacter(character, now, true)
    }
}

export function restoreCharacter(
    character: GameCharacter,
    now: number,
    atSpawn: boolean,
    resurrection?: ResurrectionResources
): void {
    const previousHp = character.hp
    markPositionDiscontinuity(character)
    const untrainableDamage = Math.min(
        character.abilities.untrainableHpDamage,
        Math.max(0, character.maxHp - previousHp)
    )
    clearAbilityEffects(character)
    resetMartyrStreak(character)
    clearResourcePractice(character)
    character.recoveryBlockedUntil.energy = -Infinity
    character.recoveryBlockedUntil.mana = -Infinity
    clearPursuit(character)
    clearDeath(character)
    character.alive = true
    character.lifeStartedAt = now
    restoreLifeSatiety(character, atSpawn)
    character.movement = createMovementState()
    character.actionLockUntil = 0
    character.attackZones = []
    character.attackZoneUntil = 0
    character.animationUntil = 0
    character.clearPendingAttackHit()
    character.clearPath()
    character.setMoveInput(zeroVector())
    const fraction = atSpawn ? 1 : 0.5
    const restored = atSpawn ? undefined : resurrection
    character.energy =
        restored?.energy ?? effectiveMaxEnergy(character) * fraction
    character.hp =
        restored?.hp ?? Math.max(1, Math.ceil(character.maxHp * fraction))
    character.progression.constellations.lowHpFromHostile = false
    character.progression.constellations.lowHpAwarded = false
    character.progression.constellations.runicShotUntil = 0
    if (atSpawn) {
        character.progression.constellations.hostileWound = 0
    }
    if (!atSpawn) {
        const healed = Math.max(0, character.hp - previousHp)
        character.abilities.untrainableHpDamage = Math.max(
            0,
            untrainableDamage - healed
        )
    }
    character.mana = restored?.mana ?? effectiveMaxMana(character) * fraction
    if (atSpawn) {
        character.locationId = character.spawnLocationId
        character.position = { ...character.spawnPosition }
    }
    character.respawnAt = 0
    character.reviveUntil = 0
    character.stunUntil = 0
    character.combat.stunImmuneUntil = 0
    character.combat.recentDamageUntil = 0
    character.velocity = zeroVector()
    character.setAnimation('idle', now)
}

export type EnergyRecoveryRate = (now: number, deltaMs: number) => number

function recoveryMs(until: number, now: number, deltaMs: number): number {
    return Math.max(0, Math.min(deltaMs, now - until))
}

function manaRecoveryMs(
    character: GameCharacter,
    now: number,
    deltaMs: number
): number {
    const fireUntil = character.progression.spellAvailableAt
    const until = Math.max(
        character.recoveryBlockedUntil.mana,
        character.abilities.availableAt.spark ?? -Infinity,
        fireUntil > 0 ? fireUntil : -Infinity
    )
    return recoveryMs(until, now, deltaMs)
}

export function regenerateCharacter(
    character: GameCharacter,
    deltaMs: number,
    moving: boolean,
    energyAllowed = true,
    now = 0,
    walking = moving && character.movement.mode === 'walking',
    onEnergyRegen?: (rate: EnergyRecoveryRate) => void
): GameEventPayload[] {
    if (!character.alive) {
        return []
    }
    const maxMana = effectiveMaxMana(character)
    const beforeMana = character.mana
    const energy = recoverNaturalEnergy(
        character,
        deltaMs,
        moving,
        energyAllowed,
        now,
        walking,
        onEnergyRegen
    )
    character.mana = regen(
        character.mana,
        maxMana,
        character.mana < maxMana ? manaRecoveryRate(character, moving, now) : 0,
        manaRecoveryMs(character, now, deltaMs)
    )
    consumeResourceRecovery(
        character,
        'mana',
        character.mana - beforeMana,
        maxMana - beforeMana
    )
    const beforeHp = character.hp
    const bonuses = fatZombieBonuses(character)
    const slimeBonus = slimeRecoveryRate(character, now, deltaMs)
    character.hp = regen(
        character.hp,
        character.maxHp,
        slimeBonus +
            (moving
                ? character.config.hpRegenMovePerSec + bonuses.movingHpRegen
                : character.config.hpRegenIdlePerSec + bonuses.idleHpRegen),
        deltaMs
    )
    const events = recordVitalityRecovery(
        character,
        consumeHealingProvenance(
            character,
            character.hp - beforeHp,
            character.maxHp - beforeHp
        ),
        now
    )
    events.push(...repairRestingUndead(character, moving, now, deltaMs))
    recordMartyrRecovery(character)
    return [...energy, ...events]
}

function recoverNaturalEnergy(
    character: GameCharacter,
    deltaMs: number,
    moving: boolean,
    energyAllowed: boolean,
    now: number,
    walking: boolean,
    onEnergyRegen?: (rate: EnergyRecoveryRate) => void
): GameEventPayload[] {
    if (
        !energyAllowed ||
        character.combat.defensiveStance ||
        character.energy >= effectiveMaxEnergy(character)
    ) {
        return []
    }
    const workRate = fieldWorkEnergyRate(
        character,
        characterEnergyRegenRate(character, moving, walking),
        () => characterEnergyRegenRate(character, true, false),
        now - deltaMs
    )
    // The Road Song may query just part of this tick. Clip that interval too.
    const until = character.recoveryBlockedUntil.energy
    const energyRate: EnergyRecoveryRate = (end, duration) => {
        const allowed = recoveryMs(until, end, duration)
        return allowed > 0 ? workRate(end, allowed) * (allowed / duration) : 0
    }
    onEnergyRegen?.(energyRate)
    const rate = energyRate(now, deltaMs)
    return rate > 0
        ? restoreEnergy(character, (rate * deltaMs) / 1000, now).events
        : []
}

export function characterEnergyRegenRate(
    character: GameCharacter,
    moving: boolean,
    walking: boolean
): EnergyRecoveryRate {
    const resources = character.config.resources
    const bonuses = constellationModifiers(character)
    const zombie = fatZombieBonuses(character)
    if (moving) {
        const rate =
            (resources.energyRegenMove + zombie.movingEnergyRegen) *
            (walking ? bonuses.walkingEnergyRegenMultiplier : 1)
        return () => rate * undeadEnergyRecoveryMultiplier(character)
    }
    const { restUntil } = character.progression.constellations.lifeEnergy
    const idleRate =
        (resources.energyRegenIdle + zombie.idleEnergyRegen) *
        bonuses.idleEnergyRegenMultiplier
    const restRate = resources.energyRegenIdle * bonuses.restEnergyRegenBonus
    return (now, deltaMs) =>
        deltaMs > 0
            ? (idleRate +
                  (restRate * restBonusTime(restUntil, now, deltaMs)) /
                      deltaMs) *
              undeadEnergyRecoveryMultiplier(character)
            : 0
}

function manaRecoveryRate(
    character: GameCharacter,
    moving: boolean,
    now: number
): number {
    if (
        activeBarrier(character, now) !== null ||
        magicManaRegenSuppressed(character, now)
    ) {
        return 0
    }
    const resources = character.config.resources
    if (moving) {
        return resources.manaRegenMove
    }
    const resting =
        character.combat.readyAt <= now &&
        character.combat.recentDamageUntil <= now &&
        !character.combat.defensiveStance &&
        !character.isActionLocked(now) &&
        character.abilities.casting === null
    return (
        resources.manaRegenIdle *
        (resting ? constellationModifiers(character).manaRestMultiplier : 1)
    )
}
