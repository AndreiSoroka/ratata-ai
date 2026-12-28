import type {
    CharacterSnapshot,
    ClientMessage,
    GameEventPayload,
    Vector2,
} from '@my-game-ratata/contracts'
import { computed, watch } from 'vue'

import { worldPointerBlocked } from '@/game/ui/keyboardOwnership'

import { useTouchStick } from './touchStick'

interface PendingAttack {
    previousId?: string
    once: boolean
    acknowledged: boolean
}

type MovementPause = PendingAttack | 'cast'

export function useTouchMovement(
    props: { player: CharacterSnapshot; serverTime: number },
    move: (axis: Vector2, starting: boolean) => void
) {
    const stunned = computed(() => props.player.cooldowns.stunMsLeft > 0)
    const castPaused = computed(() => castStopsMovement(props.player))
    let held: Vector2 | undefined
    let pending: MovementPause | undefined

    const stick = useTouchStick((axis, starting) => {
        held = axis.x !== 0 || axis.y !== 0 ? axis : undefined
        // A deliberate turn still overrides an approach. A release must never restart it.
        const alreadyStopped = pending !== undefined && !held
        pending = undefined
        if (!stunned.value && !alreadyStopped) move(axis, starting)
    })

    function beforeCommand(command: ClientMessage) {
        if (!held || stunned.value) return
        if (command.type === 'auto_action' && command.action?.kind === 'attack') {
            // Manual movement preempts melee on the server. Stop before requesting the swing.
            if (!pending) move({ x: 0, y: 0 }, false)
            pending = {
                previousId: props.player.combat?.action?.id,
                once: command.action.once === true,
                acknowledged: false,
            }
        } else if (
            pending &&
            pending !== 'cast' &&
            ['cancel_control', 'dash'].includes(command.type)
        ) {
            pending.acknowledged = true
        }
    }

    function receive(event: GameEventPayload) {
        if (!pending || pending === 'cast' || event.actorId !== props.player.id) return
        const rejected =
            event.kind === 'notice' &&
            event.textMessage?.key === 'authored.combat.actionTargetUnavailable' &&
            event.textMessage.params?.['requestedAbilityId'] === undefined
        if (rejected || (pending.once && event.kind === 'attack' && event.attackOrigin === 'basic'))
            pending.acknowledged = true
    }

    watch(
        [stunned, castPaused, () => props.player, () => props.serverTime],
        ([stun, casting, player, now], [wasStunned, wasCasting]) => {
            if (stun || !held) {
                pending = undefined
                return
            }
            // Ready abilities can fire while walking. Only a queued action or a
            // stationary cast in a server snapshot confirms that the axis was cleared.
            if (casting) {
                if (!wasCasting || wasStunned) pending = 'cast'
                return
            }
            if (!wasStunned && !pending) return
            if (pending && !canResume(pending, player, now)) return
            pending = undefined
            if (!worldPointerBlocked()) move(held, false)
        }
    )
    return { stick, stunned, beforeCommand, receive }
}

function castStopsMovement({ control, abilities }: CharacterSnapshot) {
    const queued = control?.action?.kind
    if (control?.mode === 'action' && (queued === 'ability' || queued === 'prayer')) return true
    const { magicChannel, ashCasting, casting } = abilities ?? {}
    return Boolean(magicChannel || ashCasting || (casting && !casting.walkWhileCasting))
}

function canResume(pending: MovementPause, player: CharacterSnapshot, now: number) {
    if (pending === 'cast') return manualControlAvailable(player, now)
    const queued = player.control?.action
    const action = player.combat?.action
    if (queued?.kind === 'attack' && (queued.once === true) === pending.once)
        pending.acknowledged = true
    // A close target can skip the queued snapshot. Ignore idle snapshots from before the request.
    if (pending.once && action?.origin === 'basic' && action.id !== pending.previousId)
        pending.acknowledged = true
    return pending.acknowledged && manualControlAvailable(player, now)
}

function manualControlAvailable({ control, combat }: CharacterSnapshot, now: number) {
    if (control && control.mode !== 'none') return false
    // One-shot control ends at windup start. Moving before contact would cancel the paid hit.
    const action = combat?.action
    return !action || now >= Math.max(action.hitAt, action.movementAt)
}
