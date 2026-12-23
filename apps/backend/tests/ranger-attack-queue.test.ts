import {
    ABILITY_DEFINITIONS,
    CENTER_LOCATION_ID,
    type ClientMessage,
} from '@my-game-ratata/contracts'
import { afterEach, expect, it, vi } from 'vitest'

import { snapshotControl } from '../src/game/characterControl'
import { NavigationService } from '../src/game/navigation'
import { GameRoom } from '../src/game/room'
import { roomTickMs } from '../src/game/roomLoop'
import { joinScenarioRoom } from './scenarioRoomHelpers'

const targetId = 'ranger-queue:dummy'
let room: GameRoom | undefined

afterEach(() => {
    room?.stop()
    room = undefined
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

function setup(distance: number, armed = false) {
    vi.stubGlobal('Bun', { env: {} })
    vi.useFakeTimers()
    vi.setSystemTime(1000)
    vi.spyOn(Math, 'random').mockReturnValue(0.9)
    const navigation = new NavigationService({
        id: CENTER_LOCATION_ID,
        width: 20,
        height: 20,
        tileWidth: 16,
        tileHeight: 16,
        solid: Array<boolean>(400).fill(false),
        solidLayerNames: [],
        training: {
            areas: [],
            targets: [
                {
                    id: targetId,
                    areaId: 'ranger-queue',
                    locationId: CENTER_LOCATION_ID,
                    position: { x: 100 + distance, y: 100 },
                    visualId: 'training_dummy',
                },
            ],
        },
    })
    room = new GameRoom(navigation)
    room.start()
    const { actor, send, sent, socket } = joinScenarioRoom(
        room,
        'Ranger queue',
        'ranger'
    )
    expect(actor.equipment.weapon?.itemId).toBe('slingshot')
    actor.position = { x: 100, y: 100 }
    const knife = { kind: 'attack', targetId, once: true } as const
    if (!armed) {
        send({ type: 'equipment_action', action: 'unequip', slot: 'weapon' })
    }
    vi.advanceTimersByTime(1_100)
    send({ type: 'auto_action', action: knife })
    vi.advanceTimersByTime(roomTickMs)
    if (armed) {
        expect(snapshotControl(actor).mode).toBe('none')
        expect(actor.hasPath()).toBe(false)
    } else {
        expect(snapshotControl(actor)).toMatchObject({
            mode: 'action',
            action: knife,
            waiting: 'range',
        })
        expect(actor.hasPath()).toBe(true)
    }
    return {
        actor,
        game: room,
        socket,
        knife,
        send,
        shot: (id = targetId) =>
            send({ type: 'use_ability', abilityId: 'shot', targetId: id }),
        events: () =>
            sent.flatMap((message) =>
                message.type === 'event' && message.event.actorId === actor.id
                    ? [message.event]
                    : []
            ),
    }
}

it('keeps the knife approach and resolves one swing after rejecting an unequipped Quick Shot', () => {
    const f = setup(80)
    const path = f.actor.path
    const energy = f.actor.energy

    f.shot()

    expect(f.events()).toContainEqual(
        expect.objectContaining({
            kind: 'notice',
            textMessage: { key: 'authored.combat.attackUnavailable' },
        })
    )
    expect(f.actor.energy).toBe(energy)
    expect(f.actor.abilities.availableAt.shot).toBeUndefined()
    expect(f.actor.path).toBe(path)
    expect(snapshotControl(f.actor).action).toEqual(f.knife)

    vi.advanceTimersByTime(2000)

    expect(snapshotControl(f.actor).mode).toBe('none')
    expect(f.events().filter(({ kind }) => kind === 'damage')).toEqual([
        expect.objectContaining({ targetId, attackOrigin: 'basic' }),
    ])
    expect(f.events().filter(({ abilityId }) => abilityId === 'shot')).toEqual(
        []
    )
})

it('does not reissue starter equipment when a living ranger rejoins', () => {
    const { actor, game, socket } = setup(56)
    const sling = actor.inventory.find((item) => item.itemId === 'slingshot')
    expect(sling).toBeDefined()
    game.handleClose(socket)
    const joined = joinScenarioRoom(game, 'Ranger queue')
    expect(joined.actor).toBe(actor)
    expect(joined.actor.equipment.weapon).toBeUndefined()
    expect(
        joined.actor.inventory.filter((item) => item.itemId === 'slingshot')
    ).toEqual([sling])
})

it('rejects a knife approach with a slingshot and allows a valid Quick Shot', () => {
    const f = setup(40, true)

    f.shot()

    expect(snapshotControl(f.actor).mode).toBe('none')
    expect(f.actor.hasPath()).toBe(false)
    expect(f.actor.pendingAttack?.abilityId).toBe('shot')

    vi.advanceTimersByTime(ABILITY_DEFINITIONS.shot.windupMs + roomTickMs)

    const events = f.events()
    expect(
        events.filter(({ kind }) => kind === 'attack').map(({ phase }) => phase)
    ).toEqual(['started', 'completed'])
    expect(events.filter(({ kind }) => kind === 'damage')).toEqual([
        expect.objectContaining({ targetId, abilityId: 'shot' }),
    ])
})

it.each<{ label: string; command: ClientMessage }>([
    {
        label: 'manual movement',
        command: { type: 'move_input', axis: { x: -1, y: 0 } },
    },
    { label: 'explicit cancel', command: { type: 'cancel_control' } },
])(
    'still cancels the queued knife through $label after an invalid Shot target',
    ({ command }) => {
        const f = setup(56)

        f.shot('stale-target')

        expect(snapshotControl(f.actor).action).toEqual(f.knife)
        expect(f.actor.hasPath()).toBe(true)
        f.send(command)
        expect(snapshotControl(f.actor).mode).toBe('none')
        expect(f.actor.hasPath()).toBe(false)

        vi.advanceTimersByTime(1000)

        expect(f.events().some(({ kind }) => kind === 'attack')).toBe(false)
    }
)
