import type { PartyClientMessage } from '@my-game-ratata/contracts'
import { describe, expect, it } from 'vitest'

import { AdventureService } from '../src/game/adventure'
import { GameCharacter } from '../src/game/character'
import {
    consumeInventoryItems,
    createItemInstance,
    transferInventoryItem,
} from '../src/game/inventory'
import { PartyService } from '../src/game/parties'
import { giveHearts } from './cityBellFixture'

describe('adventurer party consent and lifecycle', () => {
    it('requires the intended recipient to accept, expires invites, and permits refusal', () => {
        const setup = scenario()
        const [leader, member, stranger] = setup.players
        if (
            leader === undefined ||
            member === undefined ||
            stranger === undefined
        ) {
            throw new Error('Missing roster')
        }
        setup.command(leader, { targetId: member.id, type: 'party_invite' })
        const invitation = setup.party.snapshot(member.id).invitations[0]
        if (invitation === undefined) {
            throw new Error('Missing invitation')
        }
        setup.command(stranger, {
            accept: true,
            invitationId: invitation.id,
            type: 'party_answer',
        })
        expect(setup.party.snapshot(member.id).partyId).toBeNull()
        setup.command(member, {
            accept: false,
            invitationId: invitation.id,
            type: 'party_answer',
        })
        expect(setup.party.snapshot(member.id).partyId).toBeNull()
        setup.command(leader, { targetId: member.id, type: 'party_invite' })
        setup.party.update(setup.characters, 40_001)
        expect(setup.party.snapshot(member.id).invitations).toEqual([])
        expect(setup.party.snapshot(member.id).partyId).toBeNull()
    })

    it('limits membership to four and reserves invitations for the leader', () => {
        const setup = scenario(5)
        const leader = setup.first()
        for (const member of setup.players.slice(1, 4)) {
            setup.join(leader, member)
        }
        expect(setup.party.snapshot(leader.id).members).toHaveLength(4)
        const fifth = setup.players[4]
        const member = setup.players[1]
        if (fifth === undefined || member === undefined) {
            throw new Error('Missing roster')
        }
        setup.command(leader, { targetId: fifth.id, type: 'party_invite' })
        setup.command(member, { targetId: fifth.id, type: 'party_invite' })
        expect(setup.party.snapshot(fifth.id).invitations).toEqual([])
    })

    it('keeps downed friends for rescue, removes offline/permadead members, and transfers leadership', () => {
        const setup = scenario()
        const leader = setup.first()
        const member = setup.players[1]
        const offline = setup.players[2]
        if (member === undefined || offline === undefined) {
            throw new Error('Missing roster')
        }
        setup.join(leader, member)
        setup.join(leader, offline)
        member.applyDamage(member.hp, 10_000)
        offline.tags.add('offline')
        setup.party.update(setup.characters, 10_100)
        expect(
            setup.party.snapshot(leader.id).members.map((entry) => entry.id)
        ).toEqual([leader.id, member.id])
        setup.party.onPermanentDeaths([
            { actorId: leader.id, kind: 'permadeath' },
        ])
        expect(setup.party.snapshot(member.id).leaderId).toBe(member.id)
        expect(setup.party.snapshot(leader.id).partyId).toBeNull()
    })

    it.each(['far', 'different-location', 'offline', 'npc'] as const)(
        'rejects unavailable invite targets: %s',
        (reason) => {
            const setup = scenario()
            const leader = setup.first()
            const target = setup.players[1]
            if (target === undefined) {
                throw new Error('Missing target')
            }
            if (reason === 'far') {
                target.position.x += 241
            }
            if (reason === 'different-location') {
                target.locationId = 'map-0-0'
            }
            if (reason === 'offline') {
                target.tags.add('offline')
            }
            setup.command(leader, {
                targetId: reason === 'npc' ? setup.contact.id : target.id,
                type: 'party_invite',
            })
            expect(setup.party.snapshot(target.id).invitations).toEqual([])
        }
    )
})

describe('guild abandonment authority', () => {
    it('allows the living connected leader to abandon away from an unavailable clerk', () => {
        const setup = scenario(2)
        const leader = setup.first()
        const member = setup.players[1]
        if (member === undefined) {
            throw new Error('Missing member')
        }
        setup.join(leader, member)
        setup.command(leader, { type: 'guild_accept', questId: 'slime_hunt' })
        const instanceId =
            setup.party.snapshot(leader.id).activeJobs[0]?.instanceId ??
            'missing'
        leader.position.x += 500
        setup.contact.alive = false
        setup.command(leader, { type: 'guild_abandon', instanceId })
        expect(setup.party.snapshot(leader.id).activeJobs).toEqual([])
        expect(setup.party.snapshot(member.id).activeJobs).toEqual([])
        expect(setup.gold.snapshot(leader.id).gold).toBe(0)
    })

    it('rejects stale, foreign, nonleader and dead-actor abandonment requests', () => {
        const setup = scenario(3)
        const leader = setup.first()
        const member = setup.players[1]
        const stranger = setup.players[2]
        if (member === undefined || stranger === undefined) {
            throw new Error('Missing players')
        }
        setup.join(leader, member)
        setup.command(leader, { type: 'guild_accept', questId: 'slime_hunt' })
        const instanceId =
            setup.party.snapshot(leader.id).activeJobs[0]?.instanceId ??
            'missing'
        leader.position.x += 500
        setup.command(leader, { type: 'guild_abandon', instanceId: 'obsolete' })
        setup.command(member, { type: 'guild_abandon', instanceId })
        setup.command(stranger, { type: 'guild_abandon', instanceId })
        leader.applyDamage(leader.hp, 10_000)
        setup.command(leader, { type: 'guild_abandon', instanceId })
        expect(setup.party.snapshot(member.id).activeJobs[0]).toMatchObject({
            instanceId,
            status: 'active',
        })
        expect(setup.gold.snapshot(leader.id).gold).toBe(0)
    })
})

it('moves every active instance to a new party and keeps them for its remaining leader', () => {
    const setup = scenario(2)
    const leader = setup.first()
    const member = setup.players[1]
    if (member === undefined) {
        throw new Error('Missing party member')
    }
    for (const questId of ['slime_hunt', 'skeleton_hunt', 'slime_hunt']) {
        setup.command(leader, { type: 'guild_accept', questId })
    }
    const ids = setup.party
        .snapshot(leader.id)
        .activeJobs.map(({ instanceId }) => instanceId)
    expect(ids).toHaveLength(2)
    setup.join(leader, member)
    expect(
        setup.party
            .snapshot(member.id)
            .activeJobs.map(({ instanceId }) => instanceId)
    ).toEqual(ids)
    setup.command(leader, { type: 'party_leave' })
    expect(setup.party.snapshot(leader.id).activeJobs).toEqual([])
    expect(setup.party.snapshot(member.id).leaderId).toBe(member.id)
    expect(
        setup.party
            .snapshot(member.id)
            .activeJobs.map(({ instanceId }) => instanceId)
    ).toEqual(ids)
})

describe('guild reward choices', () => {
    it('locks submitter mode and rejects stale instance IDs without changing the current contract', () => {
        const setup = scenario(2)
        const leader = setup.first()
        const member = setup.players[1]
        if (member === undefined) {
            throw new Error('Missing member')
        }
        setup.join(leader, member)
        setup.command(leader, {
            type: 'guild_accept',
            questId: 'slime_hunt',
            rewardMode: 'submitter',
        })
        setup.command(leader, {
            type: 'guild_accept',
            questId: 'slime_hunt',
            rewardMode: 'party_equal',
        })
        giveHearts(leader)
        setup.command(leader, { type: 'guild_turn_in', instanceId: 'obsolete' })
        expect(leader.inventory).toHaveLength(3)
        expect(setup.gold.snapshot(leader.id).gold).toBe(0)
        expect(setup.party.snapshot(leader.id).activeJobs[0]?.rewardMode).toBe(
            'submitter'
        )
        setup.turnIn(leader)
        expect(leader.inventory).toHaveLength(0)
        expect(setup.gold.snapshot(leader.id).gold).toBe(30)
        expect(setup.gold.snapshot(member.id).gold).toBe(0)
    })

    it('lets someone paid a share later accept their own instance of the same static quest', () => {
        const setup = scenario(2)
        const leader = setup.first()
        const member = setup.players[1]
        if (member === undefined) {
            throw new Error('Missing member')
        }
        setup.join(leader, member)
        setup.command(leader, { type: 'guild_accept', questId: 'slime_hunt' })
        giveHearts(leader)
        setup.turnIn(leader)
        expect(setup.gold.snapshot(member.id).gold).toBe(15)
        setup.command(member, { type: 'party_leave' })
        setup.command(member, { type: 'guild_accept', questId: 'slime_hunt' })
        expect(setup.party.snapshot(member.id).activeJobs[0]?.status).toBe(
            'active'
        )
    })
})

describe('shared guild contracts', () => {
    it('takes three hearts from the leader once and splits one budget across the current roster', () => {
        const setup = scenario(4)
        const leader = setup.first()
        const [member, remote, downed] = setup.players.slice(1)
        if (
            member === undefined ||
            remote === undefined ||
            downed === undefined
        ) {
            throw new Error('Missing roster')
        }
        for (const player of [member, remote, downed]) {
            setup.join(leader, player)
        }
        giveHearts(leader, 4)
        setup.command(leader, { questId: 'slime_hunt', type: 'guild_accept' })
        remote.position.x += 500
        downed.applyDamage(downed.hp, 10_000)
        const job = setup.party.snapshot(leader.id).activeJobs[0]
        expect(job).toMatchObject({
            requiredItemId: 'slime_heart',
            progress: 3,
            status: 'ready',
        })
        expect(setup.party.snapshot(member.id).activeJobs).toEqual([job])
        expect(job?.participants.every((p) => p.contribution === 0)).toBe(true)
        const submit = {
            type: 'guild_turn_in',
            instanceId: job?.instanceId ?? '',
        } as const
        setup.command(leader, submit)
        expect(leader.inventory).toHaveLength(1)
        giveHearts(leader, 2)
        setup.command(leader, submit)
        expect(leader.inventory).toHaveLength(3)
        expect(setup.gold.snapshot(leader.id).gold).toBe(8)
        expect(setup.gold.snapshot(member.id).gold).toBe(8)
        expect(setup.gold.snapshot(remote.id).gold).toBe(7)
        expect(setup.gold.snapshot(downed.id).gold).toBe(7)
        setup.command(leader, { questId: 'slime_hunt', type: 'guild_accept' })
        expect(setup.party.snapshot(leader.id).activeJobs).toEqual([])
        expect(setup.party.questHistory('', leader.id)).toContainEqual(
            expect.objectContaining({
                id: 'slime_hunt',
                status: 'completed',
                progress: 3,
                receiptId: job?.instanceId,
            })
        )
    })

    it('includes late helpers without contribution and excludes members who left', () => {
        const setup = scenario()
        const leader = setup.first()
        const original = setup.players[1]
        const late = setup.players[2]
        if (original === undefined || late === undefined) {
            throw new Error('Missing roster')
        }
        setup.join(leader, original)
        setup.command(leader, {
            questId: 'skeleton_hunt',
            type: 'guild_accept',
        })
        setup.join(leader, late)
        const bone = createItemInstance('bone')
        late.inventory.push(bone)
        setup.command(original, { type: 'party_leave' })
        leader.inventory.push(createItemInstance('bone'))
        expect(setup.party.boardActiveJobs(leader.id)[0]).toMatchObject({
            requiredItemId: 'bone',
            progress: 1,
            goal: 2,
            status: 'active',
        })
        setup.turnIn(leader)
        expect(setup.gold.snapshot(leader.id).gold).toBe(0)
        expect(
            transferInventoryItem(
                late.inventory,
                leader.inventory,
                bone.instanceId
            )
        ).toBeDefined()
        setup.turnIn(leader)
        expect(leader.inventory).toHaveLength(0)
        expect(setup.gold.snapshot(leader.id).gold).toBe(20)
        expect(setup.gold.snapshot(original.id).gold).toBe(0)
        expect(setup.gold.snapshot(late.id).gold).toBe(20)
        expect(
            setup.party
                .questHistory('', leader.id)
                .find((job) => job.id === 'skeleton_hunt')
                ?.participants.find((entry) => entry.id === late.id)?.eligible
        ).toBe(true)
    })
})

it('refreshes the journal and issuer from free units on every read, without freezing readiness', () => {
    const setup = scenario()
    const leader = setup.first()
    giveHearts(leader)
    setup.command(leader, { questId: 'slime_hunt', type: 'guild_accept' })
    const check = (progress: number) => {
        const view = {
            progress,
            status: progress === 3 ? 'ready' : 'active',
        }
        expect(setup.party.snapshot(leader.id).activeJobs[0]).toMatchObject(
            view
        )
        expect(
            setup.party.questHistory(setup.contact.id, leader.id)[0]
        ).toMatchObject(view)
    }
    check(3)
    expect(consumeInventoryItems(leader.inventory, { slime_heart: 1 })).toBe(
        true
    )
    check(2)
    const held = createItemInstance('slime_heart')
    leader.inventory.push(held)
    check(3)
    const reservations = setup.gold.questFunding.reservations
    expect(
        reservations.reserve(
            'other-quest',
            {
                wallet: setup.gold.walletFor(leader.id),
                inventory: leader.inventory,
            },
            0,
            [{ instanceId: held.instanceId, quantity: 1 }]
        )
    ).toBe(true)
    check(2)
    setup.turnIn(leader)
    expect(leader.inventory).toHaveLength(3)
    expect(setup.gold.snapshot(leader.id).gold).toBe(0)
    giveHearts(leader, 1)
    check(3)
    setup.turnIn(leader)
    expect(leader.inventory).toEqual([held])
    expect(reservations.valid('other-quest')).toBe(true)
    expect(setup.gold.snapshot(leader.id).gold).toBe(30)
})

describe('guild exploration and contacts', () => {
    it('requires actual exploration but splits the budget with the current roster', () => {
        const setup = scenario()
        const leader = setup.first()
        const explorer = setup.players[1]
        const camper = setup.players[2]
        if (explorer === undefined || camper === undefined) {
            throw new Error('Missing roster')
        }
        setup.join(leader, explorer)
        setup.join(leader, camper)
        setup.command(leader, {
            questId: 'survey_frontier',
            type: 'guild_accept',
        })
        setup.party.update(setup.characters, 10_100)
        expect(setup.party.snapshot(leader.id).activeJobs[0]?.progress).toBe(0)
        explorer.locationId = 'map-1-1'
        setup.party.update(setup.characters, 10_200)
        setup.party.update(setup.characters, 10_250)
        expect(setup.party.snapshot(leader.id).activeJobs[0]?.progress).toBe(1)
        leader.locationId = 'map-1-0'
        setup.party.update(setup.characters, 10_300)
        explorer.locationId = 'map-2-0'
        setup.party.update(setup.characters, 10_400)
        leader.locationId = setup.contact.locationId
        setup.turnIn(leader)
        expect(setup.gold.snapshot(leader.id).gold).toBe(12)
        expect(setup.gold.snapshot(explorer.id).gold).toBe(12)
        expect(setup.gold.snapshot(camper.id).gold).toBe(11)
    })

    it('uses real nearby guild NPCs, leader authority, and solo contracts', () => {
        const setup = scenario()
        const leader = setup.first()
        const member = setup.players[1]
        if (member === undefined) {
            throw new Error('Missing member')
        }
        setup.join(leader, member)
        setup.command(member, { questId: 'slime_hunt', type: 'guild_accept' })
        expect(setup.party.snapshot(leader.id).activeJobs).toEqual([])
        leader.position.x += 65
        setup.command(leader, { questId: 'slime_hunt', type: 'guild_accept' })
        expect(setup.party.snapshot(leader.id).activeJobs).toEqual([])
        leader.position.x -= 65
        setup.command(leader, { type: 'party_leave' })
        setup.command(leader, { questId: 'slime_hunt', type: 'guild_accept' })
        expect(setup.party.snapshot(leader.id).activeJobs[0]?.id).toBe(
            'slime_hunt'
        )
    })
})

function scenario(count = 3) {
    const gold = new AdventureService()
    const party = new PartyService(gold.grantQuestGoldOnce)
    const players = Array.from(
        { length: count },
        (_, index) =>
            new GameCharacter({
                archetype: 'human',
                controllerKind: 'network_player',
                id: `hero-${String(index)}`,
                nickname: `Hero ${String(index)}`,
                spawnPosition: { x: 80, y: 80 },
            })
    )
    const contact = new GameCharacter({
        archetype: 'human',
        controllerKind: 'scripted',
        faction: 'peaceful',
        id: 'npc_merchant_1',
        nickname: 'Guild keeper',
        spawnPosition: { x: 80, y: 80 },
    })
    const characters = [...players, contact]
    const command = (actor: GameCharacter, message: PartyClientMessage) =>
        party.handle(actor, message, characters, 10_000)
    const join = (leader: GameCharacter, target: GameCharacter) => {
        command(leader, { targetId: target.id, type: 'party_invite' })
        const invitation = party
            .snapshot(target.id)
            .invitations.find((entry) => entry.toId === target.id)
        if (invitation === undefined) {
            throw new Error('Missing invitation')
        }
        command(target, {
            accept: true,
            invitationId: invitation.id,
            type: 'party_answer',
        })
    }
    party.update(characters, 10_000)
    return {
        gold,
        party,
        players,
        contact,
        characters,
        command,
        turnIn: (actor: GameCharacter) =>
            command(actor, {
                type: 'guild_turn_in',
                instanceId:
                    party.snapshot(actor.id).activeJobs[0]?.instanceId ??
                    'missing',
            }),
        join,
        first: () => {
            const first = players[0]
            if (first === undefined) {
                throw new Error('Missing leader')
            }
            return first
        },
    }
}
