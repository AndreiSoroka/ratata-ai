import { MAX_SATIETY, type Vector2 } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { restoreSatiety, satietyNeedsFood } from './characterHunger'
import {
    findAttackApproachPath,
    findSpacedAttackApproachPath,
} from './characterSpacing'
import { isTargetInAttackRange } from './combat'
import type { CharacterController } from './controllers'
import { available, humanControlled } from './crimeRules'
import { findActorPath } from './doorNavigation'
import { lastHeardPoint } from './hearing'
import { distance } from './math'
import { planMobFlee } from './mobFlee'
import { tryPursuitDash } from './mobPursuit'
import { MobSpacing } from './mobSpacing'
import type { NavigationService } from './navigation'
import { requestNpcAttack } from './npcAbilities'
import { advancePursuit, refreshPursuitObservation } from './pursuit'
import { clearPursuit, pursuits, returnFromPursuit } from './pursuitState'
import type { GameRoom } from './room'
import {
    packReadyToFeed,
    wildlifeBehavior as rules,
    wildWolf,
} from './wildlifeBehavior'
import { wildlifeView } from './wildlifePerception'
export { prepareWildlifePerception } from './wildlifePerception'
import { WildlifeRoaming } from './wildlifeRoaming'
import { roomTickMs } from './worldClock'

export function createWildlifeController(
    archetype: 'wolf' | 'hare',
    seed: number
): CharacterController {
    const roaming = new WildlifeRoaming(seed)
    return archetype === 'hare'
        ? new HareController(roaming)
        : new WolfController(roaming)
}

class HareController implements CharacterController {
    private nextEscapeAt = 0
    private grazeUntil = 0
    public constructor(private readonly roaming: WildlifeRoaming) {}

    public update(hare: GameCharacter, room: GameRoom, now: number): void {
        const view = wildlifeView(hare, now)
        if (
            !available(hare) ||
            humanControlled(hare) ||
            view === undefined ||
            hare.stunUntil > now
        ) {
            this.grazeUntil = 0
            return
        }
        const navigation = room.navigationFor(hare)
        if (view.visible !== undefined) {
            this.grazeUntil = 0
            if (now >= this.nextEscapeAt) {
                planMobFlee(hare, view.visible.position, navigation, now)
                this.nextEscapeAt = now + rules.searchMs
            }
            return
        }
        const hungry = satietyNeedsFood(hare, MAX_SATIETY - rules.grazePoints)
        if (hungry && navigation.surfaceAt(hare.position) === 'grass') {
            hare.clearPath()
            if (this.grazeUntil === 0) {
                this.grazeUntil = now + rules.grazeMs
            } else if (now >= this.grazeUntil) {
                restoreSatiety(hare, rules.grazePoints)
                this.grazeUntil = 0
            }
            return
        }
        this.grazeUntil = 0
        this.roaming.advance(hare, navigation, now, hungry)
    }
}

class WolfController implements CharacterController {
    private readonly spacing = new MobSpacing()
    private nextPlan = 0
    private nextEscapeAt = 0
    private investigation: Vector2 | undefined
    public constructor(private readonly roaming: WildlifeRoaming) {}

    public update(wolf: GameCharacter, room: GameRoom, now: number): void {
        const view = wildlifeView(wolf, now)
        if (!wildWolf(wolf) || view === undefined) {
            return
        }
        if (wolf.movement.dashUntil !== 0) {
            refreshPursuitObservation(wolf, room, now)
            return
        }
        const navigation = room.navigationFor(wolf)
        if (this.flee(wolf, view.escapeFrom, navigation, now)) {
            return
        }
        const decision = this.pursue(wolf, view.visible, room, now)
        const { target } = decision
        if (decision.returning) {
            return
        }
        const peers = approachPeers(wolf, target, view.wolves)
        if (this.spacing.update(wolf, peers, navigation, now, target?.id)) {
            return
        }
        if (target !== undefined) {
            this.engage(wolf, target, peers, room, now)
        } else if (!decision.handled) {
            const point = view.call?.point ?? lastHeardPoint(wolf, room, now)
            this.search(wolf, point, navigation, now)
        }
    }

    private flee(
        wolf: GameCharacter,
        threat: GameCharacter | undefined,
        navigation: NavigationService,
        now: number
    ): boolean {
        if (threat === undefined) {
            if (this.nextEscapeAt !== 0) {
                wolf.clearPath()
                this.nextEscapeAt = 0
                this.nextPlan = now
            }
            return false
        }
        if (now < this.nextEscapeAt) {
            return true
        }
        this.investigation = undefined
        if (pursuits.get(wolf)?.foreign !== undefined) {
            returnFromPursuit(wolf)
        } else {
            clearPursuit(wolf)
        }
        planMobFlee(wolf, threat.position, navigation, now)
        this.nextEscapeAt = now + rules.searchMs
        return true
    }

    private pursue(
        wolf: GameCharacter,
        visible: GameCharacter | undefined,
        room: GameRoom,
        now: number
    ) {
        const state = pursuits.get(wolf)
        // Only a wolf that witnessed the crossing may spend the normal one-map pursuit.
        if (
            state !== undefined &&
            state.crossing === undefined &&
            state.foreign === undefined &&
            state.targetId !== visible?.id
        ) {
            clearPursuit(wolf)
            this.nextPlan = now
        }
        const decision = advancePursuit(wolf, visible, room, now)
        if (decision.handled) {
            this.investigation = undefined
        }
        const { target } = decision
        if (
            decision.returning &&
            target !== undefined &&
            target.archetype !== 'hare'
        ) {
            wolf.clearPath()
            wolf.setMoveInput({ x: 0, y: 0 })
            requestNpcAttack(wolf, target, room, now, true)
        }
        return decision
    }

    private search(
        wolf: GameCharacter,
        point: Vector2 | undefined,
        navigation: NavigationService,
        now: number
    ): void {
        if (point === undefined) {
            if (this.investigation !== undefined) {
                this.investigation = undefined
                wolf.clearPath()
            }
            this.roaming.advance(wolf, navigation, now, satietyNeedsFood(wolf))
            return
        }
        if (distance(wolf.position, point) <= navigation.grid.tileWidth / 2) {
            wolf.clearPath()
        } else if (
            this.investigation === undefined ||
            distance(point, this.investigation) > navigation.grid.tileWidth ||
            now >= this.nextPlan
        ) {
            wolf.setPath(findActorPath(navigation, wolf, point))
            this.nextPlan = now + rules.replanMs
        }
        this.investigation = point
    }

    private engage(
        wolf: GameCharacter,
        target: GameCharacter,
        pack: GameCharacter[],
        room: GameRoom,
        now: number
    ): void {
        const navigation = room.navigationFor(wolf)
        const { tileWidth } = navigation.grid
        wolf.updateFacing({
            x: target.position.x - wolf.position.x,
            y: target.position.y - wolf.position.y,
        })
        const close = isTargetInAttackRange(wolf, target, tileWidth)
        if (close && canCatch(wolf, target, tileWidth)) {
            wolf.clearPath()
            if (
                target.archetype !== 'hare' ||
                packReadyToFeed(wolf, target, pack, navigation)
            ) {
                requestNpcAttack(wolf, target, room, now, true)
            }
            return
        }
        const dash = tryPursuitDash(wolf, target, navigation, now)
        if (dash.length > 0) {
            room.publishEvents(dash)
        } else if (close || now >= this.nextPlan || !wolf.hasPath()) {
            // A fleeing hare can outrun a fixed bite position between path updates.
            const spaced = close
                ? undefined
                : findSpacedAttackApproachPath(wolf, target, navigation, pack)
            wolf.setPath(
                spaced ??
                    (target.archetype === 'hare'
                        ? findActorPath(navigation, wolf, target.position)
                        : findAttackApproachPath(wolf, target, navigation))
            )
            this.nextPlan = now + rules.replanMs
        }
    }
}

/** A helper must not reserve the last reachable space beside the prey. */
function approachPeers(
    wolf: GameCharacter,
    target: GameCharacter | undefined,
    pack: GameCharacter[]
): GameCharacter[] {
    return target?.archetype === 'hare' && satietyNeedsFood(wolf)
        ? pack.filter((other) => satietyNeedsFood(other))
        : pack
}

/** Close the remaining gap before biting a fleeing hare. Hit resolution still checks real contact. */
function canCatch(
    wolf: GameCharacter,
    target: GameCharacter,
    tileSize: number
) {
    if (target.archetype !== 'hare') {
        return true
    }
    const steps = 1 + Math.ceil(wolf.config.combat.attackWindupMs / roomTickMs)
    const position = {
        x: target.position.x + steps * target.velocity.x,
        y: target.position.y + steps * target.velocity.y,
    }
    return isTargetInAttackRange(wolf, { position }, tileSize)
}
