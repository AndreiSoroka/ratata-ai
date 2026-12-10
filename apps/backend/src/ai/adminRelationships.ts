import type {
    AdminNpcPair,
    AdminNpcRelationships,
    AdminRelationshipDetails,
    AdminRelationshipPerson,
    AdminRelationshipRow,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from '../game/character'
import type { GameRoom } from '../game/room'
import { SAVVA_ID, savvaHumanTrust } from '../game/savvaTerritory'
import type { KnownSocialIncident } from '../game/socialHistoryTypes'
import {
    adminNames,
    adminParticipant,
    adminParticipantKind,
} from './adminActor'
import { peekMemoryForCharacter } from './characterMinds'
import { speakerRelationship } from './socialContext'

function incidentPeople(incident: KnownSocialIncident) {
    const { actorId, targetId, witnessId, heardFromId } = incident
    return [actorId, targetId, witnessId, heardFromId]
}

/** A meeting is a stronger fact than merely seeing someone or hearing about them. */
function evidence(room: GameRoom, actor: GameCharacter) {
    const history = room.social.society.history
    const contacts = new Set(history.acquaintances(actor.id))
    const known = new Set(contacts)
    const incidents = history.knownIncidents(actor.id)
    for (const incident of incidents) {
        for (const id of incidentPeople(incident)) {
            if (id !== undefined) {
                known.add(id)
            }
        }
    }
    if (adminParticipantKind(actor) === 'npc') {
        const mind = peekMemoryForCharacter(actor)
        for (const id of mind?.knownIds() ?? []) {
            if (mind?.isArchived(id) === false) {
                known.add(id)
            }
        }
    }
    return { contacts, known, incidents }
}

function direction(
    room: GameRoom,
    observer: GameCharacter,
    subjectId: string,
    at: number,
    view: ReturnType<typeof evidence>
): AdminRelationshipRow {
    return {
        fromId: observer.id,
        toId: subjectId,
        acquainted: view.contacts.has(subjectId),
        known: view.known.has(subjectId),
        relationship: speakerRelationship(room, observer, subjectId, at),
        reputation: room.social.society.history.knownReputation(
            observer.id,
            observer.locationId,
            subjectId
        ),
    }
}

function details(
    room: GameRoom,
    observer: GameCharacter,
    subject: GameCharacter,
    at: number
): AdminRelationshipDetails {
    const view = evidence(room, observer)
    return {
        ...direction(room, observer, subject.id, at, view),
        incidents: view.incidents.filter((event) =>
            incidentPeople(event).includes(subject.id)
        ),
    }
}

export function adminPair(
    room: GameRoom,
    fromId: string,
    toId: string
): AdminNpcPair | undefined {
    const from = adminParticipant(room, fromId)
    const to = adminParticipant(room, toId)
    if (from === undefined || to === undefined || from === to) {
        return undefined
    }
    const at = room.gameplayNow()
    return {
        at,
        forward: details(room, from, to, at),
        reverse: details(room, to, from, at),
    }
}

export function adminRelationships(room: GameRoom): AdminNpcRelationships {
    const at = room.gameplayNow()
    const actors = new Map<string, GameCharacter>()
    const people: AdminRelationshipPerson[] = []
    const rows: AdminRelationshipRow[] = []
    for (const id of room.characterIds()) {
        const actor = adminParticipant(room, id)
        if (actor !== undefined) {
            actors.set(id, actor)
            people.push({
                id,
                ...adminNames(actor),
                locationId: actor.locationId,
                kind: adminParticipantKind(actor),
            })
        }
    }
    for (const actor of actors.values()) {
        const view = evidence(room, actor)
        const subjects = new Set(view.known)
        // A group trust penalty can also apply to strangers.
        if (actor.id === SAVVA_ID) {
            for (const other of actors.values()) {
                if (savvaHumanTrust(actor, other) !== 0) {
                    subjects.add(other.id)
                }
            }
        }
        for (const id of subjects) {
            if (id !== actor.id && actors.has(id)) {
                rows.push(direction(room, actor, id, at, view))
            }
        }
    }
    return { at, people, rows }
}
