import type { GameCharacter } from '../game/character'
import type { GameRoom } from '../game/room'

export function adminParticipant(
    room: GameRoom,
    id: string
): GameCharacter | undefined {
    const actor = room.getCharacter(id)
    return actor === undefined ||
        actor.trainingTarget !== undefined ||
        actor.tags.has('state.retired')
        ? undefined
        : actor
}

export function adminParticipantKind(actor: GameCharacter): 'player' | 'npc' {
    return actor.controllerKind === 'network_player' ||
        actor.soul.controlSource === 'human'
        ? 'player'
        : 'npc'
}

/** Recheck ownership on every detail route, including when a player is a disconnected Echo. */
export function adminActor(
    room: GameRoom,
    id: string
): GameCharacter | undefined {
    const actor = adminParticipant(room, id)
    return actor !== undefined && adminParticipantKind(actor) === 'npc'
        ? actor
        : undefined
}

/** Search also recognizes the self-introduction when it differs from the nameplate. */
export function adminNames(actor: GameCharacter) {
    const name = actor.nickname
    const identityName = actor.npcIdentityProfile?.name
    return identityName === undefined || name === identityName
        ? { name }
        : { name, identityName }
}
