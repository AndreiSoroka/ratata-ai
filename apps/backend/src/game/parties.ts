import {
    type AuthoredPhrase,
    authoredPhrase,
    type GameEventPayload,
    type PartyClientMessage,
    type PartyInvitationSnapshot,
    type PartySnapshot,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { ContractSlots } from './contractSlots'
import {
    type GuildRewardEnvironment,
    GuildService,
    type WorkerGuildGateway,
} from './guild'
import type { NavigationService } from './navigation'
import { NoticeStore } from './notices'
import { answerPartyInvitation } from './partyAnswers'
import {
    createBoardGuildAcceptance,
    createPartyGuildAction,
    partyGuildContact,
} from './partyGuildCommands'
import { cancelPartyInvitation, inviteToParty } from './partyInvitations'
import {
    partyContractGroup,
    partyContractRoster,
    removePartyMember,
    resolvePartyGroup,
    rewardPartyMembers,
    samePartyMembers,
    transferPartyLeadership,
} from './partyMembership'
import {
    available,
    createPartySnapshot,
    guildContact,
    type PartyRecord,
    shouldRemoveMember,
    staleInvitation,
} from './partyRules'
import type { QuestGoldAwarder } from './questRewards'
import { parkCart } from './worldCart'

export class PartyService {
    public readonly contractSlots = new ContractSlots()
    private readonly parties = new Map<string, PartyRecord>()
    private readonly membership = new Map<string, string>()
    private readonly invitations = new Map<string, PartyInvitationSnapshot>()
    private readonly notices = new NoticeStore()
    private characters = new Map<string, GameCharacter>()
    private readonly guild: GuildService
    private currentNow = 0
    private nextParty = 1
    private nextInvitation = 1

    public constructor(
        private awardGold: QuestGoldAwarder = () => ({ ok: false, shares: [] }),
        private readonly options: {
            workers?: WorkerGuildGateway
            questRewards?: GuildRewardEnvironment
            canContact?: (actor: GameCharacter, npc: GameCharacter) => boolean
            scoutingLocationId?: (locationId: string) => string
        } = {}
    ) {
        this.guild = new GuildService(
            options.workers,
            this.contractSlots,
            options.questRewards
        )
    }

    public readonly stop = () => this.guild.stop()

    public readonly questHistory = (issuerId: string, recipientId: string) =>
        this.guild.conversation(
            issuerId,
            recipientId,
            this.groupFor(recipientId).key
        )

    public readonly boardDefinitions = (actorId: string) => {
        const { key, leaderId } = this.contractGroup(actorId)
        return this.guild.definitions(leaderId, key)
    }

    public readonly boardActiveJobs = (actorId: string) =>
        this.guild.snapshots(this.groupFor(actorId).key)

    public contractGroup(actorId: string) {
        return partyContractGroup(actorId, this.parties, this.membership)
    }

    public contractRoster(instanceId: string) {
        return partyContractRoster(instanceId, this.parties, this.contractSlots)
    }

    public rewardMembers(actorId: string): string[] {
        const { members } = this.groupFor(actorId)
        return rewardPartyMembers(members, this.characters)
    }

    public sameParty(firstId: string, secondId: string): boolean {
        return samePartyMembers(firstId, secondId, this.membership)
    }

    public snapshot(playerId: string): PartySnapshot {
        const actor = this.characters.get(playerId)
        return createPartySnapshot(playerId, {
            parties: this.parties,
            membership: this.membership,
            invitations: this.invitations,
            notices: this.notices,
            characters: this.characters,
            guild: this.guild,
            contact:
                actor === undefined
                    ? undefined
                    : partyGuildContact(
                          this.guildEnvironment,
                          actor,
                          this.currentNow
                      ),
        })
    }

    public handle(
        actor: GameCharacter,
        message: PartyClientMessage,
        characters: Iterable<GameCharacter>,
        now: number,
        navigation?: NavigationService
    ): GameEventPayload[] {
        this.update(characters, now)
        if (!available(actor)) {
            return this.tell(actor.id, authoredPhrase('party.actorUnavailable'))
        }
        switch (message.type) {
            case 'party_invite':
                return this.invite(actor, message.targetId, now, navigation)
            case 'party_answer':
                return this.answer(actor, message, now)
            case 'party_transfer_leadership':
                return transferPartyLeadership(
                    actor.id,
                    this.parties.get(message.partyId),
                    this.characters.get(message.targetId),
                    this.invitations,
                    this.notices
                )
            case 'party_cancel':
                return this.tell(
                    actor.id,
                    cancelPartyInvitation(
                        this.invitations,
                        message.invitationId,
                        actor.id
                    )
                )
            case 'party_leave':
                if (this.membership.has(actor.id)) {
                    parkCart(actor)
                }
                this.remove(actor.id)
                return this.tell(actor.id, authoredPhrase('party.left'))
            case 'guild_accept':
            case 'guild_turn_in':
            case 'guild_report':
            case 'guild_abandon':
                return this.guildAction(actor, message, now)
        }
    }

    public update(
        characters: Iterable<GameCharacter>,
        now: number
    ): GameEventPayload[] {
        this.currentNow = now
        this.characters = new Map(
            [...characters].map((character) => [character.id, character])
        )
        for (const playerId of this.membership.keys()) {
            const character = this.characters.get(playerId)
            if (shouldRemoveMember(character)) {
                this.remove(playerId)
            }
        }
        for (const [id, invitation] of this.invitations) {
            if (staleInvitation(invitation, this.characters, now)) {
                this.invitations.delete(id)
            }
        }
        for (const party of this.parties.values()) {
            this.guild.update(
                party.id,
                party.members,
                this.characters,
                this.options.scoutingLocationId
            )
        }
        for (const character of this.characters.values()) {
            if (
                character.controllerKind === 'network_player' &&
                !this.membership.has(character.id)
            ) {
                this.guild.update(
                    `solo:${character.id}`,
                    new Set([character.id]),
                    this.characters,
                    this.options.scoutingLocationId
                )
            }
        }
        return []
    }

    public observe(
        events: GameEventPayload[],
        findCharacter: (id: string) => GameCharacter | undefined,
        awardGold?: QuestGoldAwarder
    ): GameEventPayload[] {
        if (awardGold !== undefined) {
            this.awardGold = awardGold
        }
        for (const event of events) {
            if (event.kind === 'permadeath' && event.actorId !== undefined) {
                this.remove(event.actorId)
                this.guild.release(`solo:${event.actorId}`, this.currentNow)
                this.notices.delete(event.actorId)
            }
        }
        this.guild.observe(events, findCharacter, (id) => this.groupFor(id))
        return []
    }

    private invite(
        actor: GameCharacter,
        targetId: string,
        now: number,
        navigation?: NavigationService
    ): GameEventPayload[] {
        const error = inviteToParty(
            actor,
            targetId,
            now,
            {
                characters: this.characters,
                membership: this.membership,
                parties: this.parties,
                invitations: this.invitations,
                guild: this.guild,
                newPartyId: () => `party_${String(this.nextParty++)}`,
                newInvitationId: () =>
                    `invitation_${String(this.nextInvitation++)}`,
            },
            navigation
        )
        return this.tell(actor.id, error)
    }

    private answer(
        actor: GameCharacter,
        message: Extract<PartyClientMessage, { type: 'party_answer' }>,
        now: number
    ): GameEventPayload[] {
        const { invitationId, accept } = message
        return this.tell(
            actor.id,
            answerPartyInvitation(actor, invitationId, accept, now, {
                invitations: this.invitations,
                characters: this.characters,
                parties: this.parties,
                membership: this.membership,
                guild: this.guild,
                notices: this.notices,
            })
        )
    }

    private readonly guildEnvironment = {
        guild: () => this.guild,
        group: (id: string) => this.groupFor(id),
        characters: () => this.characters,
        award: () => this.awardGold,
        leader: (key: string) => this.parties.get(key)?.leaderId,
        canContact: (actor: GameCharacter, issuer: GameCharacter) =>
            (this.options.canContact ?? guildContact)(actor, issuer),
        notices: this.notices,
    }

    private readonly guildAction = createPartyGuildAction(this.guildEnvironment)
    public readonly acceptBoardGuild = createBoardGuildAcceptance(
        this.guildEnvironment
    )

    private groupFor(playerId: string): { key: string; members: Set<string> } {
        return resolvePartyGroup(playerId, this.parties, this.membership)
    }

    private remove(playerId: string): void {
        removePartyMember(
            playerId,
            this.parties,
            this.membership,
            this.guild,
            this.invitations,
            this.currentNow
        )
    }

    private tell(
        playerId: string,
        notice?: AuthoredPhrase
    ): GameEventPayload[] {
        if (notice !== undefined) {
            this.notices.set(playerId, notice)
        }
        return []
    }
}
