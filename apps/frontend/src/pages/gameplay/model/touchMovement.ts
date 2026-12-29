import {
    type CharacterSnapshot,
    type ClientMessage,
    type GameEventPayload,
    isTrackableAction,
    type TrackedActionMessage,
    type Vector2,
} from '@my-game-ratata/contracts'
import { computed, ref, watch } from 'vue'

import { worldPointerBlocked } from '@/game/ui/keyboardOwnership'
import { createRandomId } from '@/shared/lib/random-id'

import { useTouchStick } from './touchStick'

interface TouchMovementProps {
    player: CharacterSnapshot
    serverTime: number
    actionReceiptId: string | undefined
}

export function useTouchMovement(
    props: TouchMovementProps,
    move: (axis: Vector2, starting: boolean) => void,
    onTurn: () => void
) {
    const stunUntil = ref(0)
    const stunned = computed(
        () => props.player.cooldowns.stunMsLeft > 0 || props.serverTime < stunUntil.value
    )
    const locked = computed(
        () =>
            stunned.value ||
            props.player.combat?.defensiveStance === true ||
            props.player.abilities?.casting?.uninterruptible === true
    )
    let held: Vector2 | undefined
    let axisSent = false
    let pending: { receiptId?: string; turn?: boolean } | undefined

    function observeStun(event: GameEventPayload): boolean {
        if (
            event.kind !== 'status' ||
            event.statusId !== 'stun' ||
            event.targetId !== props.player.id ||
            event.expiresAt === undefined ||
            event.expiresAt <= Math.max(props.serverTime, stunUntil.value)
        )
            return false
        // Backpressure can skip every snapshot during the stun. Keep any action receipt.
        stunUntil.value = event.expiresAt
        if (held) pending ??= {}
        return true
    }

    function stop() {
        // A snapshot can predate our last turn. Only an explicit stop balances that input.
        if (axisSent) move({ x: 0, y: 0 }, false)
        axisSent = false
    }

    function steer(axis: Vector2, starting: boolean) {
        pending = undefined
        axisSent = true
        move(axis, starting)
    }

    const stick = useTouchStick((axis, starting) => {
        if (!axis.x && !axis.y) {
            held = undefined
            pending = undefined
            stop()
            return
        }
        held = axis
        if (locked.value) {
            // The server discards input during a hard lock. Apply the turn when it lifts.
            pending = { ...pending, turn: true }
            return
        }
        // A deliberate turn supersedes the old action and its pending resume.
        if (!starting) onTurn()
        steer(axis, starting)
    })

    function prepareCommand(command: ClientMessage): ClientMessage | TrackedActionMessage {
        if (!held || stunned.value || !isTrackableAction(command)) return command
        // A nonzero manual axis would preempt a selected-target melee attack.
        if (command.type === 'auto_action' && command.action?.kind === 'attack') stop()
        const actionReceiptId = createRandomId()
        pending = { receiptId: actionReceiptId }
        return { ...command, actionReceiptId }
    }

    watch(
        [locked, () => props.player, () => props.serverTime, () => props.actionReceiptId],
        ([blocked, player, now, receipt]) => {
            if (!held) return
            if (blocked) {
                pending ??= {}
                return
            }
            if (!pending) return
            // An entire action can pass between snapshots. An idle frame from before
            // the latest command must never interrupt its queue or paid windup.
            if (pending.receiptId && receipt !== pending.receiptId) return
            if (!manualControlAvailable(player, now, pending.turn) || worldPointerBlocked()) return
            if (pending.turn) onTurn()
            steer(held, false)
        }
    )
    return { stick, stunned, prepareCommand, observeStun }
}

function spellBlocksMovement({ abilities }: CharacterSnapshot, now: number) {
    const { magicChannel, ashCasting, casting, rootedUntil = 0 } = abilities ?? {}
    return Boolean(
        magicChannel || ashCasting || (casting && !casting.walkWhileCasting) || rootedUntil > now
    )
}

function manualControlAvailable(player: CharacterSnapshot, now: number, turn = false) {
    const { control, combat, equipmentChange } = player
    if (!turn && control && control.mode !== 'none') return false
    if (equipmentChange || spellBlocksMovement(player, now)) return false
    const action = combat?.action
    // The server explicitly allows walking throughout a mobile quick shot.
    if (action?.abilityId === 'shot' && action.movementAt === action.startedAt) return true
    return !action || now >= Math.max(action.hitAt, action.movementAt)
}
