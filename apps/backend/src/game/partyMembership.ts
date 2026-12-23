import {
    authoredPhrase,
    type PartyInvitationSnapshot,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import type { ContractSlots } from './contractSlots'
import type { GuildService } from './guild'
import type { NoticeStore } from './notices'
import {
    available,
    cancelPartyInvitations,
    type PartyRecord,
    shouldRemoveMember,
    staleInvitation,
} from './partyRules'

const reconnectWindowMs = 10_000

export class PartyRoster {
    public readonly parties = new Map<string, PartyRecord>()
    public readonly membership = new Map<string, string>()
    public readonly invitations = new Map<string, PartyInvitationSnapshot>()
    private readonly disconnected = new Map<
        string,
        { partyId: string; expiresAt: number }
    >()

    public constructor(private readonly guild: () => GuildService) {}

    public readonly disconnect = (playerId: string, realNow: number): void => {
        cancelPartyInvitations(this.invitations, playerId)
        const partyId = this.membership.get(playerId)
        if (partyId !== undefined && !this.disconnected.has(playerId)) {
            this.disconnected.set(playerId, {
                partyId,
                expiresAt: realNow + reconnectWindowMs,
            })
        }
    }

    public readonly reconnected = (playerId: string): void => {
        this.disconnected.delete(playerId)
    }

    public readonly expireDisconnected = (
        realNow: number,
        gameplayNow: number
    ): void => {
        for (const [id, seat] of this.disconnected) {
            if (this.membership.get(id) !== seat.partyId) {
                this.disconnected.delete(id)
            } else if (realNow >= seat.expiresAt) {
                this.leave(id, gameplayNow)
            }
        }
    }

    public readonly leave = (playerId: string, gameplayNow: number): void => {
        this.disconnected.delete(playerId)
        const party = this.parties.get(this.membership.get(playerId) ?? '')
        if (party !== undefined) {
            const guild = this.guild()
            party.members.delete(playerId)
            guild.removeMember(party.id, playerId)
            guild.refreshGroup(party.id, party.members)
            if (party.members.size === 0) {
                guild.release(party.id, gameplayNow)
                this.parties.delete(party.id)
            } else if (party.leaderId === playerId) {
                const members = [...party.members]
                party.leaderId =
                    members.find((id) => !this.disconnected.has(id)) ??
                    members[0] ??
                    ''
            }
        }
        this.membership.delete(playerId)
        cancelPartyInvitations(this.invitations, playerId)
    }

    public update(characters: Map<string, GameCharacter>, now: number): void {
        for (const [id, partyId] of this.membership) {
            const character = characters.get(id)
            if (
                this.disconnected.get(id)?.partyId === partyId &&
                character !== undefined &&
                !character.tags.has('state.retired') &&
                !character.tags.has('offline')
            ) {
                continue
            }
            if (shouldRemoveMember(character)) {
                this.leave(id, now)
            }
        }
        for (const [id, invitation] of this.invitations) {
            if (staleInvitation(invitation, characters, now)) {
                this.invitations.delete(id)
            }
        }
    }
}

export function transferPartyLeadership(
    actorId: string,
    party: PartyRecord | undefined,
    target: GameCharacter | undefined,
    invitations: Map<string, PartyInvitationSnapshot>,
    notices: NoticeStore
): [] {
    if (
        party?.leaderId !== actorId ||
        !party.members.has(actorId) ||
        target === undefined ||
        target.id === actorId ||
        !party.members.has(target.id) ||
        !available(target)
    ) {
        notices.set(actorId, authoredPhrase('party.transferUnavailable'))
        return []
    }
    party.leaderId = target.id
    for (const [id, invitation] of invitations) {
        if (invitation.fromId === actorId) {
            invitations.delete(id)
        }
    }
    const notice = authoredPhrase('party.leaderChanged', {
        player: target.nickname,
    })
    for (const id of party.members) {
        notices.set(id, notice)
    }
    return []
}

export function rewardPartyMembers(
    members: Set<string>,
    characters: ReadonlyMap<string, GameCharacter>
): string[] {
    return [...members].filter((id) => !shouldRemoveMember(characters.get(id)))
}

export function samePartyMembers(
    firstId: string,
    secondId: string,
    membership: ReadonlyMap<string, string>
): boolean {
    const partyId = membership.get(firstId)
    return partyId !== undefined && partyId === membership.get(secondId)
}

export function resolvePartyGroup(
    playerId: string,
    parties: ReadonlyMap<string, PartyRecord>,
    membership: ReadonlyMap<string, string>
): { key: string; members: Set<string> } {
    const party = parties.get(membership.get(playerId) ?? '')
    return party === undefined
        ? { key: `solo:${playerId}`, members: new Set([playerId]) }
        : { key: party.id, members: party.members }
}

export function partyContractGroup(
    actorId: string,
    parties: ReadonlyMap<string, PartyRecord>,
    membership: ReadonlyMap<string, string>
) {
    const group = resolvePartyGroup(actorId, parties, membership)
    return {
        ...group,
        leaderId: parties.get(group.key)?.leaderId ?? actorId,
    }
}

export function partyLeaderId(
    key: string,
    parties: ReadonlyMap<string, PartyRecord>
): string | undefined {
    return key.startsWith('solo:') ? key.slice(5) : parties.get(key)?.leaderId
}

export function partyContractRoster(
    instanceId: string,
    parties: ReadonlyMap<string, PartyRecord>,
    slots: ContractSlots
) {
    const key = slots.keyFor(instanceId) ?? ''
    const leaderId = partyLeaderId(key, parties)
    return {
        leaderId,
        members:
            parties.get(key)?.members ??
            new Set(leaderId === undefined ? [] : [leaderId]),
    }
}
