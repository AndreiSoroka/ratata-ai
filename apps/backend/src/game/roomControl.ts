import {
    authoredPhrase,
    type CharacterControlCommand,
    type ClientMessage,
    PERSONAL_HOSTILITY_RANGE,
} from '@my-game-ratata/contracts'

import { rejectedAutoActionNotice } from './autoActionNotices'
import type { GameCharacter } from './character'
import { waitsToReplaceQueuedAttack } from './characterAutoAction'
import {
    cancelCharacterControl,
    setCharacterControl,
    snapshotControl,
} from './characterControl'
import { canWitnessCombatant } from './combatWitnesses'
import { available } from './crimeRules'
import { hasDeclaredHostility, setDeclaredHostility } from './personalHostility'
import { holdsProfessionAction } from './professionAction'
import type { GameRoom } from './room'
import { parkCart } from './worldCart'
export function handleRoomControl(
    actor: GameCharacter,
    message: ClientMessage,
    room: GameRoom,
    now: number
): boolean {
    if (message.type === 'set_personal_hostility') {
        setPersonalHostility(actor, message, room, now)
        return true
    }
    if (message.type === 'farm_action' && sowing(actor, room)) {
        return false
    }
    if (isRoomControlCommand(message)) {
        const accepted = setCharacterControl(actor, message, room, now)
        if (!accepted && message.type !== 'weak_auto_attack') {
            room.publishEvents([
                rejectedAutoActionNotice(
                    actor.id,
                    message.type === 'auto_action' ? message.action : null
                ),
            ])
        }
        return true
    }
    if (interruptsWork(message, actor, room)) {
        actor.interruptWork?.()
    }
    if (
        !waitsToReplaceQueuedAttack(actor, message) &&
        [
            'dash',
            'interact',
            'pray',
            'revive',
            'cast_spell',
            'use_ability',
            'gather',
            'plant_tree',
            'farm_action',
            'farm_supply',
            'world_interact',
            'equipment_action',
            'inventory_action',
        ].includes(message.type)
    ) {
        cancelCharacterControl(actor)
    }
    return false
}

function isRoomControlCommand(
    message: ClientMessage
): message is CharacterControlCommand {
    return (
        message.type === 'auto_action' ||
        message.type === 'auto_attack' ||
        message.type === 'weak_auto_attack' ||
        message.type === 'follow' ||
        message.type === 'set_prayer_focus' ||
        message.type === 'cancel_control'
    )
}

function setPersonalHostility(
    actor: GameCharacter,
    message: Extract<ClientMessage, { type: 'set_personal_hostility' }>,
    room: GameRoom,
    now: number
): void {
    const target = room.getCharacter(message.targetId)
    if (
        !available(actor) ||
        !available(target) ||
        target === actor ||
        target.archetype === 'hare' ||
        target.trainingTarget !== undefined ||
        !canWitnessCombatant(
            actor,
            target,
            room.navigationFor(actor),
            PERSONAL_HOSTILITY_RANGE,
            now
        )
    ) {
        room.publishEvents([
            {
                kind: 'notice',
                actorId: actor.id,
                audienceIds: [actor.id],
                ...authoredPhrase('combat.actionTargetUnavailable'),
            },
        ])
        return
    }
    if (message.hostile === hasDeclaredHostility(actor, target)) {
        return
    }
    parkCart(actor)
    setDeclaredHostility(actor, target, message.hostile)
    if (!message.hostile) {
        const control = snapshotControl(actor)
        if (
            control.targetId === target.id &&
            (control.mode === 'attack' || control.mode === 'action')
        ) {
            cancelCharacterControl(actor)
        }
    }
}

function sowing(actor: GameCharacter, room: GameRoom): boolean {
    return room.adventureForWorkers().pendingFarmSow(actor) !== undefined
}

function interruptsWork(
    message: ClientMessage,
    actor: GameCharacter,
    room: GameRoom
): boolean {
    if (message.type === 'move_input') {
        return message.axis.x !== 0 || message.axis.y !== 0
    }
    if (message.type === 'move_to') {
        return sowing(actor, room)
    }
    if (
        message.type === 'movement_mode' &&
        (message.mode === 'sneaking' ||
            holdsProfessionAction(actor, 'cartography'))
    ) {
        return false
    }
    return !['chat', 'plant_tree_preview', 'join'].includes(message.type)
}
export function controlIntent(
    actor: GameCharacter,
    message: CharacterControlCommand,
    room: GameRoom,
    now: number
): boolean {
    return setCharacterControl(actor, message, room, now)
}

export function createRoomControlRequester(room: GameRoom) {
    return (
        actor: GameCharacter,
        message: CharacterControlCommand,
        now: number
    ): boolean => controlIntent(actor, message, room, now)
}
