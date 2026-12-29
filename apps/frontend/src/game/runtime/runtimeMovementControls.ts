import type {
    CharacterSnapshot,
    ClientMessage,
    StopCorrectionRequest,
    Vector2,
} from '@my-game-ratata/contracts'

import { axisFromKeys, movementKeys } from './input'

interface StopPresentation {
    beginStop: (requestId: number) => StopCorrectionRequest | undefined
    cancelStop: () => void
}

interface MovementObservation {
    locationId?: string | undefined
    canResume?: () => boolean
}

interface MovementScope {
    playerId: string | undefined
    locationId: string | undefined
}

const automaticControlCommands = new Set<ClientMessage['type']>([
    'auto_action',
    'auto_attack',
    'follow',
])

export class RuntimeMovementControls {
    private readonly pressedKeys = new Set<string>()
    private lastAxis: Vector2 = { x: 0, y: 0 }
    private automaticControlRequested = false
    private stopRequestId = 0
    private sneaking = false
    private dead = false
    private stunned = false
    private scope: MovementScope | undefined
    private walkingPrayer = false

    public constructor(private readonly send: (command: ClientMessage) => void) {}

    public get manualAxis(): Readonly<Vector2> {
        return this.lastAxis
    }

    public toggleSneak(): void {
        if (this.walkingPrayer && !this.sneaking) return
        this.sneaking = !this.sneaking
        this.send({ type: 'movement_mode', mode: this.sneaking ? 'sneaking' : 'walking' })
    }

    public keyDown(event: KeyboardEvent): boolean {
        if (event.code === 'KeyC') {
            if (!event.repeat) this.toggleSneak()
        } else if (event.code === 'Space') {
            if (!event.repeat) this.send({ type: 'dash' })
        } else return false
        event.preventDefault()
        return true
    }

    public observe(
        player: CharacterSnapshot | undefined,
        observation?: MovementObservation
    ): boolean {
        const dead = player?.alive === false
        const died = dead && !this.dead
        this.dead = dead
        this.observeStun(player, observation)
        this.walkingPrayer = player?.abilities?.casting?.walkWhileCasting === true
        this.sneaking = !dead && !this.stunned && player?.movement?.mode === 'sneaking'
        return died
    }

    private observeScope(playerId: string | undefined, locationId: string | undefined): void {
        const previous = this.scope
        if (previous?.playerId === playerId && previous?.locationId === locationId) return
        if (previous && this.stunned) this.pressedKeys.clear()
        this.scope = { playerId, locationId }
    }

    private observeStun(
        player: CharacterSnapshot | undefined,
        { locationId, canResume }: MovementObservation = {}
    ): void {
        this.observeScope(player?.id, locationId)
        const stunned = player?.alive === true && player.cooldowns.stunMsLeft > 0
        if (stunned === this.stunned) return
        this.stunned = stunned
        if (stunned) this.lastAxis = { x: 0, y: 0 }
        else if (player?.alive && (canResume?.() ?? true)) this.flush()
        else this.pressedKeys.clear()
    }

    public move(code: string): void {
        if (this.dead) return
        this.pressedKeys.add(code)
        this.flush(true)
    }

    public keyUp(code: string): void {
        if (movementKeys.has(code)) {
            this.pressedKeys.delete(code)
            this.flush()
        }
    }

    public sendCommand(message: ClientMessage): void {
        if (message.type === 'movement_mode') this.sneaking = message.mode === 'sneaking'
        if (message.type === 'move_input') {
            this.pressedKeys.clear()
        }
        this.send(message)
    }

    public prepareCommand(message: ClientMessage, presentation?: StopPresentation): ClientMessage {
        if (message.type !== 'move_input') {
            this.replaceMovement(message, presentation)
            return message
        }
        const wasMoving = !isIdle(this.lastAxis)
        this.lastAxis = message.axis
        if (!isIdle(message.axis)) {
            this.automaticControlRequested = false
            presentation?.cancelStop()
            return message
        }
        if (!wasMoving || message.stopCorrection !== undefined) return message
        const stopCorrection = presentation?.beginStop(++this.stopRequestId)
        return stopCorrection ? { ...message, stopCorrection } : message
    }

    private replaceMovement(message: ClientMessage, presentation?: StopPresentation): void {
        if (message.type === 'move_to' || message.type === 'release_input') {
            this.pressedKeys.clear()
            this.lastAxis = { x: 0, y: 0 }
            this.automaticControlRequested = false
        } else if (automaticControlCommands.has(message.type)) {
            // The server can clear its axis even while the original key is still held.
            this.automaticControlRequested = true
        } else if (message.type !== 'dash') return
        presentation?.cancelStop()
    }

    private flush(fromKeyDown = false): void {
        if (this.dead) return
        const axis = axisFromKeys(this.pressedKeys)
        // Only a nonzero move_input cancels a route implicitly.
        if (fromKeyDown && (this.stunned || isIdle(axis))) this.send({ type: 'cancel_control' })
        if (this.stunned) return
        const reclaim = fromKeyDown && this.automaticControlRequested && !isIdle(axis)
        if (reclaim || axis.x !== this.lastAxis.x || axis.y !== this.lastAxis.y)
            this.send({ axis, type: 'move_input' })
    }
}

function isIdle(axis: Vector2): boolean {
    return axis.x === 0 && axis.y === 0
}
