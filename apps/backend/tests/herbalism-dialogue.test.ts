import {
    ARTISAN_STARS,
    authoredMessage,
    HERB_ITEM_IDS,
    HERB_KINDS,
    HERBALIST_MERCHANT_ID,
} from '@my-game-ratata/contracts'
import { afterEach, expect, it, vi } from 'vitest'

import { parseNpcAiConfig } from '../src/ai/config'
import type { GameRoomOptions } from '../src/ai/roomAi'
import type { GameCharacter } from '../src/game/character'
import { knowsHerbalism, recordHerbHarvest } from '../src/game/herbalism'
import { createItemInstance } from '../src/game/inventory'
import { RewardReservations } from '../src/game/rewardReservations'
import type { GameRoom } from '../src/game/room'
import { required } from './cityBellAiFixture'
import { controlledNpcProvider, npcReply } from './npcAiRuntimeFixture'
import { joinScenarioRoom, openScenarioRoom } from './scenarioRoomHelpers'

let activeRoom: GameRoom | undefined

afterEach(() => {
    activeRoom?.stop()
    activeRoom = undefined
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

function setup(ai?: GameRoomOptions['ai']) {
    const room = openScenarioRoom(ai)
    activeRoom = room
    const teacher = required(room.getCharacter(HERBALIST_MERCHANT_ID))
    const player = joinScenarioRoom(room, 'Ученица Златы')
    player.actor.position = { ...teacher.position }
    const wallet = room.adventureForWorkers().walletFor(player.actor.id)
    const open = () =>
        player.send({
            type: 'interact',
            targetId: teacher.id,
            service: 'herbalism',
        })
    const acceptId = () => required(wallet.dialogue?.choices[0]?.id)
    const declineId = () => required(wallet.dialogue?.choices[1]?.id)
    const confirm = (choiceId = acceptId()) =>
        player.send({ type: 'dialogue_choice', choiceId })
    return { room, teacher, player, wallet, open, acceptId, declineId, confirm }
}

function collectSamples(actor: GameCharacter): void {
    for (const kind of HERB_KINDS) {
        actor.inventory.push(createItemInstance(HERB_ITEM_IDS[kind]))
        recordHerbHarvest(actor, kind)
    }
}

it('requires both personal collection and carried samples at acceptance', () => {
    const f = setup()
    for (const kind of HERB_KINDS) {
        f.player.actor.inventory.push(createItemInstance(HERB_ITEM_IDS[kind]))
    }
    f.open()
    expect(f.wallet.dialogue).toBeNull()
    expect(f.wallet.noticeMessage).toEqual(
        authoredMessage('notice.herbalismSamples')
    )
    for (const kind of HERB_KINDS) {
        recordHerbHarvest(f.player.actor, kind)
    }
    const missing = required(f.player.actor.inventory.at(-1))
    f.open()
    expect(f.wallet.dialogue).toMatchObject({
        kind: 'herb_lesson',
        npcId: f.teacher.id,
        canTrade: false,
        choices: [{ label: 'Да' }, { label: 'Нет' }],
    })
    f.player.send({
        type: 'inventory_action',
        action: 'drop',
        itemInstanceId: missing.instanceId,
    })
    f.confirm()
    expect(knowsHerbalism(f.player.actor)).toBe(false)
    expect(f.wallet.dialogue).toBeNull()
    expect(f.wallet.noticeMessage).toEqual(
        authoredMessage('notice.herbalismSamples')
    )
})

it('ignores casual agreement and uses one-shot choices through the lesson dialogue', () => {
    const f = setup()
    collectSamples(f.player.actor)
    f.open()
    const declined = f.acceptId()
    f.player.send({ type: 'whisper', targetId: f.teacher.id, text: 'да' })
    expect(f.acceptId()).toBe(declined)
    expect(knowsHerbalism(f.player.actor)).toBe(false)
    f.confirm(f.declineId())
    expect(f.wallet.dialogue).toBeNull()
    f.open()
    expect(f.acceptId()).not.toBe(declined)
    f.confirm(declined)
    expect(knowsHerbalism(f.player.actor)).toBe(false)
    const accepted = f.acceptId()
    f.confirm(accepted)
    expect(knowsHerbalism(f.player.actor)).toBe(true)
    expect(
        f.player.actor.progression.constellations.opened.has(ARTISAN_STARS.root)
    ).toBe(true)
    expect(f.player.actor.inventory).toHaveLength(4)
    f.confirm(accepted)
    expect(f.player.actor.inventory).toHaveLength(4)
    expect(f.wallet.dialogue).toBeNull()
})

it('expires the offer at thirty seconds and binds it to its owner', () => {
    const f = setup()
    collectSamples(f.player.actor)
    f.open()
    const other = joinScenarioRoom(f.room, 'Соседка Златы')
    other.actor.position = { ...f.teacher.position }
    collectSamples(other.actor)
    other.send({
        type: 'interact',
        targetId: f.teacher.id,
        service: 'herbalism',
    })
    other.send({ type: 'dialogue_choice', choiceId: f.acceptId() })
    expect(knowsHerbalism(other.actor)).toBe(false)
    const now = f.room.gameplayNow()
    expect(f.wallet.dialogue).not.toBeNull()
    f.room
        .adventureForWorkers()
        .choose(
            f.player.actor,
            f.acceptId(),
            [f.teacher],
            f.room.navigationFor(f.player.actor),
            now + 30_000
        )
    expect(f.wallet.dialogue).toBeNull()
    expect(knowsHerbalism(f.player.actor)).toBe(false)
})

it('keeps reserved instances until release and groups the rest at the lesson', () => {
    const f = setup()
    collectSamples(f.player.actor)
    const { inventory } = f.player.actor
    const promised = createItemInstance(HERB_ITEM_IDS.healing)
    inventory.push(promised, createItemInstance(HERB_ITEM_IDS.healing))
    const reservations = new RewardReservations()
    expect(
        reservations.reserve(
            'herbalism-example',
            { inventory, wallet: f.wallet },
            0,
            [{ instanceId: promised.instanceId, quantity: 1 }]
        )
    ).toBe(true)
    f.open()
    f.confirm()
    expect(knowsHerbalism(f.player.actor)).toBe(true)
    expect(reservations.valid('herbalism-example')).toBe(true)
    expect(inventory).toContainEqual(promised)
    expect(inventory).toContainEqual(
        expect.objectContaining({ itemId: HERB_ITEM_IDS.healing, quantity: 2 })
    )
    expect(reservations.release('herbalism-example')).toBe(true)
    expect(inventory).toContainEqual(
        expect.objectContaining({ itemId: HERB_ITEM_IDS.healing, quantity: 3 })
    )
    expect(inventory).toHaveLength(4)
})

it('opens the same confirmation for a delivered structured NPC reply', async () => {
    const provider = controlledNpcProvider()
    const f = setup({
        provider,
        config: parseNpcAiConfig(
            {
                proactive: false,
                npcs: [{ actorId: HERBALIST_MERCHANT_ID, role: 'advisor' }],
            },
            true
        ),
    })
    collectSamples(f.player.actor)
    const ask = () =>
        f.player.send({
            type: 'whisper',
            targetId: f.teacher.id,
            text: 'Объясни, пожалуйста, как различать эти травы.',
        })
    ask()
    await vi.advanceTimersByTimeAsync(150)
    const cancelled = required(provider.turns[0])
    expect(cancelled.context.commandCapabilities?.serviceOffers).toContain(
        'herbalism'
    )
    f.player.send({ type: 'whisper_close' })
    cancelled.resolve(
        npcReply(null, { speech: 'Могу объяснить.', offerService: 'herbalism' })
    )
    await vi.advanceTimersByTimeAsync(350)
    expect(f.wallet.dialogue).toBeNull()
    ask()
    await vi.advanceTimersByTimeAsync(350)
    const current = required(provider.turns.at(-1))
    expect(current).not.toBe(cancelled)
    current.resolve(
        npcReply(null, { speech: 'Могу объяснить.', offerService: 'herbalism' })
    )
    await vi.advanceTimersByTimeAsync(150)
    expect(f.wallet.dialogue).toMatchObject({
        kind: 'herb_lesson',
        npcId: f.teacher.id,
    })
    expect(knowsHerbalism(f.player.actor)).toBe(false)
    f.confirm()
    expect(knowsHerbalism(f.player.actor)).toBe(true)
})
