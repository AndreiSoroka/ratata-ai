import {
    type AttackGeometry,
    type GameEventPayload,
    isItemBroken,
    magicWeaponMultiplier,
    type Vector2,
} from '@my-game-ratata/contracts'

import { consumeArrow } from './ammunition'
import type { GameCharacter } from './character'
import type { PendingAttackHit } from './characterState'
import {
    type AttackContext,
    availableToAttack,
    isAttackContactAvailable,
    isLegalAttackTarget,
} from './combat'
import {
    arrowAttackGeometry,
    arrowPhaseEvent,
    canAimProjectileAt,
} from './combatArchery'
import { resolveContactBatch } from './combatContacts'
import { buildAttackZones, isInAttackGeometry } from './combatGeometry'
import { sparkPhaseEvent } from './combatInterruption'
import {
    attackContactOrigin,
    compareAttackContacts,
    directionalProjectileReaches,
    projectileReleasePath,
    releaseAttackProjectiles,
    selectedProjectileReaches,
} from './combatProjectileRelease'
import { pendingWallContact } from './combatSecretWalls'
import { tryFragileFloorHit } from './dungeonCollapse'
import { findGraveHit, legalGraveTarget } from './graveCombat'
import { usesAttackWeapon, wearEquippedItem } from './itemDurability'
import { distance } from './math'

export function resolvePendingAttackHit(
    context: AttackContext
): GameEventPayload[] {
    const { actor, now } = context
    const attack = actor.consumePendingAttackHit(now)
    if (attack === undefined) {
        return []
    }
    if (!availableToAttack(actor, now) || !validPendingWeapon(actor, attack)) {
        return interruptedAttack(actor, attack)
    }
    const ammunition = attack.arrow?.ammunition
    if (
        ammunition !== undefined &&
        ammunition !== 'pebble' &&
        !consumeArrow(actor, ammunition)
    ) {
        return interruptedAttack(actor, attack)
    }
    // Contact resolution still uses the weapon on its last point of durability.
    const events = resolveAttackContacts(context, attack)
    if (
        attack.arrow !== undefined ||
        (attack.sparkPath !== undefined &&
            magicWeaponMultiplier(actor.equipment, 'spark') > 1)
    ) {
        events.push(...wearEquippedItem(actor, 'weapon', now))
    }
    return events
}

function resolveAttackContacts(
    context: AttackContext,
    attack: PendingAttackHit
): GameEventPayload[] {
    const { actor } = context
    const geometry = pendingGeometry(context, attack)
    const area = isAreaAttack(attack)
    const targets = characterContacts(context, attack, geometry, area)
    const graves = area
        ? graveContacts(context, geometry)
        : singleGrave(context, attack, targets[0])
    if (graves.length > 0 && !area) {
        targets.length = 0
    }
    const contact = targets[0] ?? graves[0]
    if (contact === undefined) {
        const collapse = tryFragileFloorHit(context, attack, geometry)
        if (collapse !== undefined) {
            return collapse
        }
    }
    const path = projectileReleasePath(context, attack, contact)
    const wallId = pendingWallContact(context, path, geometry, contact, area)
    const release = releaseAttackProjectiles(context, attack, path)
    const contacts =
        contact === undefined && wallId === undefined
            ? []
            : resolveContactBatch(context, attack, targets, graves, { wallId })
    return contact === undefined && contacts.length === 0
        ? [...release, missedAttack(actor, attack)]
        : [...release, ...contacts]
}
function interruptedAttack(
    actor: GameCharacter,
    attack: PendingAttackHit
): GameEventPayload[] {
    if (attack.sparkPath !== undefined) {
        return [sparkPhaseEvent(actor, attack, 'interrupted')]
    }
    return attack.arrow !== undefined
        ? [arrowPhaseEvent(actor, attack, 'interrupted')]
        : []
}
function isAreaAttack(attack: PendingAttackHit): boolean {
    return (
        attack.abilityId === 'wide_swing' ||
        attack.abilityId === 'circular_swing'
    )
}
function pendingGeometry(
    context: AttackContext,
    attack: PendingAttackHit
): AttackGeometry {
    const { actor } = context
    if (attack.abilityId === 'lunge') {
        actor.attackZones = buildAttackZones(actor, context.tileSize)
        attack.geometry = { kind: 'rectangles', zones: actor.attackZones }
        if (actor.combat.action !== undefined) {
            actor.combat.action.geometry = attack.geometry
        }
    } else if (attack.arrow?.mobile === true) {
        attack.geometry = arrowAttackGeometry(
            actor,
            attack.arrow,
            attack.targetId === undefined ? 0 : context.tileSize
        )
        if (attack.geometry.kind === 'rectangles') {
            actor.attackZones = attack.geometry.zones
        }
        if (actor.combat.action !== undefined) {
            actor.combat.action.geometry = attack.geometry
        }
    }
    return attack.geometry ?? { kind: 'rectangles', zones: actor.attackZones }
}
function characterContacts(
    context: AttackContext,
    attack: PendingAttackHit,
    geometry: AttackGeometry,
    area: boolean
): GameCharacter[] {
    if (attack.target !== undefined && !area) {
        return []
    }
    const origin = attackContactOrigin(context.actor, attack)
    const candidates = [
        ...new Map(
            context.targets.map((target) => [target.id, target])
        ).values(),
    ].filter(
        (target) =>
            (area ||
                attack.targetId === undefined ||
                target.id === attack.targetId) &&
            inContactGeometry(attack, geometry, origin, target) &&
            legalContactTarget(context, attack, target, area, origin) &&
            directionalProjectileReaches(context, attack, target)
    )
    candidates.sort((a, b) => compareAttackContacts(attack, origin, a, b))
    return area ? candidates : candidates.slice(0, 1)
}
function inContactGeometry(
    attack: PendingAttackHit,
    geometry: AttackGeometry,
    origin: Vector2,
    target: GameCharacter
): boolean {
    if (attack.maxRange !== undefined && attack.targetId !== undefined) {
        return selectedProjectileReaches(attack, origin, target.position)
    }
    return (
        isInAttackGeometry(target.position, geometry) ||
        (attack.closeContactRadius !== undefined &&
            target.id === attack.targetId &&
            distance(origin, target.position) <= attack.closeContactRadius)
    )
}
function legalContactTarget(
    context: AttackContext,
    attack: PendingAttackHit,
    target: GameCharacter,
    area: boolean,
    origin: Vector2
): boolean {
    const targetedContext = {
        ...context,
        targetId: area ? undefined : attack.targetId,
    }
    if (area) {
        return isAttackContactAvailable(context.actor, target, targetedContext)
    }
    return attack.maxRange !== undefined && attack.targetId !== undefined
        ? canAimProjectileAt(targetedContext, target, origin)
        : isLegalAttackTarget(context.actor, target, targetedContext, origin)
}
function graveContacts(context: AttackContext, geometry: AttackGeometry) {
    return (context.graves?.list(context.actor.locationId) ?? []).filter(
        (grave) =>
            legalGraveTarget(context.actor, grave, context.navigation) &&
            isInAttackGeometry(grave.position, geometry)
    )
}
function singleGrave(
    context: AttackContext,
    attack: PendingAttackHit,
    target?: GameCharacter
) {
    const grave = findGraveHit(context, attack)
    const origin = attackContactOrigin(context.actor, attack)
    return grave !== undefined &&
        (target === undefined ||
            compareAttackContacts(attack, origin, grave, target) < 0)
        ? [grave]
        : []
}
function missedAttack(
    actor: GameCharacter,
    attack: PendingAttackHit
): GameEventPayload {
    return {
        kind: 'miss',
        hitQuality: 'miss',
        actorId: actor.id,
        ...(attack.targetId === undefined ? {} : { targetId: attack.targetId }),
        ...(attack.target === undefined
            ? {}
            : { target: { ...attack.target } }),
        ...(attack.abilityId === undefined
            ? {}
            : { abilityId: attack.abilityId }),
        ...(attack.actionId === undefined ? {} : { actionId: attack.actionId }),
        ...(attack.origin === undefined ? {} : { attackOrigin: attack.origin }),
    }
}
function validPendingWeapon(
    actor: GameCharacter,
    attack: PendingAttackHit
): boolean {
    return (
        (!usesAttackWeapon(attack) && attack.arrow === undefined) ||
        (attack.weaponInstanceId === actor.equipment.weapon?.instanceId &&
            (actor.equipment.weapon === undefined ||
                !isItemBroken(actor.equipment.weapon)))
    )
}
