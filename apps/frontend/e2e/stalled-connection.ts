import { once } from 'node:events'
import { createConnection, createServer, type Socket } from 'node:net'
import process from 'node:process'

import type { JoinClientMessage, ServerMessage } from '@my-game-ratata/contracts'

const host = '127.0.0.1'
const port = Number(process.env['E2E_BACKEND_PORT'] ?? '3500')

// Playwright routes can drop messages but still answer the server's native Ping.
// Drop bytes without sending a TCP close so the server must detect missing Pongs.
export async function connectThroughRelay(nickname: string) {
    let blocked = false
    const peers = new Set<Socket>()
    const relay = createServer((client) => {
        const backend = createConnection({ host, port })
        for (const [source, target] of [
            [client, backend],
            [backend, client],
        ] as const) {
            peers.add(source)
            source.on('data', (data) => {
                if (!blocked) target.write(data)
            })
            source.on('error', () => source.destroy())
            source.on('close', () => {
                peers.delete(source)
                target.destroy()
            })
        }
    })
    relay.listen(0, host)
    await once(relay, 'listening')
    const address = relay.address()
    if (!address || typeof address === 'string') throw new Error('Missing relay port')
    const original = new WebSocket(`ws://${host}:${String(address.port)}/ws`)
    const retry = new WebSocket(`ws://${host}:${String(port)}/ws`)
    function close() {
        original.close()
        retry.close()
        relay.close()
        for (const peer of peers) peer.destroy()
    }

    try {
        await Promise.all([once(original, 'open'), once(retry, 'open')])
        const first = await join(original, { type: 'join', nickname, requestResumeToken: true })
        if (first.type !== 'world_init' || !first.resumeToken || !first.snapshot.serverEpoch) {
            throw new Error('Expected a resumable hero')
        }
        return {
            close,
            block: () => {
                blocked = true
            },
            resume: async () => {
                // This simulates a reload, without the original page's connection token.
                const next = await join(retry, {
                    type: 'join',
                    nickname,
                    resumeToken: first.resumeToken,
                })
                if (next.type === 'error') return next.code
                return next.playerId === first.playerId &&
                    next.snapshot.serverEpoch === first.snapshot.serverEpoch
                    ? 'same_hero'
                    : 'wrong_hero'
            },
        }
    } catch (error) {
        close()
        throw error
    }
}

function join(socket: WebSocket, command: JoinClientMessage) {
    return new Promise<Extract<ServerMessage, { type: 'world_init' | 'error' }>>(
        (resolve, reject) => {
            function receive(event: MessageEvent) {
                const message = JSON.parse(String(event.data)) as ServerMessage
                if (message.type !== 'world_init' && message.type !== 'error') return
                clearTimeout(timeout)
                socket.removeEventListener('message', receive)
                resolve(message)
            }
            const timeout = setTimeout(() => {
                socket.removeEventListener('message', receive)
                reject(new Error('No response to join'))
            }, 3_000)
            socket.addEventListener('message', receive)
            socket.send(JSON.stringify(command))
        }
    )
}
