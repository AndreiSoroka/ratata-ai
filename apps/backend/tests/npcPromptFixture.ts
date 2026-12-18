import type { MemoryMessage } from '../src/ai/characterMemoryTypes'
import type { NpcAiContext } from '../src/ai/types'

const position = { x: 16, y: 16 }
const full = { kind: 'exact', current: 30, max: 30 } as const

export function npcPromptFixture(
    role: NpcAiContext['role'] = 'companion'
): NpcAiContext {
    return {
        actorId: 'npc_magic_slime_1',
        role,
        personality: 'Мирный любознательный слизень.',
        task: null,
        events: [],
        memory: '',
        facts: [],
        observation: {
            tick: 1,
            serverTime: 0,
            locationId: 'map-2-2',
            locationName: 'Новогород',
            dialogue: null,
            dialogueCommands: [],
            targets: [],
            self: {
                id: 'npc_magic_slime_1',
                nickname: 'Капля',
                position,
                alive: true,
                health: full,
                resources: { energy: full, mana: full },
                inventory: [],
                equipment: {},
                gold: 0,
            },
        },
    }
}

function memoryRecord(index: number): MemoryMessage {
    return {
        id: `line-${String(index)}`,
        source: 'heard',
        channel: 'whisper',
        at: index,
        senderId: 'player',
        senderName: 'Игрок',
        recipientId: 'npc_magic_slime_1',
        locationId: 'map-2-2',
        text: `Игрок рассказывал о дороге ${String(index)}`,
    }
}

export function busyNpcPromptFixture(role: NpcAiContext['role']): NpcAiContext {
    const context = npcPromptFixture(role)
    context.events = [
        {
            kind: 'message',
            channel: 'whisper',
            id: 'current-message',
            senderId: 'player',
            text: 'А теперь проверь пекарню.',
            at: 21,
            locationId: 'map-2-2',
            position,
        },
    ]
    context.task = {
        id: 'existing-request',
        requesterId: 'player',
        request: 'Проверь пекарню, пожалуйста.',
        steps: 1,
        lastKnownRequester: { locationId: 'map-2-2', position },
    }
    context.conversation = {
        conversationId: 'mind',
        ownerId: context.actorId,
        person: {
            id: 'player',
            summary: 'Мы говорили о пекарне.',
            name: 'Игрок',
            sourceMessageIds: ['line-12'],
            lastAt: 20,
            through: 12,
            compacted: false,
        },
        knownPeople: [
            {
                id: 'archived-player',
                name: 'Игрок',
                lastAt: 25,
                status: 'archived',
            },
        ],
        recent: Array.from({ length: 20 }, (_, index) => memoryRecord(index)),
        relevant: [
            memoryRecord(19),
            memoryRecord(4),
            memoryRecord(4),
            ...[3, 2, 1, 0].map(memoryRecord),
        ],
    }
    context.observation.knownPlaces = [
        {
            key: 'building:bakery',
            kind: 'building',
            name: 'Пекарня',
            locationId: 'map-2-2',
            direction: 'К востоку от площади',
        },
    ]
    context.observation.targets = [
        {
            key: 'building:bakery',
            kind: 'building',
            id: 'bakery',
            name: 'Пекарня',
            position,
            distance: 80,
            interactionRange: 0,
            commands: [{ type: 'move_to', target: position }],
            details: {},
        },
        ...Array.from({ length: 32 }, (_, index) => ({
            key: `world:extra-${String(index)}`,
            kind: 'world' as const,
            id: `extra-${String(index)}`,
            name: 'Старый камень',
            position,
            distance: 100 + index,
            interactionRange: 16,
            commands: [],
            details: { text: 'Старый камень. '.repeat(60) },
        })),
    ]
    return context
}
