import type {
    AdventureDialogue,
    CharacterSnapshot,
} from '@my-game-ratata/contracts'
import { isBladeAbility } from '@my-game-ratata/contracts'

import type { GameCharacter } from '../game/character'
import { npcAiDecisionError } from './actions'
import type { NpcAiObservation, NpcAiTarget } from './observationTypes'
import type { NpcAiRole } from './types'

const roleConstraints: Record<NpcAiRole, string> = {
    advisor:
        'Answer the current conversation from own learned knowledge and offer an authorized service when requested.',
    city_coordinator:
        'Coordinate city help through validated quest proposals, finite municipal quest funding and existing worker requests. Cannot mint goods or refill funds.',
    companion:
        'Accept one requester at a time. Companion follow and consent use ordinary game rules.',
    necromancer:
        'Use speech in conversation. Movement and combat use the separate local tactical choices.',
}

export function filterNpcAiTargets(
    actor: GameCharacter,
    role: NpcAiRole,
    targets: readonly NpcAiTarget[]
): NpcAiTarget[] {
    return targets.map((target) => ({
        ...target,
        commands: target.commands.filter(
            (decision) =>
                npcAiDecisionError(actor, role, decision) === undefined
        ),
    }))
}

export function filterNpcAiDialogue(
    actor: GameCharacter,
    role: NpcAiRole,
    dialogue: AdventureDialogue | null
): AdventureDialogue | null {
    return dialogue === null
        ? null
        : {
              ...dialogue,
              choices: dialogue.choices.filter(
                  (choice) =>
                      npcAiDecisionError(actor, role, {
                          type: 'dialogue_choice',
                          choiceId: choice.id,
                      }) === undefined
              ),
          }
}

export function npcAiCapabilities(
    role: NpcAiRole,
    targets: readonly NpcAiTarget[],
    dialogue: AdventureDialogue | null,
    actor?: GameCharacter
): NonNullable<NpcAiObservation['capabilities']> {
    const conversationOnly = role === 'advisor' || role === 'necromancer'
    return {
        intentions: [
            ...new Set([
                'speak',
                'wait',
                ...(role === 'city_coordinator' ? ['report_city_threat'] : []),
                ...(conversationOnly ? [] : ['cancel_control']),
                ...(actor !== undefined && hasBladeIntention(actor, role)
                    ? ['use_ability']
                    : []),
                ...(conversationOnly
                    ? []
                    : [
                          'quest_propose',
                          'worker_quest_propose',
                          'quest_invitation_answer',
                          'guide',
                          'quest_offer_revise',
                          ...(role === 'city_coordinator'
                              ? ['quest_board_offer']
                              : []),
                          'quest_clarify',
                          'quest_turn_in_request',
                          'quest_inquire',
                      ]),
                ...targets.flatMap((target) =>
                    target.commands.map((command) => command.type)
                ),
                ...(dialogue === null || conversationOnly
                    ? []
                    : ['dialogue_choice']),
            ]),
        ],
        constraints: [
            role === 'companion'
                ? 'May guide a consenting requester to known locations and landmarks across the region through ordinary roads and borders. Plain waypoints stay on the current map; regional guide selects validated adjacent exits. Following remains available. Combat still follows this character’s capabilities and peaceful personality.'
                : role === 'necromancer'
                  ? 'Savva guards his refuge and may fight through the separate tactics controller.'
                  : 'City coordinators stay within the city; advisors explain without travelling. Combat is refused by these peaceful NPC profiles.',
            roleConstraints[role],
            'May choose ordinary waypoints from earned visible information. No dedicated avoid-enemies routing or conditional danger-trigger intention is exposed to this AI controller. Shared combat and flee controllers exist elsewhere in the game.',
        ],
        navigation: {
            mapCollision: true,
            automaticEnemyAvoidance: false,
            conditionalDangerTriggers: false,
        },
    }
}

function hasBladeIntention(actor: GameCharacter, role: NpcAiRole): boolean {
    return [...actor.abilities.known].some(
        (abilityId) =>
            isBladeAbility(abilityId) &&
            npcAiDecisionError(actor, role, {
                type: 'use_ability',
                abilityId,
            }) === undefined
    )
}

export function updateNpcAiSocialCapabilities(
    observation: NpcAiObservation
): void {
    const capabilities = observation.capabilities
    if (capabilities === undefined) {
        return
    }
    capabilities.intentions = capabilities.intentions.filter(
        (type) => !type.startsWith('exchange_')
    )
    if (
        observation.targets.some(
            (target) =>
                target.kind === 'character' &&
                target.details['exchangeAvailable'] === true
        )
    ) {
        capabilities.intentions.push('exchange_invite')
    }
    const exchange = observation.social?.exchange
    if (exchange?.status === 'invited' && exchange.incoming) {
        capabilities.intentions.push('exchange_answer')
    }
    if (exchange?.status === 'active') {
        capabilities.intentions.push(
            'exchange_offer',
            'exchange_accept',
            'exchange_decline'
        )
    }
}

export function characterSocialDetails(
    actor: GameCharacter,
    target: CharacterSnapshot
) {
    return {
        reputationWithMe: target.reputation[actor.faction] ?? 0,
        exchangeAvailable: target.interactions?.exchange === true,
    }
}
