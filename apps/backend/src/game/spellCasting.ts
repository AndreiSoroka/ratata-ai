import {
    type GameEventPayload,
    MAGIC_ABILITY_RULES,
    magicWeaponMultiplier,
    type ProgressionClientMessage,
    type Vector2,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { availableToStartAttack } from './combat'
import { startCombatAction } from './combatActions'
import { effectiveAbility } from './effectiveParameters'
import { legalGraveTarget } from './graveCombat'
import { ensureMagicCombat } from './magicCombat'
import { fireAimAtCharacter } from './magicProjectileGeometry'
import { distance, facingDirection, moveToward, normalize } from './math'
import type { ProgressionContext } from './progressionCommands'
import { NPC_OBSERVATION_RADIUS } from './queries'
import { recordResourceSpend } from './resourcePractice'
import { captureMasteryFactors } from './skillProgression'

type CastCommand = Extract<ProgressionClientMessage, { type: 'cast_spell' }>

export function castSpell(
    actor: GameCharacter,
    message: CastCommand,
    context: ProgressionContext
): GameEventPayload[] {
    const { now, navigation } = context
    const id = message.skillId
    const tileWidth = navigation.grid.tileWidth
    const definition = effectiveAbility(actor, id, tileWidth)
    if (
        !availableToStartAttack(actor, now) ||
        !actor.abilities.known.has(id) ||
        actor.mana < definition.mana ||
        now < actor.progression.spellAvailableAt
    ) {
        return []
    }
    const { rangeTiles, radiusTiles } = MAGIC_ABILITY_RULES[id]
    const range = rangeTiles * tileWidth
    const radius = radiusTiles * tileWidth
    const aim = aimSpell(actor, message, context, range)
    if (aim === undefined) {
        return []
    }
    const position = { ...actor.position }
    const direction = normalize({
        x: aim.x - position.x,
        y: aim.y - position.y,
    })
    const factors = captureMasteryFactors(actor)
    actor.spendMana(definition.mana, now)
    actor.progression.spellAvailableAt = now + definition.cooldownMs
    actor.updateFacing(direction)
    const started = startCombatAction(
        actor,
        now,
        {
            targetId: message.targetId,
            target: message.target,
            abilityId: id,
            delivery: 'magic',
            canStun: false,
            damageMultiplier: 1,
            targetEnergyDrain: 0,
        },
        {
            cycleMs: definition.windupMs,
            windupMs: definition.windupMs,
            movementMs: definition.windupMs,
        },
        { kind: 'circle', center: aim, radius },
        'immediate'
    )
    ensureMagicCombat(actor, context).launch({
        focusInstanceId: focusForFire(actor, id),
        id: started.actionId,
        actor,
        abilityId: id,
        launchedAt: now + definition.windupMs,
        launched: false,
        locationId: actor.locationId,
        position,
        direction,
        ...(message.targetId === undefined
            ? {}
            : { focus: { targetId: message.targetId, range } }),
        range: distance(position, aim),
        traveled: 0,
        radius,
        speed: tileWidth * 20,
        minDamage: Math.round(definition.damage ?? 0),
        maxDamage: Math.round(definition.maxDamage ?? definition.damage ?? 0),
        resourceSpend: recordResourceSpend(actor, 'mana', definition.mana),
        factors,
        random: context.random ?? Math.random,
    })
    return [{ ...started, damageKind: 'arcane' }]
}

function aimSpell(
    actor: GameCharacter,
    message: CastCommand,
    context: ProgressionContext,
    range: number
): Vector2 | undefined {
    if (message.target !== undefined) {
        const grave = context.graves?.get(message.target.id)
        return message.targetId === undefined &&
            legalGraveTarget(actor, grave, context.navigation) &&
            distance(actor.position, grave.position) <= NPC_OBSERVATION_RADIUS
            ? moveToward(actor.position, grave.position, range)
            : undefined
    }
    if (message.targetId === undefined) {
        const direction = facingDirection(actor.facing)
        return {
            x: actor.position.x + direction.x * range,
            y: actor.position.y + direction.y * range,
        }
    }
    return fireAimAtCharacter(actor, message.targetId, range, context)
}

function focusForFire(actor: GameCharacter, id: CastCommand['skillId']) {
    return magicWeaponMultiplier(actor.equipment, id) > 1
        ? actor.equipment.weapon?.instanceId
        : undefined
}
