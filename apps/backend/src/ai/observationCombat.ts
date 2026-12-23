import {
    type AgentDecision,
    type CharacterSnapshot,
    graveBounds,
    interactionApproachPoints,
    type Vector2,
    type WorldSnapshot,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from '../game/character'
import { inAttackReach } from '../game/combatGeometry'
import { canUseCombat } from '../game/combatPermission'
import { ordinaryAttackRadius } from '../game/effectiveParameters'
import { distance } from '../game/math'
import type { NavigationService } from '../game/navigation'
import type { NpcAiTarget } from './observationTypes'
import type { NpcAiRole } from './types'

export function observedCharacterAttack(
    actor: GameCharacter,
    target: CharacterSnapshot,
    navigation: NavigationService
): Extract<AgentDecision, { type: 'attack' }> | undefined {
    return canUseCombat(actor) &&
        target.alive &&
        (target.relationship === 'hostile' ||
            target.trainingTarget !== undefined) &&
        inAttackReach(actor, actor.position, target.position, navigation)
        ? { type: 'attack', targetId: target.id }
        : undefined
}

export function observedGraves(
    snapshot: WorldSnapshot,
    actor: GameCharacter,
    role: NpcAiRole,
    navigation: NavigationService,
    visible: (point: Vector2) => boolean
): NpcAiTarget[] {
    if (role !== 'companion') {
        return []
    }
    return (snapshot.graves ?? [])
        .filter(
            (grave) =>
                grave.locationId === actor.locationId && visible(grave.position)
        )
        .map((grave) => {
            const commands: AgentDecision[] = []
            if (grave.phase === 'active' && canUseCombat(actor)) {
                if (
                    inAttackReach(
                        actor,
                        actor.position,
                        grave.position,
                        navigation
                    )
                ) {
                    commands.push({
                        type: 'attack',
                        target: { kind: 'grave', id: grave.id },
                    })
                } else {
                    const approach = interactionApproachPoints(actor.position, [
                        graveBounds(grave.position),
                    ]).find(
                        (point) =>
                            visible(point) &&
                            inAttackReach(
                                actor,
                                point,
                                grave.position,
                                navigation
                            ) &&
                            navigation.hasLineOfSight(point, grave.position) &&
                            navigation.findPathWorld(actor.position, point)
                                .length > 0
                    )
                    if (approach !== undefined) {
                        commands.push({ type: 'move_to', target: approach })
                    }
                }
            }
            return {
                kind: 'grave',
                key: `grave:${grave.id}`,
                id: grave.id,
                name: 'Могила',
                position: grave.position,
                distance: distance(actor.position, grave.position),
                interactionRange: ordinaryAttackRadius(
                    actor,
                    navigation.grid.tileWidth
                ),
                commands,
                details: {
                    phase: grave.phase,
                    material: grave.material,
                    health: grave.health,
                },
            }
        })
}
