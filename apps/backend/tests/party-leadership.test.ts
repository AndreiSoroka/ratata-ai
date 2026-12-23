import type { PartyClientMessage } from '@my-game-ratata/contracts'
import { expect, it, vi } from 'vitest'

import { GameCharacter } from '../src/game/character'
import { GuildJobLifecycle } from '../src/game/guildJobLifecycle'
import { parseClientMessage } from '../src/game/messages'
import { giveHearts } from './cityBellFixture'
import { npcQuestFixture } from './npcQuestFixture'

function setup() {
    const f = npcQuestFixture()
    const { player, friend, parties, characters } = f
    const outsider = new GameCharacter({
        id: 'outsider',
        nickname: 'Outsider',
        archetype: 'human',
        controllerKind: 'network_player',
        spawnPosition: { ...player.position },
    })
    characters.set(outsider.id, outsider)
    const command = (
        actor: GameCharacter,
        message: PartyClientMessage,
        now = 22
    ) => parties.handle(actor, message, characters.values(), now)
    command(player, { type: 'party_invite', targetId: friend.id }, 0)
    command(
        friend,
        {
            type: 'party_answer',
            invitationId: parties.snapshot(friend.id).invitations[0]?.id ?? '',
            accept: true,
        },
        1
    )
    const partyId = parties.snapshot(player.id).partyId
    if (partyId === null) {
        throw new Error('Missing party')
    }
    const transfer = {
        type: 'party_transfer_leadership',
        partyId,
        targetId: friend.id,
    } as const
    return { ...f, command, transfer, outsider }
}

it('parses both identifiers and ignores any client-supplied actor', () => {
    const message = {
        type: 'party_transfer_leadership',
        partyId: 'p',
        targetId: 'friend',
    }
    expect(
        parseClientMessage(JSON.stringify({ ...message, actorId: 'forged' }))
    ).toEqual({ message })
    for (const invalid of [undefined, '', false, 1, 'a'.repeat(101)]) {
        for (const key of ['targetId', 'partyId']) {
            expect(
                parseClientMessage(
                    JSON.stringify({ ...message, [key]: invalid })
                ).error
            ).toBeDefined()
        }
    }
})

it('transfers leadership across locations, cancels old invitations and rejects replays', () => {
    const { parties, player, friend, outsider, command, transfer } = setup()
    command(player, { type: 'party_invite', targetId: outsider.id })
    const invitation = parties.snapshot(outsider.id).invitations[0]
    expect(invitation).toBeDefined()
    friend.locationId = 'map-0-0'
    const before = parties.snapshot(player.id)
    command(player, transfer)
    const after = parties.snapshot(friend.id)
    expect(after).toMatchObject({
        partyId: before.partyId,
        leaderId: friend.id,
        members: before.members,
        noticeMessage: {
            key: 'authored.party.leaderChanged',
            params: { player: friend.nickname },
        },
    })
    expect(parties.snapshot(player.id).invitations).toEqual([])
    expect(parties.snapshot(outsider.id).invitations).toEqual([])
    command(outsider, {
        type: 'party_answer',
        invitationId: invitation?.id ?? '',
        accept: true,
    })
    expect(parties.snapshot(outsider.id).partyId).toBeNull()
    command(player, transfer)
    expect(parties.snapshot(player.id).noticeMessage?.key).toBe(
        'authored.party.transferUnavailable'
    )
    expect(parties.snapshot(friend.id)).toEqual(after)
})

it('rechecks trophies in the new leader’s bag without changing the contract or payout mode', () => {
    const { parties, player, friend, issuer, command, transfer, adventure } =
        setup()
    giveHearts(player)
    giveHearts(friend, 2)
    command(player, {
        type: 'guild_accept',
        questId: 'slime_hunt',
        rewardMode: 'submitter',
    })
    const job = parties.snapshot(friend.id).activeJobs[0]
    if (job === undefined) {
        throw new Error('Missing guild delivery')
    }
    expect(job).toMatchObject({ progress: 3, status: 'ready' })
    command(player, transfer)
    const current = { ...job, progress: 2, status: 'active' }
    expect(parties.snapshot(player.id).activeJobs).toEqual([current])
    expect(parties.questHistory(issuer.id, friend.id)).toEqual([current])
    const submit = {
        type: 'guild_turn_in',
        instanceId: job.instanceId,
    } as const
    command(player, submit)
    command(friend, submit)
    expect(player.inventory).toHaveLength(3)
    expect(friend.inventory).toHaveLength(2)
    expect(adventure.walletFor(player.id).gold).toBe(0)
    expect(adventure.walletFor(friend.id).gold).toBe(0)
    giveHearts(friend, 1)
    command(friend, submit)
    expect(player.inventory).toHaveLength(3)
    expect(friend.inventory).toHaveLength(0)
    expect(adventure.walletFor(friend.id).gold).toBe(job.rewardGold)
    expect(parties.questHistory(issuer.id, player.id)[0]).toMatchObject({
        status: 'completed',
        progress: 3,
        receiptId: job.instanceId,
    })
})

it('keeps partially explored land and pays the new submitter only once', () => {
    const {
        parties,
        characters,
        player,
        friend,
        issuer,
        command,
        transfer,
        adventure,
    } = setup()
    command(
        player,
        {
            type: 'guild_accept',
            questId: 'survey_frontier',
            rewardMode: 'submitter',
        },
        20
    )
    friend.locationId = 'map-1-1'
    parties.update(characters.values(), 21)
    const job = parties.snapshot(player.id).activeJobs[0]
    if (job === undefined) {
        throw new Error('Missing survey')
    }
    expect(job).toMatchObject({
        progress: 1,
        status: 'active',
        rewardMode: 'submitter',
    })
    command(player, transfer)
    expect(parties.snapshot(friend.id).activeJobs).toEqual([job])

    friend.locationId = 'map-1-0'
    parties.update(characters.values(), 23)
    friend.locationId = 'map-2-0'
    parties.update(characters.values(), 24)
    friend.locationId = issuer.locationId
    const submit = {
        type: 'guild_turn_in',
        instanceId: job.instanceId,
    } as const
    command(player, submit, 25)
    expect(parties.snapshot(friend.id).activeJobs[0]?.status).toBe('ready')
    command(friend, submit, 26)
    command(friend, submit, 27)
    expect(adventure.walletFor(player.id).gold).toBe(0)
    expect(adventure.walletFor(friend.id).gold).toBe(job.rewardGold)
})

it('preserves completed objectives and the locked payout mode while transferring quest rights', () => {
    const f = setup()
    const { player, friend, parties, transfer, command } = f
    const instanceId = f.accept(f.draft({ rewardGold: 12 }), 'party_equal')
    f.service.inspect(friend.id, f.merchant.id, 'inspect-before-transfer')
    f.service.update(21)
    const before = f.service.snapshot(player.id, 21).quests
    expect(before).toContainEqual(
        expect.objectContaining({
            instanceId,
            status: 'ready',
            rewardMode: 'party_equal',
        })
    )
    command(player, transfer)
    expect(f.service.snapshot(player.id, 22).quests).toEqual(before)
    expect(parties.contractRoster(instanceId).leaderId).toBe(friend.id)
    expect(f.turnIn(instanceId).accepted).toBe(false)
    expect(f.adventure.walletFor(player.id).gold).toBe(0)
    for (const now of [31, 32]) {
        expect(
            f.service.handle(
                friend,
                { type: 'npc_quest_turn_in', instanceId },
                now
            ).accepted
        ).toBe(true)
        expect(f.adventure.walletFor(player.id).gold).toBe(6)
        expect(f.adventure.walletFor(friend.id).gold).toBe(6)
    }
    const accept = { type: 'guild_accept', questId: 'slime_hunt' } as const
    command(player, accept, 33)
    expect(parties.snapshot(player.id).activeJobs).toHaveLength(0)
    command(friend, accept, 34)
    expect(parties.snapshot(player.id).activeJobs[0]?.id).toBe(accept.questId)
})

it('rejects forged party, non-leader, self and outsider targets without cancelling invitations', () => {
    const { player, friend, outsider, command, transfer, parties } = setup()
    command(player, { type: 'party_invite', targetId: outsider.id })
    command(friend, { ...transfer, targetId: player.id })
    command(outsider, transfer)
    command(player, { ...transfer, partyId: 'stale' })
    command(player, { ...transfer, targetId: player.id })
    command(player, { ...transfer, targetId: outsider.id })
    expect(parties.snapshot(player.id).leaderId).toBe(player.id)
    expect(parties.snapshot(outsider.id).invitations).toHaveLength(1)
    expect(parties.snapshot(friend.id).noticeMessage?.key).toBe(
        'authored.party.transferUnavailable'
    )
})

it.each(['standing', 'downed'])(
    'retains the %s leader through a short outage and cancels invitations',
    (state) => {
        const {
            parties,
            player,
            friend,
            outsider,
            command,
            transfer,
            characters,
        } = setup()
        command(player, { type: 'party_invite', targetId: outsider.id })
        expect(parties.snapshot(outsider.id).invitations).toHaveLength(1)
        player.connected = false
        parties.disconnect(player.id, 1000)
        expect(parties.snapshot(outsider.id).invitations).toHaveLength(0)
        if (state === 'downed') {
            player.applyDamage(player.hp, 30)
        }
        parties.update(characters.values(), 31)
        parties.expireDisconnected(10_999, 31)
        expect(parties.snapshot(friend.id)).toMatchObject({
            partyId: transfer.partyId,
            leaderId: player.id,
            members: [
                { id: player.id, online: false },
                { id: friend.id, online: true },
            ],
        })
        player.connected = true
        parties.reconnected(player.id)
        parties.expireDisconnected(11_000, 32)
        parties.update(characters.values(), 32)
        expect(parties.snapshot(player.id)).toMatchObject({
            partyId: transfer.partyId,
            leaderId: player.id,
        })
    }
)

it('keeps the original deadline after a failed return and transfers leadership at exactly ten seconds', () => {
    const {
        parties,
        player,
        friend,
        command,
        characters,
        transfer,
        adventure,
    } = setup()
    giveHearts(friend)
    command(player, { type: 'guild_accept', questId: 'slime_hunt' })
    const job = parties.snapshot(friend.id).activeJobs[0]
    if (job === undefined) {
        throw new Error('Missing guild delivery')
    }
    const turnIn = {
        type: 'guild_turn_in',
        instanceId: job.instanceId,
    } as const
    player.connected = false
    parties.disconnect(player.id, 2000)
    parties.update(characters.values(), 50)
    parties.disconnect(player.id, 8000)
    parties.expireDisconnected(11_999, 50)
    command(friend, turnIn, 50)
    expect(parties.snapshot(friend.id).noticeMessage?.key).toBe(
        'authored.party.guildLeaderOnly'
    )
    expect(friend.inventory).toHaveLength(3)
    parties.expireDisconnected(12_000, 50)
    expect(parties.snapshot(friend.id)).toMatchObject({
        partyId: transfer.partyId,
        leaderId: friend.id,
    })
    player.connected = true
    parties.reconnected(player.id)
    expect(parties.snapshot(player.id).partyId).toBeNull()
    command(friend, turnIn, 51)
    expect(adventure.walletFor(friend.id).gold).toBe(job.rewardGold)
    expect(adventure.walletFor(player.id).gold).toBe(0)
})

it('releases the last reserved seat once against gameplay time even when the world is paused', () => {
    const { parties, player, friend, transfer } = setup()
    const release = vi.spyOn(GuildJobLifecycle.prototype, 'release')
    try {
        for (const actor of [player, friend]) {
            actor.connected = false
            parties.disconnect(actor.id, 30_000)
        }
        parties.expireDisconnected(39_999, 40)
        expect(release).not.toHaveBeenCalled()
        parties.expireDisconnected(40_000, 40)
        parties.expireDisconnected(50_000, 40)
        expect(release).toHaveBeenCalledExactlyOnceWith(transfer.partyId, 40)
        expect(parties.snapshot(player.id).partyId).toBeNull()
        expect(parties.snapshot(friend.id).partyId).toBeNull()
    } finally {
        release.mockRestore()
    }
})

it.each(['logout', 'permadeath'])(
    'frees a retained seat immediately on %s and never transfers it by nickname',
    (reason) => {
        const { parties, player, friend, characters } = setup()
        player.connected = false
        parties.disconnect(player.id, 0)
        if (reason === 'permadeath') {
            parties.onPermanentDeaths([
                { kind: 'permadeath', actorId: player.id },
            ])
        } else {
            parties.leave(player.id, 10)
        }
        expect(parties.snapshot(player.id).partyId).toBeNull()
        expect(parties.snapshot(friend.id).leaderId).toBe(friend.id)
        characters.delete(player.id)
        const next = new GameCharacter({
            id: 'another-life',
            nickname: player.nickname,
            archetype: 'human',
            controllerKind: 'network_player',
            spawnPosition: { ...player.position },
        })
        characters.set(next.id, next)
        parties.reconnected(next.id)
        parties.update(characters.values(), 11)
        expect(parties.snapshot(next.id).partyId).toBeNull()
    }
)

it('retains earlier survey credit but does not count new locations visited by a disconnected character', () => {
    const { parties, player, friend, command, characters } = setup()
    command(player, { type: 'guild_accept', questId: 'survey_frontier' })
    friend.locationId = 'map-1-1'
    parties.update(characters.values(), 23)
    const before = parties.snapshot(player.id).activeJobs
    expect(before[0]?.progress).toBe(1)
    friend.connected = false
    parties.disconnect(friend.id, 0)
    friend.locationId = 'map-1-0'
    parties.update(characters.values(), 24)
    expect(parties.snapshot(player.id).activeJobs).toEqual(before)
    friend.locationId = player.locationId
    friend.connected = true
    parties.reconnected(friend.id)
    parties.update(characters.values(), 25)
    expect(parties.snapshot(friend.id).activeJobs).toEqual(before)
    friend.locationId = 'map-1-0'
    parties.update(characters.values(), 26)
    expect(parties.snapshot(friend.id).activeJobs[0]?.progress).toBe(2)
})

it.each(['downed', 'disconnected', 'left', 'leader downed'])(
    'refuses a stale transfer after %s',
    (reason) => {
        const { player, friend, command, transfer, parties } = setup()
        if (reason === 'downed') {
            friend.applyDamage(friend.hp, 21)
        }
        if (reason === 'disconnected') {
            friend.tags.add('offline')
        }
        if (reason === 'left') {
            command(friend, { type: 'party_leave' }, 21)
        }
        if (reason === 'leader downed') {
            player.applyDamage(player.hp, 21)
        }
        command(player, transfer)
        expect(parties.snapshot(player.id).leaderId).toBe(player.id)
        expect(parties.snapshot(player.id).noticeMessage?.key).toBe(
            reason === 'leader downed'
                ? 'authored.party.actorUnavailable'
                : 'authored.party.transferUnavailable'
        )
    }
)

it.each(['expiry', 'party_leave'])(
    'promotes a connected third member on %s and keeps the second seat reserved',
    (reason) => {
        const { player, friend, outsider, parties, command, transfer } = setup()
        command(player, { type: 'party_invite', targetId: outsider.id })
        command(outsider, {
            type: 'party_answer',
            invitationId:
                parties.snapshot(outsider.id).invitations[0]?.id ?? '',
            accept: true,
        })
        expect(parties.snapshot(outsider.id).members).toHaveLength(3)
        if (reason === 'expiry') {
            player.connected = false
            parties.disconnect(player.id, 1000)
        }
        friend.connected = false
        parties.disconnect(friend.id, 6000)
        if (reason === 'expiry') {
            parties.expireDisconnected(11_000, 30)
        } else {
            command(player, { type: 'party_leave' }, 30)
        }

        expect(parties.snapshot(outsider.id)).toMatchObject({
            partyId: transfer.partyId,
            leaderId: outsider.id,
        })
        friend.connected = true
        parties.reconnected(friend.id)
        parties.expireDisconnected(16_000, 40)
        expect(parties.snapshot(friend.id).leaderId).toBe(outsider.id)
        expect(parties.snapshot(friend.id).members).toHaveLength(2)
    }
)

it('keeps a successor when every remaining member is temporarily disconnected', () => {
    const { player, friend, parties, command } = setup()
    friend.connected = false
    parties.disconnect(friend.id, 1000)
    command(player, { type: 'party_leave' })
    expect(parties.snapshot(friend.id).leaderId).toBe(friend.id)
})
