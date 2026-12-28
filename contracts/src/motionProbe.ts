/** Client observations only. Never used for motion correction or simulation. */
export interface BrowserNetworkReport {
    durationMs: number
    hidden: boolean
    mapLoading: boolean
    replies: number
    rttAvgMs: number
    rttMaxMs: number
    jitterMaxMs: number
    unanswered: number
    snapshots: number
    gapAvgMs: number
    gapMaxMs: number
    fps: number
    frameMaxMs: number
    longFrames: number
    /** Optional local measurements; no input payloads or coordinates. */
    inputConfirmedMaxMs?: number
    inputDrawnMaxMs?: number
    stopReplyMaxMs?: number
    stopCorrectionMaxPx?: number
}

export interface MotionPingClientMessage {
    type: 'motion_ping'
    id: number
    diagnostics?: BrowserNetworkReport
}

export interface MotionPongServerMessage {
    type: 'motion_pong'
    id: number
    /** Gameplay clock sampled at receipt of the WebSocket probe. */
    serverReceivedAt: number
}
