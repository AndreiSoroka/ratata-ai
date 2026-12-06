import { type ItemId, prayerActionIds } from '@my-game-ratata/contracts'
import { type DefaultLoader, ImageFiltering, ImageSource, Sound, SpriteSheet } from 'excalibur'

import {
    characterCatalog,
    type CharacterDefinition,
    type CharacterId,
} from '../assets/characterCatalog'
import { itemAssetCatalog } from '../assets/itemCatalog'
import { prayerAreaSources } from '../assets/prayerAreaAssets'
import { type GameSoundId, gameSoundIds, soundCatalog } from '../assets/soundCatalog'
import type { BellImages } from './bellViews'
import { EngineAssetLoader } from './engineRun'
import type { OvenImages } from './ovenViews'
import type { PrayerAreaImages } from './prayerAreaViews'

export interface CharacterResources {
    bellImages: BellImages
    cartImage: ImageSource
    chestImage: ImageSource
    farmImage: ImageSource
    fireImage: ImageSource
    itemImages: Map<ItemId, ImageSource>
    loader: DefaultLoader
    ovenImages: OvenImages
    plantImage: ImageSource
    prayerAreaImages: PrayerAreaImages
    sheets: Map<CharacterId, SpriteSheet>
    sounds: Map<GameSoundId, Sound>
}

export function createCharacterResources(): CharacterResources {
    const images = new Map<CharacterId, ImageSource>()
    const itemImages = new Map<ItemId, ImageSource>()
    const sheets = new Map<CharacterId, SpriteSheet>()
    const sounds = new Map<GameSoundId, Sound>()
    const farmImage = new ImageSource('/game/map/assets/KenneyTinyFarm/tilemap_packed.png')
    const fireImage = new ImageSource('/game/assets/world/magic/fire-spells.png')
    const chestImage = new ImageSource('/game/map/assets/MysticWoods/objects/chest_01.png')
    const cartImage = new ImageSource('/game/assets/world/handcart.png', {
        filtering: ImageFiltering.Pixel,
    })
    const plantImage = new ImageSource('/game/assets/world/wild-plants.png', {
        filtering: ImageFiltering.Pixel,
    })
    const bellImages: BellImages = {
        states: {
            silent: new ImageSource('/game/assets/world/memory-bell/silent.png'),
            prepared: new ImageSource('/game/assets/world/memory-bell/prepared.png'),
            active: new ImageSource('/game/assets/world/memory-bell/active.png'),
        },
        swing: Array.from(
            { length: 4 },
            (_, index) =>
                new ImageSource(`/game/assets/world/memory-bell/swing-${String(index)}.png`)
        ),
    }
    const ovenImages = createOvenImages()
    const prayerAreaImages = new Map(
        prayerActionIds.map((id) => [
            id,
            new ImageSource(prayerAreaSources[id], { filtering: ImageFiltering.Pixel }),
        ])
    )

    for (const definition of Object.values(characterCatalog)) {
        const image = new ImageSource(definition.src)
        images.set(definition.id, image)
        sheets.set(definition.id, createSheet(definition, image))
    }

    for (const definition of Object.values(itemAssetCatalog)) {
        itemImages.set(definition.id, new ImageSource(definition.src))
    }

    for (const id of gameSoundIds) {
        const definition = soundCatalog[id]
        const sound = new Sound(definition.src)
        sound.volume = definition.volume
        sounds.set(id, sound)
    }

    return {
        bellImages,
        cartImage,
        chestImage,
        farmImage,
        fireImage,
        itemImages,
        loader: new EngineAssetLoader({
            loadables: [
                ...images.values(),
                ...itemImages.values(),
                cartImage,
                chestImage,
                farmImage,
                fireImage,
                plantImage,
                ...Object.values(bellImages.states),
                ...bellImages.swing,
                ...Object.values(ovenImages),
                ...prayerAreaImages.values(),
                ...sounds.values(),
            ],
        }),
        ovenImages,
        plantImage,
        prayerAreaImages,
        sheets,
        sounds,
    }
}

function createOvenImages(): OvenImages {
    return {
        idle: new ImageSource('/game/assets/world/oven/idle.png', {
            filtering: ImageFiltering.Pixel,
        }),
        working: new ImageSource('/game/assets/world/oven/working.png', {
            filtering: ImageFiltering.Pixel,
        }),
    }
}

function createSheet(definition: CharacterDefinition, image: ImageSource): SpriteSheet {
    return SpriteSheet.fromImageSource({
        grid: {
            columns: definition.columns,
            rows: definition.rows,
            spriteHeight: definition.spriteHeight,
            spriteWidth: definition.spriteWidth,
        },
        image,
    })
}
