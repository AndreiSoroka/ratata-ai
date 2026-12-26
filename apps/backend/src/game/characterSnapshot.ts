import type {
    CharacterFoodEffectsSnapshot,
    CharacterSnapshot,
    CharacterStatsSnapshot,
} from '@my-game-ratata/contracts'

import { snapshotAbilities } from './abilityState'
import { availableAmmunition } from './ammunition'
import type { GameCharacter } from './character'
import { displayVisualId } from './characterAppearance'
import { snapshotControl } from './characterControl'
import {
    bakedSatietyUntil,
    satietyPoints,
    usesSatiety,
} from './characterHunger'
import { shouldRetireCharacter } from './characterLife'
import { constellationModifiers } from './constellationModifiers'
import { effectiveCharacterStats } from './effectiveParameters'
import { effectiveMaxEnergy, effectiveMaxMana } from './effectiveResources'
import { equipmentChangeFor } from './equipmentChange'
import { canGainBakedSatiety } from './foodRecovery'
import { snapshotHerbPoison } from './herbPoison'
import {
    equippedLightSource,
    snapshotEquipment,
    snapshotItem,
} from './inventory'
import { snapshotMovement } from './movementActions'
import { pondPoisonUntil } from './pondPoison'
import { snapshotProgression } from './progressionObservation'
import { snapshotSlimeFeeding } from './slimeFeeding'
import { waterFullnessUntil } from './waterFullness'

export function createCharacterSnapshot(
    character: GameCharacter,
    now: number,
    includePrivate = true
): CharacterSnapshot & { stats: CharacterStatsSnapshot } {
    const feeding = snapshotSlimeFeeding(character, now)
    return {
        ...(character.trainingTarget === undefined
            ? {}
            : { trainingTarget: { ...character.trainingTarget } }),
        combat: snapshotCombat(character, now, includePrivate),
        control: snapshotControl(character),
        creatureType: character.creatureType,
        alive: character.alive,
        basicAttackKind: character.config.basicAttackKind,
        abilities: snapshotAbilities(character, now),
        movement: snapshotMovement(character, now),
        animation: snapshotAnimation(character),
        archetype: character.archetype,
        attackZones: character.attackZones,
        controllerKind: character.controllerKind,
        connected: character.connected,
        cooldowns: snapshotCooldowns(character, now),
        ...snapshotCarriedItems(character, includePrivate),
        facing: character.facing,
        faction: character.faction,
        health: { kind: 'exact', current: character.hp, max: character.maxHp },
        ...(includePrivate ? snapshotFoodEffects(character, now) : {}),
        ...(feeding === undefined ? {} : { feeding }),
        heroClass: character.heroClass ?? null,
        level: character.level,
        xp: character.xp,
        xpToNext: 0,
        progression: snapshotProgression(character, now, includePrivate),
        soul: {
            canSpeak: character.soul.canSpeak,
            controlSource: character.soul.controlSource,
            kind: character.soul.kind,
        },
        life: snapshotLife(character, now, includePrivate),
        id: character.id,
        nickname: character.nickname,
        path: character.remainingPath(),
        position: character.position,
        reputation: character.reputation,
        resources: {
            ...(includePrivate && usesSatiety(character)
                ? { satiety: satietyPoints(character) }
                : {}),
            energy: {
                kind: 'exact',
                current: character.energy,
                max: effectiveMaxEnergy(character),
            },
            mana: {
                kind: 'exact',
                current: character.mana,
                max: effectiveMaxMana(character),
            },
        },
        stats: effectiveCharacterStats(character),
        tags: snapshotTags(character, now),
        velocity: character.velocity,
        visualId: displayVisualId(character),
    }
}

function snapshotFoodEffects(
    character: GameCharacter,
    now: number
): CharacterFoodEffectsSnapshot {
    const herbPoison = snapshotHerbPoison(character, now)
    const pondPoison = pondPoisonUntil(character, now)
    const bakedSatiety = bakedSatietyUntil(character, now)
    const fullness = waterFullnessUntil(character, now)
    return {
        ...(herbPoison === undefined ? {} : { herbPoison }),
        ...(pondPoison === undefined ? {} : { pondPoisonUntil: pondPoison }),
        ...(fullness === undefined ? {} : { waterFullnessUntil: fullness }),
        ...(bakedSatiety === undefined
            ? {}
            : { bakedSatietyUntil: bakedSatiety }),
        ...(canGainBakedSatiety(character, now)
            ? { canGainBakedSatiety: true }
            : {}),
    }
}

function snapshotCarriedItems(
    character: GameCharacter,
    includePrivate: boolean
) {
    const equipment = snapshotEquipment(character.equipment)
    const ammunition = includePrivate
        ? availableAmmunition(character)
        : undefined
    if (!includePrivate) {
        delete equipment.light
    }
    const lightSource = equippedLightSource(character)
    const equipmentChange = includePrivate
        ? equipmentChangeFor(character)
        : undefined
    return {
        equipment,
        ...(ammunition !== undefined ? { ammunition } : {}),
        inventory: includePrivate ? character.inventory.map(snapshotItem) : [],
        ...(lightSource === undefined ? {} : { lightSource }),
        ...(equipmentChange === undefined
            ? {}
            : { equipmentChange: { ...equipmentChange } }),
    }
}

function snapshotLife(
    character: GameCharacter,
    now: number,
    includePrivate: boolean
) {
    const heartDeadline = character.alive ? undefined : character.lichReturnAt
    return {
        retired:
            character.tags.has('state.retired') ||
            (heartDeadline === undefined &&
                shouldRetireCharacter(character, now)),
        reviveMsLeft: character.alive
            ? 0
            : Math.max(0, character.reviveUntil - now),
        reviveUntil: character.reviveUntil,
        ...(includePrivate && heartDeadline !== undefined
            ? { lichReturnMsLeft: Math.max(0, heartDeadline - now) }
            : {}),
    }
}

function snapshotTags(character: GameCharacter, now: number): string[] {
    const tags = [...character.tags]

    if (!character.alive) {
        tags.push('state.dead')
    }

    if (character.stunUntil > now) {
        tags.push('state.cc.stunned')
    }

    return tags
}

function snapshotCombat(
    character: GameCharacter,
    now: number,
    includePrivate: boolean
) {
    const state = character.combat
    return {
        defensiveStance: state.defensiveStance,
        ...(state.action === undefined
            ? {}
            : { action: structuredClone(state.action) }),
        ...(includePrivate &&
        state.combo !== undefined &&
        state.combo.expiresAt > now
            ? {
                  combo: {
                      stacks: state.combo.stacks,
                      limit: constellationModifiers(character).bladeComboLimit,
                      expiresAt: state.combo.expiresAt,
                  },
              }
            : {}),
    }
}

function snapshotAnimation(
    character: GameCharacter
): CharacterSnapshot['animation'] {
    return {
        ...(character.animationAction === 'prepare'
            ? { action: 'attack', pose: 'prepare' }
            : { action: character.animationAction }),
        startedAt: character.animationStartedAt,
        ...(character.combat.action === undefined
            ? {}
            : {
                  durationMs:
                      character.combat.action.readyAt -
                      character.combat.action.startedAt,
                  hitAt: character.combat.action.hitAt,
                  movementAt: character.combat.action.movementAt,
              }),
    }
}

function snapshotCooldowns(
    character: GameCharacter,
    now: number
): CharacterSnapshot['cooldowns'] {
    return {
        attackMsLeft: Math.max(0, character.combat.readyAt - now),
        respawnMsLeft: character.alive
            ? 0
            : Math.max(0, character.respawnAt - now),
        stunMsLeft: Math.max(0, character.stunUntil - now),
    }
}
