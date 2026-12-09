import type {
    CharacterSnapshot,
    GameEventPayload,
    ItemId,
    Vector2,
    WorldSnapshot,
} from '@my-game-ratata/contracts'
import type { Engine, ImageSource } from 'excalibur'

import { type BellImages, BellViews } from './bellViews'
import { DoorViews } from './doorViews'
import { FurnaceViews } from './furnaceViews'
import type { DungeonDoorArt } from './mapDungeonArt'
import type { MapVisibility } from './mapVisibility'
import { MasteryStoneViews } from './masteryStoneViews'
import { type OvenImages, OvenViews } from './ovenViews'
import { SignReadingViews } from './signReadingViews'
import { StationWorkViews } from './stationWorkViews'

export interface InteractionObjectImages {
    bellImages: BellImages
    ovenImages: OvenImages
}

/** Scene-owned visuals for objects that players can interact with. */
export class InteractionObjectViews {
    private readonly bells: BellViews
    private readonly doors: DoorViews
    private readonly furnaces: FurnaceViews
    private readonly masteryStones: MasteryStoneViews
    private readonly ovens: OvenViews
    private readonly signs: SignReadingViews
    private readonly stationWork: StationWorkViews

    public constructor(
        engine: Engine,
        { bellImages, ovenImages }: InteractionObjectImages,
        itemImages: ReadonlyMap<ItemId, ImageSource>
    ) {
        this.bells = new BellViews(engine, bellImages)
        this.doors = new DoorViews(engine)
        this.furnaces = new FurnaceViews(engine)
        this.masteryStones = new MasteryStoneViews(engine)
        this.ovens = new OvenViews(engine, ovenImages)
        this.signs = new SignReadingViews(engine)
        this.stationWork = new StationWorkViews(engine, itemImages)
    }

    public setMap(
        map: MapVisibility,
        facadeDoorIds: ReadonlySet<string>,
        dungeonDoorArt?: DungeonDoorArt
    ): void {
        this.bells.clear()
        this.doors.setMap(facadeDoorIds, dungeonDoorArt)
        this.furnaces.clear()
        this.masteryStones.clear()
        this.ovens.clear()
        this.stationWork.clear()
        this.signs.setMap(map)
    }

    public update(
        snapshot: WorldSnapshot,
        player: CharacterSnapshot | undefined,
        visible: (point: Vector2) => boolean,
        approachVisible: (point: Vector2) => boolean
    ): void {
        const objects = snapshot.adventure?.worldObjects ?? []
        this.bells.updateSnapshot(snapshot, (bell) => visible(bell.position))
        this.doors.update(objects, approachVisible)
        this.furnaces.update(objects)
        this.masteryStones.update(objects, visible)
        this.ovens.update(objects, visible)
        this.stationWork.update(objects, snapshot.serverTime, this.stationAnchor, visible)
        this.signs.update(objects, player, visible)
    }

    public receive(event: GameEventPayload): void {
        this.bells.receive(event)
    }

    public nameAnchor(id: string): Vector2 | undefined {
        const anchor = this.stationAnchor(id)
        return anchor && this.stationWork.nameAnchor(id, anchor)
    }

    private readonly stationAnchor = (id: string): Vector2 | undefined =>
        this.furnaces.nameAnchor(id) ?? this.ovens.nameAnchor(id)

    public dispose(): void {
        this.bells.clear()
        this.doors.clear()
        this.furnaces.clear()
        this.masteryStones.clear()
        this.ovens.clear()
        this.stationWork.clear()
        this.signs.dispose()
    }
}
