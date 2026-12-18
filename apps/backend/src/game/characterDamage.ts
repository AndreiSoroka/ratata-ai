import { HERO_REVIVAL_WINDOW_MS } from '@my-game-ratata/contracts'

import { clearAshExhaustion } from './ashExhaustion'
import { markAshExhaustionCastDamaged } from './ashExhaustionCast'
import { cancelAshTame } from './ashTaming'
import type { GameCharacter } from './character'
import { rememberDeathVisual } from './characterAppearance'
import { notifyCharacterDeath } from './characterDeathObservers'
import { clearCombatTransient } from './combatState'
import { rememberCorpseAllegiance } from './corpseReturnTrophy'
import {
    currentDeathIsPermanent,
    type FatalContext,
    recordDeath,
} from './deathCause'
import { interruptEquipmentChange } from './equipmentChange'
import { resetMartyrStreak } from './martyr'
import { zeroVector } from './math'
import { clearResourcePractice } from './resourcePractice'
import { accrueRoadSatiety } from './roadPrayerSatiety'
import { recordSlimeCombatDamage } from './slimeCombat'
import { parkCart } from './worldCart'

export function applyCharacterDamage(
    character: GameCharacter,
    amount: number,
    now: number,
    kind: 'hit' | 'periodic' = 'hit',
    fatalContext?: FatalContext
): void {
    if (!character.alive || character.trainingTarget !== undefined) {
        return
    }

    if (amount > 0 && kind === 'hit') {
        markAshExhaustionCastDamaged(character)
        cancelAshTame(character)
        delete character.combat.combo
        character.interruptWork?.()
    }

    const previousHp = character.hp
    character.hp = Math.max(0, previousHp - amount)
    if (character.hp < previousHp) {
        interruptEquipmentChange(character, now)
        character.combat.hpDamageSequence += 1
        recordSlimeCombatDamage(character, now)
    }

    if (character.hp <= 0) {
        parkCart(character)
        resetMartyrStreak(character)
        clearResourcePractice(character)
        rememberCorpseAllegiance(character)
        rememberDeathVisual(character)
        character.deathSequence += 1
        accrueRoadSatiety(character, now)
        character.alive = false
        recordDeath(character, fatalContext)
        character.reviveUntil = character.revivable
            ? now + HERO_REVIVAL_WINDOW_MS
            : 0
        clearAshExhaustion(character)
        clearCombatTransient(character, now)
        character.combat.stunImmuneUntil = 0
        notifyCharacterDeath(character, now)
        character.actionLockUntil = 0
        character.setAnimation('death', now)
        character.clearPath()
        character.clearPendingAttackHit()
        character.setMoveInput(zeroVector())
        character.velocity = zeroVector()
        return
    }

    if (kind === 'hit') {
        character.setAnimation('damaged', now, 300)
    }
}

export function resolveRespawnDelayMs(target: GameCharacter): number {
    return target.controllerKind === 'network_player' ? 5000 : 15000
}

export function applyHitDamage(
    target: GameCharacter,
    amount: number,
    now: number,
    hostileAttacker?: GameCharacter
): void {
    applyCharacterDamage(
        target,
        amount,
        now,
        'hit',
        hostileAttacker === undefined
            ? undefined
            : { kind: 'hostile', attacker: hostileAttacker }
    )
}

export function queueCharacterRespawn(
    actor: GameCharacter,
    now: number,
    delayMs: number
): void {
    if (actor.respawnAt === 0) {
        const delay =
            actor.dungeonSpringHome === undefined ? delayMs : 10 * 60_000
        actor.respawnAt = currentDeathIsPermanent(actor)
            ? actor.reviveUntil
            : now + delay
    }
}
