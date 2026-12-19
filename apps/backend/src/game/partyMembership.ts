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
} from './partyRules'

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

export function removePartyMember(
    playerId: string,
    parties: Map<string, PartyRecord>,
    membership: Map<string, string>,
    guild: GuildService,
    invitations: Map<string, PartyInvitationSnapshot>,
    now = 0
): void {
    const party = parties.get(membership.get(playerId) ?? '')
    if (party !== undefined) {
        party.members.delete(playerId)
        guild.removeMember(party.id, playerId)
        guild.refreshGroup(party.id, party.members)
        if (party.members.size === 0) {
            guild.release(party.id, now)
            parties.delete(party.id)
        } else if (party.leaderId === playerId) {
            party.leaderId = [...party.members][0] ?? ''
        }
    }
    membership.delete(playerId)
    cancelPartyInvitations(invitations, playerId)
}
