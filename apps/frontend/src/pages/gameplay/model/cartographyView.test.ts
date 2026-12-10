import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'

import { atlasFixture, sampleDungeon } from '@/game/testing/cartographyFixtures'

import {
    detailedMapMarkers,
    positionForMap,
    surveyInRange,
    useCartographyShortcut,
} from './cartographyView'

it('only plots the holder’s position with cartographic training and the matching sheet', () => {
    const { snapshot } = atlasFixture()
    const projection = snapshot.cartography
    expect(positionForMap(projection, snapshot.location?.id)).toEqual({ x: 16, y: 15 })
    expect(positionForMap(projection, 'another-map')).toBeUndefined()
    expect(
        positionForMap({ ...projection!, learned: false }, snapshot.location?.id)
    ).toBeUndefined()
})

it('offers a different viewpoint once the selected sheet records the closest one', () => {
    const { player, snapshot } = atlasFixture()
    snapshot.cartography!.surveys = [
        { id: 'outside', position: { x: 40, y: 0 } },
        { id: 'used', position: { x: 10, y: 0 }, recordedOn: ['sheet-1'] },
        { id: 'next', position: { x: 24, y: 5 } },
    ]
    expect(surveyInRange(snapshot, player, 'sheet-1')?.id).toBe('next')
    expect(surveyInRange(snapshot, player)?.id).toBe('used')
})

it('keeps M with text editors and existing modal windows, and ignores repeats', async () => {
    const open = vi.fn<() => void>()
    const view = mount(
        defineComponent({
            setup() {
                useCartographyShortcut(open, () => true)
                return () => h('div', [h('input'), h('button')])
            },
        }),
        { attachTo: document.body }
    )
    try {
        await view.get('input').trigger('keydown', { code: 'KeyM', key: 'ь' })
        expect(open).not.toHaveBeenCalled()
        view.element.setAttribute('role', 'dialog')
        await view.get('button').trigger('keydown', { code: 'KeyM', key: 'ь' })
        expect(open).not.toHaveBeenCalled()
        view.element.removeAttribute('role')
        await view.get('button').trigger('keydown', { code: 'KeyM', key: 'ь', repeat: true })
        expect(open).not.toHaveBeenCalled()
        await view.get('button').trigger('keydown', { code: 'KeyM', key: 'ь' })
        expect(open).toHaveBeenCalledOnce()
    } finally {
        view.unmount()
    }
})

it('clips personal markers against the selected floor and only records known geometry', () => {
    const { snapshot } = atlasFixture()
    const projection = snapshot.cartography!
    projection.personalMarkers = [
        {
            id: 'room',
            name: 'Зал',
            number: 1,
            position: { x: 6, y: 8 },
            locationId: sampleDungeon.id,
        },
        {
            id: 'corridor',
            name: 'Коридор',
            number: 2,
            position: { x: 12.5, y: 9.5 },
            locationId: sampleDungeon.id,
        },
        {
            id: 'unknown',
            name: 'За стеной',
            number: 3,
            position: { x: 29, y: 22 },
            locationId: sampleDungeon.id,
        },
        {
            id: 'different',
            name: 'Другой этаж',
            number: 4,
            position: { x: 6, y: 8 },
            locationId: 'other-floor',
        },
    ]
    expect(detailedMapMarkers(projection, undefined, sampleDungeon).map(({ id }) => id)).toEqual([
        'room',
        'corridor',
    ])
    expect(detailedMapMarkers({ ...projection, learned: false }, undefined, sampleDungeon)).toEqual(
        []
    )
})
