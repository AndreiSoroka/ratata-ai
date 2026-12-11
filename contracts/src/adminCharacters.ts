import type { AdminModelSettings } from './adminTurns'
import type { CharacterArchetype, CreatureType } from './creatures'

/** Local administration only. These projections are never part of the world snapshot. */
export interface AdminNpcRow {
    id: string
    name: string
    identityName?: string
    locationId: string
    locationName: string
    alive: boolean
    canSpeak: boolean
    aiEnabled: boolean
    mode: 'controller' | 'dialogue_only' | 'scripted'
    role: 'city_coordinator' | 'companion' | 'advisor' | 'necromancer' | null
    controlSource: 'model' | 'script'
    archetype: CharacterArchetype
    creatureType: CreatureType
}

export interface AdminNpcRoster {
    at: number
    actors: AdminNpcRow[]
}

export interface AdminNpcPromptMessage {
    id: string
    at: number
    senderId: string
    text: string
    channel: 'say' | 'whisper'
    system: boolean
}

export interface AdminNpcRuntime {
    active: boolean
    thinking: boolean
    awaitingFreshRequest: boolean
    tradePaused: boolean
    pendingAction: string | null
    task: {
        id: string
        requesterId: string | null
        request: string
        steps: number
        background?: string
        deadline?: number
        targetId?: string
    } | null
    dialogue: AdminNpcPromptMessage | null
    inbox: AdminNpcPromptMessage[]
    waitMs: number
    budgetWaitMs: number | null
    maxDecisionsPerTask: number
    /** Shared rolling quotas, measured in wall time. */
    budget: Array<{
        windowMs: number
        calls: number
        maxCalls: number
        background: number
        maxBackground: number
    }>
}

export interface AdminNpcEmotion {
    value: number
    reason?: { trigger: string; incidentId: string; sourceId?: string }
    changedAt?: number
}

export interface AdminNpcSpeechTrait {
    id: string
    label: string
    instruction: string
}

interface AdminNpcResource {
    current: number
    max: number
}

export interface AdminNpcProfile extends AdminNpcRow {
    settings: AdminModelSettings | null
    at: number
    vitals: {
        health: AdminNpcResource
        energy: AdminNpcResource
        mana: AdminNpcResource
        satiety: AdminNpcResource | null
    }
    personality: string
    selfIdentity: {
        name: string
        description: string
        responsibilities: string[]
        backstory: string
        gender: string
        selfReference: string
        selfReferenceGuidance: string
        speechHabits?: {
            guidance: string[]
            interjection?: { variants: string[]; positions: string[] }
        }
    } | null
    speechStyle: {
        tone: AdminNpcSpeechTrait
        traits: AdminNpcSpeechTrait[]
    } | null
    traits: Record<string, number>
    emotions: Record<'anger' | 'fear' | 'stress', AdminNpcEmotion>
    runtime: AdminNpcRuntime | null
}

export interface AdminNpcMemoryPerson {
    id: string
    name: string
    status: 'active' | 'archived'
    summary: string
    sourceMessageIds: string[]
    through: number
    compacted: boolean
    lastAt: number
    retiredAt?: number
    lastConversationAt?: number
    lastStatement?: { text: string; sourceId: string; at: number }
    lastSeen?: {
        at: number
        locationId: string
        position: { x: number; y: number }
    }
}

export interface AdminNpcMemoryMessage {
    id: string
    at: number
    senderId: string
    senderName: string
    recipientId?: string
    conversationPartnerId?: string
    source: 'heard' | 'seen' | 'authoritative'
    channel: 'say' | 'whisper'
    locationId: string
    text: string
    archived: boolean
}

export interface AdminNpcMemory {
    actorId: string
    conversationId: string | null
    memory: string
    conversations: Array<{ key: string; summary: string }>
    people: AdminNpcMemoryPerson[]
    /** In chronological order within each page, starting with the latest page. */
    messages: AdminNpcMemoryMessage[]
    nextBefore: string | null
}

export interface AdminRelationshipPerson {
    id: string
    name: string
    identityName?: string
    locationId: string
    kind: 'npc' | 'player'
}

export interface AdminRelationshipRow {
    fromId: string
    toId: string
    acquainted: boolean
    known: boolean
    relationship: {
        liking: number
        trust: number
        respect: number
        grudge: number
    }
    reputation: { honesty: number; usefulness: number; danger: number }
}

export interface AdminNpcRelationships {
    at: number
    people: AdminRelationshipPerson[]
    rows: AdminRelationshipRow[]
}

export interface AdminKnownIncident {
    incidentId: string
    kind: string
    actorId: string
    targetId: string
    locationId: string
    at: number
    learnedAt: number
    severity: number
    confidence: number
    believed: boolean
    firsthand: boolean
    witnessId: string
    heardFromId?: string
}

export interface AdminRelationshipDetails extends AdminRelationshipRow {
    incidents: AdminKnownIncident[]
}

export interface AdminNpcPair {
    at: number
    forward: AdminRelationshipDetails
    reverse: AdminRelationshipDetails
}
