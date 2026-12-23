import {
    type AuthoredPhrase,
    authoredPhrase,
    type GameEventPayload,
    type PartyClientMessage,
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
    partyLeaderId,
    PartyRoster,
    resolvePartyGroup,
    rewardPartyMembers,
    samePartyMembers,
    transferPartyLeadership,
} from './partyMembership'
import { available, createPartySnapshot, guildContact } from './partyRules'
import type { QuestGoldAwarder } from './questRewards'
import { parkCart } from './worldCart'

export class PartyService {
    public readonly contractSlots = new ContractSlots()
    private readonly roster = new PartyRoster(() => this.guild)
    public readonly disconnect = this.roster.disconnect
    public readonly reconnected = this.roster.reconnected
    public readonly expireDisconnected = this.roster.expireDisconnected
    public readonly leave = this.roster.leave
    private readonly notices = new NoticeStore()
    private characters = new Map<string, GameCharacter>()
    private readonly guild: GuildService
    private currentNow = 0
    private nextParty = 1
    private nextInvitation = 1

    public constructor(
        private readonly awardGold: QuestGoldAwarder = () => ({
            ok: false,
            shares: [],
        }),
        private readonly options: {
            workers?: WorkerGuildGateway
            questRewards?: GuildRewardEnvironment
            canContact?: (actor: GameCharacter, npc: GameCharacter) => boolean
            scoutingLocationId?: (locationId: string) => string
        } = {}
    ) {
        this.guild = new GuildService(
            (key) => {
                const id = partyLeaderId(key, this.roster.parties)
                return id === undefined ? undefined : this.characters.get(id)
            },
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
        return partyContractGroup(
            actorId,
            this.roster.parties,
            this.roster.membership
        )
    }

    public contractRoster(instanceId: string) {
        return partyContractRoster(
            instanceId,
            this.roster.parties,
            this.contractSlots
        )
    }

    public rewardMembers(actorId: string): string[] {
        const { members } = this.groupFor(actorId)
        return rewardPartyMembers(members, this.characters)
    }

    public sameParty(firstId: string, secondId: string): boolean {
        return samePartyMembers(firstId, secondId, this.roster.membership)
    }

    public snapshot(playerId: string): PartySnapshot {
        const actor = this.characters.get(playerId)
        return createPartySnapshot(playerId, {
            parties: this.roster.parties,
            membership: this.roster.membership,
            invitations: this.roster.invitations,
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
                    this.roster.parties.get(message.partyId),
                    this.characters.get(message.targetId),
                    this.roster.invitations,
                    this.notices
                )
            case 'party_cancel':
                return this.tell(
                    actor.id,
                    cancelPartyInvitation(
                        this.roster.invitations,
                        message.invitationId,
                        actor.id
                    )
                )
            case 'party_leave':
                if (this.roster.membership.has(actor.id)) {
                    parkCart(actor)
                }
                this.leave(actor.id, now)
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
        this.roster.update(this.characters, now)
        for (const party of this.roster.parties.values()) {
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
                !this.roster.membership.has(character.id)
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

    public onPermanentDeaths(events: readonly GameEventPayload[]): void {
        for (const { kind, actorId } of events) {
            if (kind === 'permadeath' && actorId !== undefined) {
                this.leave(actorId, this.currentNow)
                this.guild.release(`solo:${actorId}`, this.currentNow)
                this.notices.delete(actorId)
            }
        }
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
                membership: this.roster.membership,
                parties: this.roster.parties,
                invitations: this.roster.invitations,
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
                invitations: this.roster.invitations,
                characters: this.characters,
                parties: this.roster.parties,
                membership: this.roster.membership,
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
        leader: (key: string) => this.roster.parties.get(key)?.leaderId,
        canContact: (actor: GameCharacter, issuer: GameCharacter) =>
            (this.options.canContact ?? guildContact)(actor, issuer),
        notices: this.notices,
    }

    private readonly guildAction = createPartyGuildAction(this.guildEnvironment)
    public readonly acceptBoardGuild = createBoardGuildAcceptance(
        this.guildEnvironment
    )

    private groupFor(playerId: string): { key: string; members: Set<string> } {
        return resolvePartyGroup(
            playerId,
            this.roster.parties,
            this.roster.membership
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
