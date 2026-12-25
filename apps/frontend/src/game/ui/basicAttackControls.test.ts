import {
    authoredPhrase,
    type CharacterSnapshot,
    type ClientMessage,
    type Vector2,
} from '@my-game-ratata/contracts'
import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'

import GameplayOverlay from '../../pages/gameplay/ui/GameplayOverlay.vue'
import {
    adventureFixture,
    bowEquipmentFixture,
    characterFixture,
    worldFixture,
} from '../testing/characterFixture'
import { clickWithPointer } from '../testing/clickWithPointer'
import { graveFixture } from '../testing/graveFixture'

function pressCombatKey(code: string): void {
    window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }))
}

function mountCombatOverlay(
    player: CharacterSnapshot,
    targets: CharacterSnapshot[],
    visibility?: {
        onScreen?: (target: { id: string }) => boolean
        lineOfSight?: (position: Vector2) => boolean
    }
) {
    const send = vi.fn<(message: ClientMessage) => void>()
    const highlight = vi.fn<(target: { id: string; kind: string } | undefined) => void>()
    const characters = [player, ...targets]
    const wrapper = mount(GameplayOverlay, {
        props: {
            player,
            characters,
            snapshot: worldFixture(characters),
            blocked: false,
            game: {
                sendCommand: send,
                setCombatTarget: highlight,
                isInteractionVisible: visibility?.lineOfSight ?? (() => true),
                isSelectionVisible: visibility?.onScreen ?? (() => true),
            } as never,
        },
    })
    const attacks = () =>
        send.mock.calls
            .map(([command]) => command)
            .filter((command) => command.type === 'attack' || command.type === 'auto_action')
    return { wrapper, send, highlight, attacks }
}

function oneAttack(targetId: string) {
    return { type: 'auto_action', action: { kind: 'attack', targetId, once: true } } as const
}
function repeatingAttack(targetId: string) {
    return { type: 'auto_action', action: { kind: 'attack', targetId } } as const
}
function repeatingPlayer(player: CharacterSnapshot, targetId: string): CharacterSnapshot {
    return {
        ...player,
        control: { mode: 'action', targetId, action: repeatingAttack(targetId).action },
    }
}

function hostileAt(id: string, x: number, overrides: Partial<CharacterSnapshot> = {}) {
    return characterFixture(id, {
        position: { x, y: 0 },
        relationship: 'hostile',
        faction: 'monsters',
        ...overrides,
    })
}

it.each(['enemy', 'dummy'])(
    'selects and highlights the eligible %s when clicking the attack slot',
    async (nearest) => {
        const player = characterFixture('self')
        const enemy = hostileAt('enemy', nearest === 'enemy' ? 88 : 193)
        const dummy = characterFixture('dummy', {
            position: { x: 56, y: 0 },
            relationship: 'friendly',
            trainingTarget: { areaId: 'yard' },
        })
        const nearerAlly = characterFixture('friend', { position: { x: 24, y: 0 } })
        const wall = hostileAt('behind-wall', 16)
        const offscreen = hostileAt('offscreen', 8)
        const dead = hostileAt('dead', 32, { alive: false })
        const offline = hostileAt('offline', 40, { tags: ['offline'] })
        const { attacks, highlight, wrapper } = mountCombatOverlay(
            player,
            [enemy, dummy, nearerAlly, wall, offscreen, dead, offline],
            {
                onScreen: (target) => target.id !== offscreen.id,
                lineOfSight: (position) => position.x !== wall.position.x,
            }
        )
        try {
            await clickWithPointer(wrapper.get('.hotbar-slot').element)
            expect(wrapper.vm.selectedId).toBe(nearest)
            expect(wrapper.get('.hotbar').attributes('data-selected-target-name')).toBe(nearest)
            expect(highlight).toHaveBeenLastCalledWith(
                expect.objectContaining({ id: nearest, kind: 'character' })
            )
            expect(attacks()).toEqual([oneAttack(nearest)])
        } finally {
            wrapper.unmount()
        }
    }
)

it('preserves a manually selected farther enemy and queues the single attack during cooldown', async () => {
    const player = characterFixture('self', {
        cooldowns: { attackMsLeft: 200, respawnMsLeft: 0, stunMsLeft: 0 },
    })
    const near = hostileAt('near', 32)
    const far = hostileAt('far', 80)
    const { attacks, highlight, send, wrapper } = mountCombatOverlay(player, [near, far])
    try {
        expect(wrapper.vm.select(far.id)).toBe(true)
        await wrapper.vm.$nextTick()
        send.mockClear()
        pressCombatKey('Digit1')
        await wrapper.vm.$nextTick()
        expect(wrapper.vm.selectedId).toBe(far.id)
        expect(wrapper.vm.targetStatus?.source).toBe('manual')
        expect(highlight).toHaveBeenLastCalledWith(expect.objectContaining({ id: far.id }))
        expect(send.mock.calls).toEqual([[oneAttack(far.id)]])
        expect(attacks()).toEqual([oneAttack(far.id)])
    } finally {
        wrapper.unmount()
    }
})

it.each(['self', 'friend', 'grave', 'object'] as const)(
    'fires forward without replacing a selected %s when clicking a ranged basic attack',
    async (selected) => {
        const player = characterFixture('self', { basicAttackKind: 'arrow' })
        const friend = characterFixture('friend', { position: { x: 24, y: 0 } })
        const enemy = hostileAt('enemy', 56)
        const grave = graveFixture({ phase: 'ruined' })
        const item = { id: 'item', itemId: 'food', quantity: 1, position: { x: 16, y: 0 } } as const
        const characters = [player, friend, enemy]
        const { send, wrapper } = mountCombatOverlay(player, [friend, enemy])
        try {
            await wrapper.setProps({
                snapshot: { ...worldFixture(characters), graves: [grave], items: [item] },
            })
            const key =
                selected === 'grave'
                    ? `grave:${grave.id}`
                    : selected === 'object'
                      ? `item:${item.id}`
                      : `character:${selected}`
            expect(wrapper.vm.selectKey(key)).toBe(true)
            await wrapper.vm.$nextTick()
            send.mockClear()
            const button = wrapper.get('.hotbar-slot')
            expect(button.attributes('aria-disabled')).toBe('false')
            await clickWithPointer(button.element)
            expect(wrapper.vm.selectedKey).toBe(key)
            expect(wrapper.vm.targetStatus?.source).toBe('manual')
            expect(send.mock.calls).toEqual([[{ type: 'attack' }]])
        } finally {
            wrapper.unmount()
        }
    }
)

it('swings past an automatically focused sign without changing focus', async () => {
    const player = characterFixture('self')
    const enemy = hostileAt('enemy', 56)
    const sign = {
        id: 'secret-sign',
        kind: 'sign',
        name: 'Sign',
        position: { x: 16, y: 0 },
        bounds: { x: 8, y: -8, width: 16, height: 16 },
        depleted: false,
    } as const
    const { attacks, wrapper } = mountCombatOverlay(player, [enemy])
    try {
        await wrapper.setProps({
            snapshot: {
                ...worldFixture([player, enemy]),
                adventure: { ...adventureFixture(), worldObjects: [sign] },
            },
            nearbyTargetKey: `world:${sign.id}`,
        })
        pressCombatKey('Digit1')
        await wrapper.vm.$nextTick()
        expect(wrapper.get('.hotbar').attributes('data-focused-target-key')).toBe(
            `world:${sign.id}`
        )
        expect(wrapper.vm.selectedKey).toBeUndefined()
        expect(attacks()).toEqual([{ type: 'attack' }])
    } finally {
        wrapper.unmount()
    }
})

it('keeps a manually selected target when firing an explicitly targeted ability', async () => {
    const player = characterFixture('self', {
        heroClass: 'ranger',
        ...bowEquipmentFixture(),
        abilities: { known: ['shot'], cooldowns: {}, casting: null, barrier: null },
    })
    const near = hostileAt('near', 32)
    const far = hostileAt('far', 56)
    const { send, wrapper } = mountCombatOverlay(player, [near, far])
    try {
        expect(wrapper.vm.select(far.id)).toBe(true)
        await wrapper.vm.$nextTick()
        send.mockClear()
        pressCombatKey('Digit2')
        expect(wrapper.vm.selectedId).toBe(far.id)
        expect(send).toHaveBeenCalledExactlyOnceWith({
            type: 'auto_action',
            action: { kind: 'ability', abilityId: 'shot', targetId: far.id, once: true },
        })
    } finally {
        wrapper.unmount()
    }
})

it.each(['arrow', 'spark'] as const)('aims %s at a manual distant target', async (kind) => {
    const player = characterFixture('self', { basicAttackKind: kind })
    const enemy = hostileAt('enemy', 80, { position: { x: 80, y: 60 } })
    const { attacks, wrapper } = mountCombatOverlay(player, [enemy])
    try {
        pressCombatKey('Digit1')
        expect(wrapper.vm.selectedId).toBeUndefined()
        expect(wrapper.vm.select(enemy.id)).toBe(true)
        await wrapper.vm.$nextTick()
        pressCombatKey('Digit1')
        expect(attacks()).toEqual([{ type: 'attack' }, { type: 'attack', targetId: enemy.id }])
        expect(wrapper.vm.selectedId).toBe(enemy.id)
    } finally {
        wrapper.unmount()
    }
})

it('swings without a selected target when only allies and out-of-range enemies are visible', async () => {
    const player = characterFixture('self')
    const friend = characterFixture('friend')
    const far = hostileAt('outside-selection-range', 193)
    const { attacks, wrapper } = mountCombatOverlay(player, [friend, far])
    try {
        pressCombatKey('Digit1')
        await wrapper.vm.$nextTick()
        expect(wrapper.vm.selectedKey).toBeUndefined()
        expect(wrapper.get('.hotbar').attributes('data-selected-target-name')).toBeUndefined()
        expect(attacks()).toEqual([{ type: 'attack' }])
    } finally {
        wrapper.unmount()
    }
})

it('keeps focus on a chosen training dummy when no real hostile qualifies', async () => {
    const player = characterFixture('self')
    const nearer = characterFixture('near-dummy', {
        trainingTarget: { areaId: 'yard' },
        position: { x: 24, y: 0 },
    })
    const chosen = characterFixture('chosen-dummy', {
        trainingTarget: { areaId: 'yard' },
        position: { x: 48, y: 0 },
    })
    const { attacks, wrapper } = mountCombatOverlay(player, [nearer, chosen])
    try {
        expect(wrapper.vm.select(chosen.id)).toBe(true)
        await wrapper.vm.$nextTick()
        pressCombatKey('Digit1')
        expect(wrapper.vm.selectedId).toBe(chosen.id)
        expect(attacks()).toEqual([oneAttack(chosen.id)])
    } finally {
        wrapper.unmount()
    }
})

it('keeps an automatically acquired dummy across three presses before the hotbar renders', async () => {
    const dummy = characterFixture('dummy', {
        trainingTarget: { areaId: 'yard' },
        position: { x: 48, y: 0 },
    })
    const { attacks, wrapper } = mountCombatOverlay(characterFixture('self'), [dummy])
    try {
        pressCombatKey('Digit1')
        pressCombatKey('Digit1')
        pressCombatKey('Digit1')
        expect(attacks()).toEqual([oneAttack(dummy.id), repeatingAttack(dummy.id)])
        await wrapper.vm.$nextTick()
        expect(wrapper.vm.selectedId).toBe(dummy.id)
        expect(wrapper.get('[aria-label="Автоповтор"]').text()).toBe('↻')
    } finally {
        wrapper.unmount()
    }
})

it.each([
    ['before rendering', undefined],
    ['after the server confirms the approach', 'range'],
    ['after the server starts the swing', 'idle'],
] as const)(
    'repeats the closest target %s and stops only on explicit cancellation',
    async (_, state) => {
        const time = vi.spyOn(performance, 'now').mockReturnValue(1000)
        const player = characterFixture('self')
        const target = hostileAt('target', 80)
        const competingTarget = hostileAt('other', 96)
        const { attacks, send, wrapper } = mountCombatOverlay(player, [target, competingTarget])
        const once = oneAttack(target.id)
        const repeated = repeatingAttack(state ? competingTarget.id : target.id)
        try {
            pressCombatKey('Digit1')
            expect(attacks()).toEqual([once])
            if (state) {
                await wrapper.setProps({
                    player: {
                        ...player,
                        cooldowns: {
                            ...player.cooldowns,
                            attackMsLeft: state === 'idle' ? 600 : 0,
                        },
                        control:
                            state === 'range'
                                ? {
                                      mode: 'action',
                                      targetId: target.id,
                                      action: once.action,
                                      waiting: 'range',
                                  }
                                : { mode: 'none', targetId: null },
                    },
                    characters: [player, target, { ...competingTarget, position: { x: 24, y: 0 } }],
                })
            }
            const waiting = wrapper.find('.hotbar-waiting')
            expect(waiting.exists() ? waiting.text() : undefined).toBe(
                state === 'range' ? 'Подходим к цели' : undefined
            )
            expect(wrapper.find('[aria-label="Автоповтор"]').exists()).toBe(false)

            time.mockReturnValue(1300)
            pressCombatKey('Digit1')
            await wrapper.vm.$nextTick()
            expect(attacks()).toEqual([once, repeated])
            expect(wrapper.vm.selectedId).toBe(repeated.action.targetId)
            expect(wrapper.get('[aria-label="Автоповтор"]').text()).toBe('↻')
            pressCombatKey('Digit1')
            await wrapper.vm.$nextTick()
            expect(send.mock.calls).toEqual([[once], [repeated]])
            expect(wrapper.find('[aria-label="Автоповтор"]').exists()).toBe(true)
            pressCombatKey('Escape')
            await wrapper.vm.$nextTick()
            expect(send).toHaveBeenLastCalledWith({ type: 'cancel_control' })
            expect(wrapper.find('[aria-label="Автоповтор"]').exists()).toBe(false)
        } finally {
            wrapper.unmount()
            time.mockRestore()
        }
    }
)

it('switches an active repeat to a nearer target with one command and no extra attack', async () => {
    const first = hostileAt('first', 32)
    const second = hostileAt('second', 64)
    const player = repeatingPlayer(characterFixture('self'), first.id)
    const { highlight, send, wrapper } = mountCombatOverlay(player, [first, second])
    try {
        pressCombatKey('Digit1')
        await wrapper.vm.$nextTick()
        expect(wrapper.vm.selectedId).toBe(first.id)
        expect(send).not.toHaveBeenCalled()

        const closer = { ...second, position: { x: 16, y: 0 } }
        await wrapper.setProps({ characters: [player, first, closer] })
        expect(wrapper.vm.selectedId).toBe(first.id)
        pressCombatKey('Digit1')
        await wrapper.vm.$nextTick()
        expect(wrapper.vm.selectedId).toBe(second.id)
        expect(highlight).toHaveBeenLastCalledWith(expect.objectContaining({ id: second.id }))
        expect(send.mock.calls).toEqual([[repeatingAttack(second.id)]])

        pressCombatKey('Digit1')
        await wrapper.setProps({ player: repeatingPlayer(player, second.id) })
        pressCombatKey('Digit1')
        expect(send.mock.calls).toEqual([[repeatingAttack(second.id)]])
    } finally {
        wrapper.unmount()
    }
})

it('retargets an active repeat to a manually selected enemy and preserves manual focus on rejection', async () => {
    const previous = hostileAt('manual', 64)
    const requested = hostileAt('requested', 32)
    const player = repeatingPlayer(characterFixture('self'), previous.id)
    const { send, wrapper } = mountCombatOverlay(player, [previous, requested])
    try {
        expect(wrapper.vm.select(previous.id)).toBe(true)
        await wrapper.vm.$nextTick()
        await wrapper.setProps({ player: repeatingPlayer(player, previous.id) })
        send.mockClear()
        expect(wrapper.vm.select(requested.id)).toBe(true)
        await wrapper.vm.$nextTick()
        expect(send).toHaveBeenCalledExactlyOnceWith(repeatingAttack(requested.id))
        expect(wrapper.vm.targetStatus).toMatchObject({
            key: `character:${requested.id}`,
            source: 'manual',
        })
        wrapper.vm.receive({
            kind: 'notice',
            actorId: player.id,
            ...authoredPhrase('combat.actionTargetUnavailable', {
                requestedTargetId: requested.id,
            }),
        })
        await wrapper.vm.$nextTick()
        expect(wrapper.vm.targetStatus).toMatchObject({
            key: `character:${previous.id}`,
            source: 'manual',
        })
        expect(wrapper.get('[aria-label="Автоповтор"]').text()).toBe('↻')
    } finally {
        wrapper.unmount()
    }
})

it.each(['visible', 'lost'] as const)(
    'restores the authoritative attack without cancellation when a %s retarget is rejected',
    async (visibility) => {
        const previous = hostileAt('previous', 64)
        const requested = hostileAt('requested', 32)
        const player = repeatingPlayer(characterFixture('self'), previous.id)
        const { highlight, send, wrapper } = mountCombatOverlay(player, [previous, requested])
        try {
            pressCombatKey('Digit1')
            await wrapper.vm.$nextTick()
            expect(wrapper.vm.selectedId).toBe(requested.id)
            if (visibility === 'lost') {
                await wrapper.setProps({ characters: [player, previous] })
            }
            expect(wrapper.vm.selectedId).toBe(visibility === 'lost' ? previous.id : requested.id)
            wrapper.vm.receive({
                kind: 'notice',
                actorId: player.id,
                ...authoredPhrase('combat.actionTargetUnavailable', {
                    requestedTargetId: requested.id,
                }),
            })
            await wrapper.vm.$nextTick()
            expect(wrapper.vm.selectedId).toBe(previous.id)
            expect(highlight).toHaveBeenLastCalledWith(expect.objectContaining({ id: previous.id }))
            expect(send.mock.calls).toEqual([[repeatingAttack(requested.id)]])
            expect(wrapper.get('[aria-label="Автоповтор"]').text()).toBe('↻')
        } finally {
            wrapper.unmount()
        }
    }
)

it('restores a repeat target the server has yet to acknowledge after a rejected retarget', async () => {
    const previous = hostileAt('previous', 32)
    const requested = hostileAt('requested', 64)
    const player = characterFixture('self')
    const { send, wrapper } = mountCombatOverlay(player, [previous, requested])
    try {
        pressCombatKey('Digit1')
        pressCombatKey('Digit1')
        const closer = { ...requested, position: { x: 16, y: 0 } }
        await wrapper.setProps({ characters: [player, previous, closer] })
        pressCombatKey('Digit1')
        await wrapper.vm.$nextTick()
        expect(wrapper.vm.selectedId).toBe(requested.id)
        await wrapper.setProps({ characters: [player, previous] })
        expect(wrapper.vm.selectedId).toBe(previous.id)
        wrapper.vm.receive({
            kind: 'notice',
            actorId: player.id,
            ...authoredPhrase('combat.actionTargetUnavailable', {
                requestedTargetId: requested.id,
            }),
        })
        await wrapper.setProps({ player: repeatingPlayer(player, previous.id) })
        expect(wrapper.vm.selectedId).toBe(previous.id)
        expect(wrapper.get('[aria-label="Автоповтор"]').text()).toBe('↻')
        expect(send.mock.calls).toEqual([
            [oneAttack(previous.id)],
            [repeatingAttack(previous.id)],
            [repeatingAttack(requested.id)],
        ])
    } finally {
        wrapper.unmount()
    }
})

it('cancels a just-issued approach that loses the selected target before the server reply', async () => {
    const time = vi.spyOn(performance, 'now').mockReturnValue(1000)
    const player = characterFixture('self')
    const target = hostileAt('target', 80)
    let visible = true
    const { attacks, send, wrapper } = mountCombatOverlay(player, [target], {
        onScreen: () => visible,
    })
    try {
        pressCombatKey('Digit1')
        await wrapper.vm.$nextTick()
        expect(attacks()).toEqual([oneAttack(target.id)])
        time.mockReturnValue(1500)
        visible = false
        await wrapper.setProps({ snapshot: { ...worldFixture([player, target]), tick: 2 } })
        expect(wrapper.vm.selectedId).toBeUndefined()
        expect(send).toHaveBeenLastCalledWith({ type: 'cancel_control' })
        pressCombatKey('Digit1')
        expect(attacks()).toEqual([oneAttack(target.id), { type: 'attack' }])
    } finally {
        wrapper.unmount()
        time.mockRestore()
    }
})
