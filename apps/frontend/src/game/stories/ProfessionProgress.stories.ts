import type { ItemId } from '@my-game-ratata/contracts'
import type { Meta, StoryObj } from '@storybook/web-components-vite'
import { Actor, ImageFiltering, ImageSource, vec } from 'excalibur'

import { itemAssetCatalog } from '@/shared/lib/item-assets'

import { EngineAssetLoader } from '../runtime/engineRun'
import { WorkBadgeGraphics } from '../runtime/workBadgeGraphics'
import { renderExcaliburPreview } from './excaliburPreview'
import { createCanvas } from './renderExcaliburStory'

const items = ['grain', 'axe', 'pickaxe', 'bread', 'scrap'] as const
const meta = {
    title: 'Game/ProfessionProgress',
    args: { progress: 0.6 },
    argTypes: { progress: { control: { type: 'range', min: 0, max: 1, step: 0.05 } } },
    render: ({ progress }, { canvasElement }) =>
        renderExcaliburPreview(canvasElement, () => {
            const canvas = createCanvas(350, 100)
            canvas.setAttribute('aria-label', 'Посев, рубка, добыча, выпечка и плавка')
            const images = new Map<ItemId, ImageSource>(
                items.map((itemId) => [
                    itemId,
                    new ImageSource(itemAssetCatalog[itemId].src, {
                        filtering: ImageFiltering.Pixel,
                    }),
                ])
            )
            const graphics = new WorkBadgeGraphics(images)
            return {
                container: canvas,
                canvas,
                loader: new EngineAssetLoader({ loadables: [...images.values()] }),
                addActors(engine) {
                    for (const [index, itemId] of items.entries()) {
                        const actor = new Actor({
                            pos: vec(35 + index * 70, 50),
                            scale: vec(2, 2),
                        })
                        actor.graphics.use(graphics.get({ itemId }, progress))
                        engine.add(actor)
                    }
                },
            }
        }),
} satisfies Meta<{ progress: number }>
export default meta

export const Default: StoryObj<typeof meta> = {}
