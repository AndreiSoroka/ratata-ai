import type {
    AbilityClientMessage,
    AdventureClientMessage,
    AgentDecision,
    AutomationCommand,
    CancelEquipmentClientMessage,
    CharacterControlCommand,
    ChestClientMessage,
    ChestContainerSnapshot,
    EquipmentActionClientMessage,
    GameEventPayload,
    InventoryActionClientMessage,
    MovementClientMessage,
    TheftClientMessage,
} from '@my-game-ratata/contracts'

import type { AbilityContext } from './abilityContext'
import {
    applyAgentAbility,
    applyAgentControl,
    isAgentAbility,
    isAgentControl,
} from './agentCapabilities'
import { applyAgentAttack } from './agentCombat'
import { parseAgentDecision } from './agentDecisionParsing'
import {
    applyAgentInventory,
    applyAgentItemUse,
    isInventoryDecision,
} from './agentInventory'
import { applyAgentPortal, applyAgentRoute } from './agentRoute'
import { agentSpeech } from './agentSpeech'
export { parseAgentDecision } from './agentDecisionParsing'
import type { GameCharacter } from './character'
import type { PortalTravelActions } from './cityPortals'
import { cancelSniperAimForMovement } from './combatArchery'
import { cancelEquipmentChange } from './equipmentChange'
import { isAdventureCommand } from './extraCommands'
import { cancelMagicChannel, cancelMagicForMovement } from './magicState'
import { cancelMovementMode, tryMovementCommand } from './movementActions'
import type { NavigationService } from './navigation'
import { cancelPrayerCast, cancelPrayerForMovement } from './prayerCancellation'
import { isAutomationDecision } from './scenarioCommands'
import { isTheftCommand } from './theftCommands'
import type { PickupRequest } from './worldPickup'

export interface CompanionWorld extends PortalTravelActions {
    requestAutomation?(
        actor: GameCharacter,
        message: AutomationCommand,
        now: number
    ): AgentDecisionResult
    requestAdventure?(
        actor: GameCharacter,
        message: AdventureClientMessage,
        now: number
    ): AgentDecisionResult
    requestInventoryAction?(
        actor: GameCharacter,
        message:
            | InventoryActionClientMessage
            | EquipmentActionClientMessage
            | CancelEquipmentClientMessage,
        now: number
    ): AgentDecisionResult
    charactersFor?(actor: GameCharacter): readonly GameCharacter[]
    abilityContextFor?(actor: GameCharacter, now: number): AbilityContext
    requestAbility?(
        actor: GameCharacter,
        message: AbilityClientMessage,
        now: number
    ): GameEventPayload[]
    requestControl?(
        actor: GameCharacter,
        message: CharacterControlCommand,
        now: number
    ): boolean

    requestPickup?: PickupRequest
    chestActions?: {
        handleResult?(
            actor: GameCharacter,
            message: ChestClientMessage,
            now: number
        ): AgentDecisionResult
        handle(
            actor: GameCharacter,
            message: ChestClientMessage,
            now: number
        ): GameEventPayload[]
        snapshot(
            actor: GameCharacter,
            now: number
        ): ChestContainerSnapshot | null
    }
    requestTheft?(
        actor: GameCharacter,
        message: TheftClientMessage,
        now: number
    ): GameEventPayload[]
    findVisibleTarget(
        character: GameCharacter,
        radius: number,
        now?: number
    ): GameCharacter | undefined
    getCharacter(id: string): GameCharacter | undefined
    navigationFor(character: GameCharacter): NavigationService
    nextLocationToward?(from: string, to: string): string | undefined
    requestAttack(
        character: GameCharacter,
        now?: number,
        targetId?: string,
        target?: import('@my-game-ratata/contracts').WorldCombatTarget
    ): void
}

export interface AgentDecisionResult {
    chest?: ChestContainerSnapshot | null
    accepted: boolean
    error: string | null
    events: GameEventPayload[]
}

export function applyAgentDecision(
    character: GameCharacter,
    input: unknown,
    world: CompanionWorld,
    now: number
): AgentDecisionResult {
    const decision = parseAgentDecision(input)
    if (decision === undefined) {
        return rejected('Invalid agent decision')
    }
    const unavailable = unavailableReason(character)
    if (unavailable !== undefined) {
        return rejected(unavailable)
    }
    return (
        applySharedDecision(character, decision, world, now) ??
        applyLocalDecision(character, decision, world, now)
    )
}

function applyLocalDecision(
    character: GameCharacter,
    decision: AgentDecision,
    world: CompanionWorld,
    now: number
): AgentDecisionResult {
    switch (decision.type) {
        case 'movement_mode':
        case 'dash':
            return agentMovement(character, decision, world, now)
        case 'move':
            cancelAgentControl(character, world, now)
            character.setMoveInput(decision.axis)
            return accepted([
                ...(decision.axis.x !== 0 || decision.axis.y !== 0
                    ? cancelEquipmentChange(character, now).events
                    : []),
                ...cancelPrayerForMovement(character, decision.axis, now),
                ...cancelMagicForMovement(character, decision.axis, now),
                ...cancelSniperAimForMovement(character, decision.axis, now),
            ])
        case 'move_to':
            return applyAgentRoute(
                character,
                decision.target,
                decision.append ?? false,
                world,
                now
            )
        case 'attack':
            return applyAgentAttack(character, decision, world, now)
        case 'speak':
            return agentSpeech(character, decision, world, now)
        case 'wait':
            cancelAgentControl(character, world, now)
            cancelMovementMode(character)
            character.setMoveInput({ x: 0, y: 0 })
            character.clearPath()
            return accepted([
                ...cancelPrayerCast(character, now),
                ...cancelMagicChannel(character, now),
            ])
        default:
            return rejected('Unsupported agent decision')
    }
}

function unavailableReason(character: GameCharacter): string | undefined {
    if (character.trainingTarget !== undefined) {
        return 'Training targets do not accept controller intentions'
    }
    if (
        !character.alive ||
        character.tags.has('offline') ||
        character.tags.has('state.retired')
    ) {
        return 'Character is not available'
    }
    if (
        character.controllerKind === 'network_player' ||
        character.soul.controlSource === 'human'
    ) {
        return 'Human control cannot be replaced'
    }
    return undefined
}

function accepted(events: GameEventPayload[] = []): AgentDecisionResult {
    return { accepted: true, error: null, events }
}

function rejected(error: string): AgentDecisionResult {
    return { accepted: false, error, events: [] }
}

function agentMovement(
    character: GameCharacter,
    decision: MovementClientMessage,
    world: CompanionWorld,
    now: number
): AgentDecisionResult {
    const characters =
        decision.type === 'movement_mode'
            ? world.charactersFor?.(character)
            : undefined
    const scene =
        characters === undefined
            ? undefined
            : { characters, navigation: world.navigationFor(character) }
    const events = tryMovementCommand(character, decision, now, scene)
    return events === undefined
        ? rejected(
              'Movement unavailable: check sight, energy, cooldown and control effects'
          )
        : accepted(events)
}

function agentTheft(
    character: GameCharacter,
    decision: TheftClientMessage,
    world: CompanionWorld,
    now: number
): AgentDecisionResult {
    return world.requestTheft === undefined
        ? rejected('Theft service unavailable')
        : accepted(world.requestTheft(character, decision, now))
}
function applySharedDecision(
    actor: GameCharacter,
    decision: AgentDecision,
    world: CompanionWorld,
    now: number
): AgentDecisionResult | undefined {
    if (decision.type === 'use_portal') {
        return applyAgentPortal(actor, world, decision.endpointId, now)
    }
    const service = applyServiceDecision(actor, decision, world, now)
    if (service !== undefined) {
        return service
    }
    if (isInventoryDecision(decision)) {
        return applyAgentInventory(actor, decision, world, now)
    }
    if (isTheftCommand(decision)) {
        return agentTheft(actor, decision, world, now)
    }
    if (isAgentAbility(decision)) {
        return applyAgentAbility(actor, decision, world, now)
    }
    if (isAgentControl(decision)) {
        return applyAgentControl(actor, decision, world, now)
    }
    return undefined
}

function applyServiceDecision(
    actor: GameCharacter,
    decision: AgentDecision,
    world: CompanionWorld,
    now: number
): AgentDecisionResult | undefined {
    if (isAutomationDecision(decision)) {
        return (
            world.requestAutomation?.(actor, decision, now) ??
            rejected('Automation service unavailable')
        )
    }
    if (
        decision.type === 'inventory_action' ||
        decision.type === 'equipment_action' ||
        decision.type === 'cancel_equipment'
    ) {
        return applyAgentItemUse(actor, decision, world, now)
    }
    if (isAdventureCommand(decision)) {
        return (
            world.requestAdventure?.(actor, decision, now) ??
            rejected('Adventure service unavailable')
        )
    }
    return undefined
}

function cancelAgentControl(
    actor: GameCharacter,
    world: CompanionWorld,
    now: number
): void {
    world.requestControl?.(actor, { type: 'cancel_control' }, now)
}
