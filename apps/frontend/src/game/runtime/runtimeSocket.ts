import {
    type ClientMessage,
    CONTRACT_PROTOCOL_VERSION,
    type GameLocale,
    isPlayerResumeToken,
    type JoinClientMessage,
    PLAYER_LOGOUT_CLOSE_CODE,
    type ServerMessage,
    type SpeechTranslationServerMessage,
} from '@my-game-ratata/contracts'
import { watch, type WatchHandle } from 'vue'

import { resolveBackendHttpUrl, resolveBackendWebSocketUrl } from '@/shared/api'
import { tGame } from '@/shared/lib/i18n'

import { BrowserNetworkMetrics } from './browserNetworkMetrics'
import { ConnectionHeartbeat } from './connectionHeartbeat'
import { MotionReceiptProbes } from './motionReceiptProbes'
import { RuntimeSnapshotStream, type SnapshotReceipt } from './runtimeSnapshotStream'
import {
    parseSocketMessage,
    type RuntimeSocketHandlers,
    type SocketErrorMessage,
    socketErrorText,
} from './runtimeSocketMessages'

// Leave time for the server to release an unresponsive socket after five seconds.
const resumeRetryDelays = [100, 250, 500, 1_000, 1_500, 1_500, 1_500]

export class RuntimeSocket {
    public readonly metrics = new BrowserNetworkMetrics()
    private socket: WebSocket | undefined
    private initialized = false
    private playerId: string | undefined
    private retired = false
    private sentLocale: GameLocale | undefined
    private stopLocaleWatch: WatchHandle | undefined
    private readonly snapshots = new RuntimeSnapshotStream(
        import.meta.env.DEV || new URLSearchParams(globalThis.location?.search).get('test') === '1'
    )
    private readonly motionProbes = new MotionReceiptProbes(
        (message) => this.send(message),
        this.metrics
    )
    private readonly heartbeat = new ConnectionHeartbeat(
        (id) => this.send({ type: 'connection_ping', id }),
        () => this.connectionLost()
    )
    private resyncTimer: ReturnType<typeof setTimeout> | undefined
    private pendingJoin: JoinClientMessage | undefined
    private resumeRetry: ReturnType<typeof setTimeout> | undefined
    private resumeAttempts = 0

    public constructor(private readonly handlers: RuntimeSocketHandlers) {}

    public readonly estimateMotionReceiptTime = (localTime: number): number | undefined =>
        this.motionProbes.estimateReceiptTime(localTime)

    public connect(
        nickname: string,
        {
            heroClass,
            archetype,
            createOnly,
            resumeToken,
            connectionToken,
            requestResumeToken = true,
        }: Omit<JoinClientMessage, 'type' | 'nickname' | 'locale'> = {}
    ): void {
        if (this.handlers.isStopped()) return
        this.close()
        if (this.handlers.resumeIdentity && !isPlayerResumeToken(resumeToken)) {
            this.handlers.onError(tGame('game.canvas.resumeInvalid'), 'resume_invalid')
            return
        }
        this.handlers.onStatus('Connecting')
        const socket = new WebSocket(resolveBackendWebSocketUrl())
        this.initialized = false
        this.playerId = undefined
        this.retired = false
        this.socket = socket
        if (this.handlers.getLocale)
            this.stopLocaleWatch = watch(this.handlers.getLocale, () => this.updateLocale(), {
                flush: 'sync',
            })

        socket.addEventListener('open', () => {
            if (this.handlers.isStopped() || this.socket !== socket) return
            const locale = this.handlers.getLocale?.()
            this.sentLocale = locale
            this.pendingJoin = {
                nickname,
                type: 'join',
                ...(requestResumeToken ? { requestResumeToken: true } : {}),
                ...(locale === undefined ? {} : { locale }),
                ...(heroClass === undefined ? {} : { heroClass }),
                ...(archetype === undefined ? {} : { archetype }),
                ...(createOnly ? { createOnly: true } : {}),
                ...(resumeToken === undefined ? {} : { resumeToken }),
                ...(this.handlers.resumeIdentity && isPlayerResumeToken(connectionToken)
                    ? { connectionToken }
                    : {}),
            }
            this.send(this.pendingJoin)
        })
        socket.addEventListener('message', (event) => {
            if (this.socket === socket) this.handleSocketMessage(event)
        })
        // A failed WebSocket emits close after error. The timeout uses the same teardown.
        socket.addEventListener('close', () => {
            if (this.socket === socket) this.connectionLost()
        })
    }

    private connectionLost(): void {
        if (!this.socket) return
        const waitingForJoin = !this.initialized
        const interrupted = this.initialized && !this.retired
        this.close()
        if (this.handlers.isStopped()) return
        this.handlers.onStatus('Disconnected')
        if (waitingForJoin) this.handlers.onError(tGame('game.canvas.connection'))
        if (interrupted) this.handlers.onDisconnected?.()
    }

    public close(reason?: 'logout'): void {
        const socket = this.socket
        const logout = reason === 'logout' && this.initialized && !this.retired
        this.disconnect()
        if (logout && socket?.readyState === WebSocket.OPEN) socket.close(PLAYER_LOGOUT_CLOSE_CODE)
        else socket?.close()
    }

    private disconnect(): void {
        this.socket = undefined
        this.initialized = false
        this.sentLocale = undefined
        this.stopLocaleWatch?.()
        this.stopLocaleWatch = undefined
        this.clearJoin()
        this.clearResync()
        this.snapshots.clear()
        this.metrics.movement.reset()
        this.motionProbes.stop()
        this.heartbeat.stop()
    }

    private updateLocale(): void {
        const locale = this.handlers.getLocale?.()
        if (this.retired || !this.initialized || locale === undefined || locale === this.sentLocale)
            return
        this.sentLocale = locale
        this.send({ type: 'set_locale', locale })
    }

    public send(message: ClientMessage): void {
        if (
            (this.initialized || message.type === 'join') &&
            !this.retired &&
            !this.handlers.isStopped() &&
            this.socket?.readyState === WebSocket.OPEN
        ) {
            this.socket.send(JSON.stringify(message))
            this.metrics.input(message)
        }
    }

    private handleSocketMessage(event: MessageEvent<string>): void {
        if (this.handlers.isStopped()) return
        const message = parseSocketMessage(event.data)
        if (!message) {
            if (this.initialized && !this.retired) this.deliverSnapshot(this.snapshots.invalidate())
            return
        }

        if (message.type === 'error') return this.handleServerError(message)
        if (this.retired) return
        if (message.type === 'world_init') return this.initialize(message)
        if (!this.initialized) return
        this.handleInitializedMessage(message)
    }

    private handleServerError(message: SocketErrorMessage): void {
        if (this.retired && message.code === 'not_joined') return
        if (message.code === 'resume_busy' && this.retryResumeJoin()) return
        if (!this.initialized) this.close()
        this.handlers.onError(socketErrorText(message), message.code)
    }

    private retryResumeJoin(): boolean {
        const join = this.pendingJoin
        if (!join?.resumeToken) return false
        if (this.resumeRetry !== undefined) return true
        const delay = resumeRetryDelays[this.resumeAttempts]
        if (delay === undefined) return false
        this.resumeAttempts++
        this.resumeRetry = setTimeout(() => {
            this.resumeRetry = undefined
            this.send(join)
        }, delay)
        return true
    }

    private clearJoin(): void {
        clearTimeout(this.resumeRetry)
        this.resumeRetry = undefined
        this.pendingJoin = undefined
        this.resumeAttempts = 0
    }

    private handleInitializedMessage(message: ServerMessage): void {
        switch (message.type) {
            case 'snapshot':
            case 'snapshot_delta':
                this.metrics.snapshot()
                return this.deliverSnapshot(this.snapshots.receive(message))
            case 'plant_tree_preview':
                return this.handlers.onPlantingPreview?.(message)
            case 'event':
                if (
                    message.event.kind === 'permadeath' &&
                    message.event.actorId === this.playerId
                ) {
                    // The server detaches this life as soon as it publishes the event.
                    // UI cleanup still runs, but it can no longer send gameplay commands.
                    this.retired = true
                    this.clearJoin()
                    this.clearResync()
                    this.motionProbes.stop()
                    this.heartbeat.stop()
                }
                return this.handlers.onEvent(message.event, message.serverTime)
            case 'speech_translation':
                return this.deliverTranslation(message)
            case 'motion_pong':
                return this.motionProbes.receive(message, performance.now())
            case 'connection_pong':
                return this.heartbeat.receive(message.id)
        }
    }

    private deliverTranslation(message: SpeechTranslationServerMessage): void {
        if (message.locale === this.handlers.getLocale?.())
            this.handlers.onSpeechTranslation?.(message)
    }

    private deliverSnapshot(receipt: SnapshotReceipt): void {
        if (receipt.kind === 'ignored') return
        if (receipt.kind === 'resync') {
            this.metrics.movement.reset()
            this.motionProbes.stop()
            this.handlers.onSnapshotInvalidated?.()
            this.requestResync()
            return
        }
        const recovered = receipt.full && this.resyncTimer !== undefined
        if (receipt.full) this.clearResync()
        if (receipt.reset) {
            this.metrics.movement.reset()
            this.motionProbes.stop()
            this.handlers.onStreamReset?.(receipt.snapshot)
        }
        this.metrics.movement.observe(receipt.snapshot, this.playerId)
        this.handlers.onSnapshot(receipt.snapshot, receipt.reference)
        if (receipt.reset || recovered) this.startMotionProbes()
    }

    private requestResync(): void {
        if (this.resyncTimer !== undefined) return
        const retry = () => {
            if (this.handlers.isStopped() || !this.initialized || !this.socket) return
            this.send({ type: 'snapshot_resync' })
            this.resyncTimer = setTimeout(retry, 3000)
        }
        retry()
    }

    private clearResync(): void {
        clearTimeout(this.resyncTimer)
        this.resyncTimer = undefined
    }

    private incompatibleInit(): void {
        this.close()
        this.handlers.onStatus('Disconnected')
        this.handlers.onError(tGame('game.canvas.protocol'), 'protocol')
    }

    private initialize(message: Extract<ServerMessage, { type: 'world_init' }>): void {
        if (this.initialized) return
        if (message.protocolVersion !== CONTRACT_PROTOCOL_VERSION) return this.incompatibleInit()
        const receipt = this.snapshots.initialize(message)
        const expected = this.handlers.resumeIdentity
        if (
            receipt.kind !== 'applied' ||
            !receipt.snapshot.characters.some((character) => character?.id === message.playerId) ||
            (expected && expected.playerId !== message.playerId) ||
            (expected?.serverEpoch !== undefined &&
                expected.serverEpoch !== receipt.snapshot.serverEpoch)
        )
            return this.incompatibleInit()
        this.clearJoin()
        this.clearResync()
        this.motionProbes.stop()
        this.metrics.begin()
        this.handlers.onStreamReset?.()
        this.initialized = true
        this.playerId = message.playerId
        this.metrics.movement.observe(receipt.snapshot, this.playerId)
        this.updateLocale()
        this.handlers.onWorldInit({ ...message, snapshot: receipt.snapshot }, receipt.reference)
        if (this.initialized) this.heartbeat.start()
        this.startMotionProbes()
    }

    private startMotionProbes(): void {
        if (
            this.initialized &&
            !this.retired &&
            this.socket?.readyState === WebSocket.OPEN &&
            !this.handlers.isStopped()
        ) {
            this.motionProbes.start()
        }
    }
}

/** Dynamic map JSON is served by the game server; tilesets stay on the frontend. */
export function resolveWorldMapUrl(asset: string): string {
    if (asset.startsWith('/game/map/')) return new URL(asset, window.location.origin).href
    return resolveBackendHttpUrl(asset).href
}
