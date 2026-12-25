import {
    type AttackAbilityId,
    type AttackGeometry,
    forwardAbilityAttack,
    type GameEventPayload,
    HUMAN_MELEE_RULES,
    isArrowAbility,
    isBladeAttackAbility,
    type ProjectilePath,
} from '@my-game-ratata/contracts'

import { knowsAbility } from './abilityState'
import { attackEquipmentReady, projectileFor } from './attackEquipment'
import { prepareComboTarget } from './bladeCombo'
import { attemptBladeTechnique } from './bladeTechniques'
import type { GameCharacter } from './character'
import type { ArrowAttack } from './characterState'
import { type AttackContext, availableToStartAttack } from './combat'
import { startCombatAction } from './combatActions'
import { sniperAttackGeometry, startArrowAttack } from './combatArchery'
import { prepareTarget, targetWithinZones } from './combatAttackTarget'
import {
    buildAbilityAttackZones,
    buildAttackZones,
    isInAttackGeometry,
} from './combatGeometry'
import { attackAbilityMovementBlocked } from './combatMovement'
import { allowsSharedCombat } from './combatPermission'
import { consumeRunicShot } from './constellations'
import {
    effectiveAbility,
    effectiveAttackEnergyCost,
    effectiveAttackPhases,
} from './effectiveParameters'
import { distance, moveToward } from './math'
import { recordPaidResources } from './resourcePractice'

export function attemptAttack(context: AttackContext): GameEventPayload[] {
    const kind = context.actor.config.basicAttackKind
    if (kind === 'arrow' || kind === 'spark') {
        return attemptAbilityAttack(
            context,
            kind === 'arrow' ? 'shot' : 'spark',
            'basic'
        )
    }
    const { actor, now } = context
    if (
        !attackEquipmentReady(actor) ||
        !ready(context) ||
        !prepareTarget(context)
    ) {
        return []
    }
    actor.attackZones = buildAttackZones(actor, context.tileSize)
    if (!targetWithinZones(context)) {
        return []
    }
    const before = { energy: actor.energy, mana: actor.mana }
    const spend = actor.spendAttackResources(now)
    const phases = effectiveAttackPhases(actor, !spend.fullyPowered)
    prepareComboTarget(actor, context.targetId)
    return [
        startCombatAction(
            actor,
            now,
            {
                resourceSpends: recordPaidResources(actor, before),
                targetId: context.targetId,
                target: context.target,
                closeContactRadius: closeContactRadius(
                    context,
                    context.targets.find(({ id }) => id === context.targetId)
                ),
                canStun: spend.canStun,
                weaponAttack: true,
                delivery: 'melee_physical',
                damageMultiplier: spend.fullyPowered ? 1 : 1 / 3,
                underpowered: !spend.fullyPowered,
                targetEnergyDrain:
                    actor.archetype === 'human'
                        ? HUMAN_MELEE_RULES.targetEnergyDrain
                        : Math.ceil(effectiveAttackEnergyCost(actor) / 2),
            },
            phases,
            { kind: 'rectangles', zones: actor.attackZones }
        ),
    ]
}
export function attemptAbilityAttack(
    context: AttackContext,
    id: AttackAbilityId,
    source: 'basic' | 'ability' = 'ability'
): GameEventPayload[] {
    if (isBladeAttackAbility(id)) {
        return attemptBladeTechnique(context, id)
    }
    const { actor } = context
    const definition = effectiveAbility(actor, id, context.tileSize)
    const selected = context.targets.find(
        (target) => target.id === context.targetId
    )
    if (!abilityStartReady(context, id)) {
        return []
    }
    const geometry = prepareAbilityGeometry(
        context,
        id,
        definition.range,
        selected,
        source
    )
    if (geometry === undefined) {
        return []
    }
    let arrow: ArrowAttack | undefined
    if (isArrowAbility(id)) {
        const ammunition = projectileFor(actor, id)
        if (ammunition === undefined) {
            return []
        }
        arrow = startArrowAttack(
            context,
            id,
            definition.range,
            id === 'shot' && definition.movementMs === 0,
            selected,
            ammunition
        )
    }
    return [
        payAbilityAttack(context, id, definition, geometry, arrow, selected),
    ]
}

function prepareAbilityGeometry(
    context: AttackContext,
    id: AttackAbilityId,
    range: number,
    selected: GameCharacter | undefined,
    source: 'basic' | 'ability'
): AttackGeometry | undefined {
    const { actor, tileSize } = context
    if (id === 'sniper_shot' && selected !== undefined) {
        const geometry = sniperAttackGeometry(actor.position, range)
        actor.attackZones = []
        return isInAttackGeometry(selected.position, geometry)
            ? geometry
            : undefined
    }
    const zones = buildAbilityAttackZones(
        actor,
        id,
        tileSize,
        selected !== undefined,
        range
    )
    actor.attackZones = zones
    // A ranged basic attack fires immediately. A queued ability still approaches first.
    const immediate = source === 'basic' && (id === 'shot' || id === 'spark')
    return immediate || targetWithinZones(context)
        ? { kind: 'rectangles', zones }
        : undefined
}

function payAbilityAttack(
    context: AttackContext,
    id: AttackAbilityId,
    definition: ReturnType<typeof effectiveAbility>,
    geometry: AttackGeometry,
    arrow: ArrowAttack | undefined,
    selected: GameCharacter | undefined
): GameEventPayload {
    const { actor, now } = context
    const before = { energy: actor.energy, mana: actor.mana }
    actor.spendEnergy(definition.energy, now)
    actor.spendMana(definition.mana, now)
    actor.abilities.availableAt[id] = now + definition.cooldownMs
    const sparkPath =
        id === 'spark'
            ? startSparkPath(context, definition.range, selected)
            : undefined
    const event = startCombatAction(
        actor,
        now,
        {
            resourceSpends: recordPaidResources(actor, before),
            targetId: context.targetId,
            target: context.target,
            closeContactRadius:
                id === 'skeleton_strike' || id === 'shot'
                    ? closeContactRadius(context, selected)
                    : undefined,
            ...(arrow === undefined ? {} : { arrow, maxRange: arrow.range }),
            ...(sparkPath === undefined
                ? {}
                : { sparkPath, maxRange: definition.range }),
            abilityId: id,
            weaponAttack: id === 'skeleton_strike',
            canStun: id === 'skeleton_strike',
            damageMultiplier: id === 'shot' ? consumeRunicShot(actor, now) : 1,
            targetEnergyDrain: Math.ceil(definition.energy / 2),
            delivery:
                id === 'spark'
                    ? 'magic'
                    : isArrowAbility(id)
                      ? 'ranged_physical'
                      : 'melee_physical',
        },
        arrow !== undefined
            ? { ...definition, animationMs: definition.windupMs }
            : definition,
        geometry
    )
    if (arrow !== undefined || sparkPath !== undefined) {
        event.phase = 'started'
        event.durationMs = definition.windupMs
    }
    return event
}

function closeContactRadius(
    { actor, targetId, tileSize }: AttackContext,
    target: GameCharacter | undefined
): number | undefined {
    const radius = tileSize / 4
    return targetId !== undefined &&
        target !== undefined &&
        distance(actor.position, target.position) <= radius
        ? radius
        : undefined
}

function startSparkPath(
    { actor, graves, target }: AttackContext,
    range: number,
    selected: GameCharacter | undefined
): ProjectilePath {
    const path = forwardAbilityAttack(
        actor.position,
        actor.facing,
        'spark',
        range
    )
    const aim =
        target === undefined
            ? selected?.position
            : graves?.get(target.id)?.position
    if (aim !== undefined) {
        path.endpoint = moveToward(path.origin, aim, range)
    }
    return path
}

function abilityStartReady(
    context: AttackContext,
    id: AttackAbilityId
): boolean {
    return (
        attackEquipmentReady(context.actor, id) &&
        !attackAbilityMovementBlocked(context.actor, id, context.now) &&
        ready(context) &&
        abilityReady(context.actor, id, context.now) &&
        prepareTarget(context, id)
    )
}
function abilityReady(
    actor: GameCharacter,
    id: AttackAbilityId,
    now: number
): boolean {
    const definition = effectiveAbility(actor, id)
    return (
        knowsAbility(actor, id) &&
        now >= (actor.abilities.availableAt[id] ?? 0) &&
        actor.energy >= definition.energy &&
        actor.mana >= definition.mana
    )
}
function ready({ actor, now }: AttackContext): boolean {
    return availableToStartAttack(actor, now) && allowsSharedCombat(actor)
}
