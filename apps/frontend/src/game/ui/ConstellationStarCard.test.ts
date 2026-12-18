import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'

import { ConstellationStarCard } from '@/entities/constellations'
import { gameLocale, setGameLocale } from '@/shared/lib/i18n'

import { constellationFixture } from '../testing/developmentFixture'

it('classifies every revealed star as an active or passive spell, including physical stars', async () => {
    const { nodes } = constellationFixture(true)
    const view = mount(ConstellationStarCard, { props: { node: nodes[0]! } })
    for (const node of nodes) {
        await view.setProps({ node })
        expect(view.get('.constellation-detail__type').text()).toBe(
            node.effectType === 'active' ? 'Активное заклинание' : 'Пассивный навык'
        )
    }
    view.unmount()
})
it('keeps a closed card to one word without type, effects or description', () => {
    const node = constellationFixture().nodes.find((node) => !node.unlocked)!
    const view = mount(ConstellationStarCard, { props: { node } })
    expect(view.text()).toBe('Неизвестно')
    expect(view.findAll('aside > :not([aria-hidden="true"])')).toHaveLength(1)
    view.unmount()
})

it('translates mastery requirements on hidden and learned stealth cards', async () => {
    const node = {
        id: 'node-test',
        constellationId: 'shadow' as const,
        x: 0,
        y: 0,
        parents: ['shadow-root'],
        unlocked: false,
        stealthProfile: 'magic' as const,
    }
    const view = mount(ConstellationStarCard, { props: { node } })
    const previous = gameLocale.value
    try {
        expect(view.get('h3').text()).toBe('Следующая звезда')
        expect(view.text()).toContain('Скрытность достигает уровня 6, а Магия — уровня 4')
        setGameLocale('en')
        await view.setProps({ node: { ...node, unlocked: true, name: 'Silent spells' } })
        expect(view.get('h3').text()).toBe('Silent spells')
        expect(view.text()).toContain('Stealth reaches level 6 and Magic reaches level 4')
    } finally {
        view.unmount()
        setGameLocale(previous)
    }
})
