import type {
    AdminApiError,
    AdminApiErrorCode,
} from '@my-game-ratata/contracts'

import {
    adminActor,
    adminCharacter,
    adminMemory,
    adminPair,
    adminRelationships,
    adminRoster,
} from './ai/adminCharacters'
import { adminKnowledge, previewKnowledge } from './ai/adminKnowledge'
import { adminPrompts, getNpcRecorder } from './ai/adminTurns'
import type { GameRoom } from './game/room'
import { readAdminPayload } from './worldAdminPayload'

function error(code: AdminApiErrorCode, message: string, status = 400) {
    return Response.json({ error: message, code } satisfies AdminApiError, {
        status,
    })
}

function found(value: unknown) {
    return value === undefined
        ? error(
              'record_unavailable',
              'Запись или персонаж больше недоступны.',
              404
          )
        : Response.json(value)
}

function getNpcData(room: GameRoom, path: string, params: URLSearchParams) {
    const id = params.get('actorId')
    if (path === 'npcs' && id === null) {
        return found(adminRoster(room))
    }
    const actor = adminActor(room, id ?? '')
    if (actor === undefined) {
        return found(undefined)
    }
    const before = params.get('before') ?? undefined
    switch (path) {
        case 'npcs':
            return found(adminCharacter(room, actor.id))
        case 'knowledge':
            return found(adminKnowledge(room, actor))
        case 'memory':
            return found(
                adminMemory(
                    room,
                    actor.id,
                    before,
                    params.get('personId') ?? undefined
                )
            )
        case 'prompts':
            return found(adminPrompts(room, actor.id))
        case 'turns':
            return readTurns(room, actor.id, before, params.get('turnId'))
        default:
            return found(undefined)
    }
}

function readTurns(
    room: GameRoom,
    actorId: string,
    before: string | undefined,
    turnId: string | null
) {
    const recorder = getNpcRecorder(room)
    return found(
        turnId === null
            ? recorder.list(actorId, before)
            : recorder.detail(actorId, turnId)
    )
}

function readRelationships(room: GameRoom, params: URLSearchParams) {
    const left = params.get('fromId')
    const right = params.get('toId')
    if (left === null && right === null) {
        return found(adminRelationships(room))
    }
    return left === null || right === null || left === right
        ? error('invalid_relationship_pair', 'Выберите двух разных персонажей.')
        : found(adminPair(room, left, right))
}

async function updateRecording(request: Request, room: GameRoom) {
    const body = await readAdminPayload(request)
    if (
        body === undefined ||
        Object.keys(body).length !== 1 ||
        typeof body['recording'] !== 'boolean'
    ) {
        return error('invalid_recording', 'Неверный режим записи.')
    }
    return found(getNpcRecorder(room).setRecording(body['recording']))
}

function searchParams(body: Record<string, unknown> | undefined) {
    const actorId = body?.['actorId']
    const query = body?.['query']
    if (
        body === undefined ||
        Object.keys(body).length !== 2 ||
        typeof actorId !== 'string' ||
        typeof query !== 'string' ||
        query.length > 300 ||
        query.trim().length === 0
    ) {
        return undefined
    }
    return { actorId, query: query.trim() }
}

async function search(request: Request, room: GameRoom) {
    const input = searchParams(await readAdminPayload(request))
    if (input === undefined) {
        return error(
            'invalid_search_query',
            'Введите запрос длиной от 1 до 300 символов.'
        )
    }
    const { actorId, query } = input
    const actor = adminActor(room, actorId)
    if (actor === undefined) {
        return found(undefined)
    }
    const signal = AbortSignal.any([
        request.signal,
        AbortSignal.timeout(13_000),
    ])
    const result = await previewKnowledge(room, actor, query, undefined, signal)
    if (signal.aborted) {
        return error(
            'search_interrupted',
            'Пробный поиск прерван. Повторите запрос.',
            408
        )
    }
    if (result === undefined || adminActor(room, actorId) !== actor) {
        return error(
            'search_actor_changed',
            'Состояние персонажа изменилось. Повторите поиск.',
            409
        )
    }
    return found(result)
}

/** Called only after the socket peer, Host and the exact admin Origin have been checked. */
export function createAdminDebugHandler(getRoom?: () => GameRoom | undefined) {
    let searching = false
    return async (request: Request, url: URL): Promise<Response> => {
        const room = getRoom?.()
        if (room === undefined) {
            return error('world_not_ready', 'Мир ещё не запущен.', 503)
        }
        const path = url.pathname.slice('/api/debug/'.length)
        switch (`${request.method} ${path}`) {
            case 'GET recording':
                return found(getNpcRecorder(room).status())
            case 'PUT recording':
                return updateRecording(request, room)
            case 'DELETE turns':
                return found(getNpcRecorder(room).clear())
            case 'GET relationships':
                return readRelationships(room, url.searchParams)
            case 'POST search':
                if (searching) {
                    return error(
                        'search_busy',
                        'Другой пробный поиск ещё выполняется.',
                        429
                    )
                }
                searching = true
                try {
                    return await search(request, room)
                } finally {
                    searching = false
                }
            default:
                return request.method === 'GET'
                    ? getNpcData(room, path, url.searchParams)
                    : error('method_not_allowed', 'Метод недоступен.', 405)
        }
    }
}
