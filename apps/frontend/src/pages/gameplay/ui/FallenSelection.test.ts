import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'

import { characterFixture, worldFixture } from '../../../game/testing/characterFixture'
import { developmentCharacterFixture } from '../../../game/testing/developmentFixture'
import { graveFixture } from '../../../game/testing/graveFixture'
import { revivalChoice } from '../../../game/ui/revival'
import ActionHotbar from './ActionHotbar.vue'
import GameplayOverlay from './GameplayOverlay.vue'
import NearbyInteraction from './NearbyInteraction.vue'

function setup(npc = true) {
    const player = developmentCharacterFixture()
    const target = characterFixture(npc ? 'bran' : 'visitor', {
        alive: false,
        controllerKind: npc ? 'scripted' : 'network_player',
        life: { retired: false, reviveMsLeft: 32_010, reviveUntil: 132_010 },
        position: { x: 16, y: 0 },
    })
    const other = { ...target, id: 'other', position: { x: 25, y: 0 } }
    const characters = [player, target, other]
    return {
        target,
        props: {
            player,
            characters,
            blocked: false,
            snapshot: { ...worldFixture(characters), graves: [graveFixture()] },
        },
        expected: {
            type: 'use_ability',
            abilityId: 'pray',
            intent: { mode: 'revive', targetId: target.id },
        },
    }
}

it.each([true, false])(
    'pins the fallen ally on Tab and sends a manual hotbar revival (NPC %s)',
    async (npc) => {
        const { props, target, expected } = setup(npc)
        const sendCommand = vi.fn<() => void>()
        const game = {
            sendCommand,
            setCombatTarget: vi.fn<() => void>(),
            isInteractionVisible: () => true,
        }
        const wrapper = mount(GameplayOverlay, {
            props: { ...props, game: game as never },
            global: { stubs: { SpeechBubbles: true } },
        })
        try {
            window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Tab' }))
            await wrapper.vm.$nextTick()
            expect(wrapper.vm.selectedId).toBe(target.id)
            expect(wrapper.vm.targetStatus?.rescue).toEqual({ seconds: 33 })
            expect(game.setCombatTarget).toHaveBeenLastCalledWith(
                expect.objectContaining({ fallen: true })
            )
            sendCommand.mockClear()
            window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit2' }))
            expect(sendCommand).toHaveBeenCalledWith(expected)
            const far = { ...target, position: { x: 120, y: 0 } }
            await wrapper.setProps({ characters: [props.player, far, props.characters[2]!] })
            expect(wrapper.vm.targetStatus?.rescue?.hint).toContain('ближе')
            sendCommand.mockClear()
            window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }))
            window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit2' }))
            expect(sendCommand).not.toHaveBeenCalledWith(
                expect.objectContaining({ type: 'use_ability' })
            )
        } finally {
            wrapper.unmount()
        }
    }
)

it('marks a selected finalized body as unavailable for resurrection', async () => {
    const { props, target } = setup()
    const wrapper = mount(GameplayOverlay, {
        props: {
            ...props,
            snapshot: {
                ...props.snapshot,
                chests: [
                    {
                        id: 'remains',
                        itemCount: 1,
                        kind: 'corpse',
                        state: 'closed',
                        position: { x: 32, y: 0 },
                        corpse: {
                            characterId: 'expired',
                            visualId: target.visualId,
                            facing: 'down',
                        },
                    },
                ],
            },
        },
        global: { stubs: { SpeechBubbles: true } },
    })
    try {
        wrapper.vm.selectKey('chest:remains')
        await wrapper.vm.$nextTick()
        expect(wrapper.vm.targetStatus?.rescue).toEqual({ hint: 'Воскрешение недоступно' })
    } finally {
        wrapper.unmount()
    }
})

it('uses the pinned F action or menu, refuses an unaffordable cast and closes on expiry', async () => {
    const { props, target, expected } = setup()
    const key = `character:${target.id}`
    const wrapper = mount(NearbyInteraction, { props: { ...props, selectedKey: key } })
    try {
        expect(wrapper.vm.prompt).toContain('Воскресить')
        wrapper.vm.openMenu(key)
        expect(wrapper.emitted('command')?.at(-1)).toEqual([expected])
        wrapper.vm.openMenu(key, true)
        await flushPromises()
        const button = wrapper.get('[role="menuitem"]')
        expect(button.text()).toBe('Воскресить')
        await button.trigger('click')
        expect(wrapper.emitted('command')?.at(-1)).toEqual([expected])
        const { player } = setup().props
        player.resourceChecks!.prayers.pray.revive = 'mana'
        await wrapper.setProps({ player })
        wrapper.vm.openMenu(key)
        await flushPromises()
        expect(wrapper.get('[role="menuitem"]').attributes('disabled')).toBeDefined()
        expect(wrapper.text()).toContain('Недостаточно маны')
        await wrapper.setProps({
            characters: [player, { ...target, life: { ...target.life!, reviveMsLeft: 0 } }],
        })
        expect(wrapper.find('[role="menuitem"]').exists()).toBe(false)
        expect(wrapper.vm.prompt).toBeUndefined()
    } finally {
        wrapper.unmount()
    }
})

function emergency() {
    const scenario = setup()
    const { player } = scenario.props
    const prayer = {
        ...player.abilities!.prayer!,
        cost: { healingManaFraction: 0.3, manaPerTarget: 5 },
        targetLimit: 2,
    }
    player.abilities!.known.push('pray_woven')
    player.abilities!.prayers = { pray: prayer, pray_woven: { ...prayer, area: true } }
    player.resourceChecks!.prayers.pray_woven = { ...player.resourceChecks!.prayers.pray }
    player.health = { kind: 'percent', percent: 12, needsRestoration: true }
    return scenario
}

it('offers Woven with F only when Last light needs a second recipient and the slot exists', () => {
    const { props, target, expected } = emergency()
    const { player } = props
    const key = `character:${target.id}`
    const menu = mount(NearbyInteraction, { props: { ...props, selectedKey: key } })
    try {
        expect(menu.vm.prompt).toContain('Воскресить · ')
        menu.vm.openMenu(key)
        expect(menu.emitted('command')?.at(-1)).toEqual([{ ...expected, abilityId: 'pray_woven' }])
    } finally {
        menu.unmount()
    }
    expect(revivalChoice(player, target, 'pray').action.disabled).toBe(true)
    player.abilities!.prayers!.pray_woven!.targetLimit = 1
    expect(revivalChoice(player, target).action.hint).toContain('Последний огонёк')
    expect(revivalChoice(player, target, 'pray_woven').action.disabled).toBe(true)
    player.abilities!.prayers!.pray_woven!.targetLimit = 2
    delete player.abilities!.prayers!.pray!.cost
    expect(revivalChoice(player, target).action.command.abilityId).toBe('pray')
})

it.each(['ready', 'mana'] as const)(
    'uses the private Woven revive budget for F and hotbar (%s)',
    (check) => {
        const { props, target, expected } = emergency()
        const { player } = props
        player.resourceChecks!.prayers.pray_woven.revive = check
        const action = revivalChoice(player, target).action
        const hotbar = mount(ActionHotbar, {
            props: {
                player,
                characters: props.characters,
                prayerFocusId: target.id,
                blocked: false,
            },
        })
        try {
            hotbar.vm.activate(2)
            expect(action.disabled).toBe(check === 'mana')
            expect(action.hint).toBe(check === 'mana' ? 'Недостаточно маны для молитвы' : undefined)
            expect(hotbar.emitted('command')).toEqual(
                check === 'mana' ? undefined : [[{ ...expected, abilityId: 'pray_woven' }]]
            )
        } finally {
            hotbar.unmount()
        }
    }
)

it('explains unavailable school, mastery, range, cooldown and deadline separately', () => {
    const {
        target,
        props: { player },
    } = setup()
    const reason = () => revivalChoice(player, target).action.hint
    expect(reason()).toBeUndefined()
    expect(revivalChoice(player, target, 'pray_grave').action.hint).toContain('школы')
    player.progression!.resurrectionSchools = []
    expect(reason()).toContain('мастерство')
    player.progression!.resurrectionSchools = ['pray']
    player.abilities!.prayer!.cost = { healingManaFraction: 0.3, manaPerTarget: 5 }
    expect(reason()).toContain('Последний огонёк')
    delete player.abilities!.prayer!.cost
    player.abilities!.cooldowns.pray = 5
    expect(reason()).toContain('восстанавливается')
    target.position.x = 100
    expect(reason()).toContain('ближе')
    target.life!.reviveMsLeft = 3000
    expect(reason()).toContain('времени')
})
