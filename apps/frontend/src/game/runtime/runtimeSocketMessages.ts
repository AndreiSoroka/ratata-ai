import type { ServerMessage } from '@my-game-ratata/contracts'

import { tGame, tLocalized } from '@/shared/lib/i18n'

export type SocketErrorMessage = Extract<ServerMessage, { type: 'error' }>

export function parseSocketMessage(data: string): ServerMessage | undefined {
    try {
        const message = JSON.parse(data) as ServerMessage
        return message !== null && typeof message === 'object' ? message : undefined
    } catch {
        return undefined
    }
}

export function socketErrorText(message: SocketErrorMessage): string {
    if (message.textMessage !== undefined) return tLocalized(message.textMessage)
    switch (message.code) {
        case 'name_taken':
            return tGame('game.canvas.nameTaken')
        case 'resume_busy':
            return tGame('game.canvas.resumeBusy')
        case 'resume_invalid':
            return tGame('game.canvas.resumeInvalid')
        case 'not_joined':
            return tGame('game.canvas.notJoined')
        default:
            console.warn('Game server command failed', message.code, message.message)
            return tGame('game.canvas.commandFailed')
    }
}
