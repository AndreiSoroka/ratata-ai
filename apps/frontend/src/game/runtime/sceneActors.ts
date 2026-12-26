import {
    type CharacterSnapshot,
    DOOR_INTERACTION_RANGE,
    type GameEventPayload,
    type ItemId,
    type ProjectilePath,
    type TrainingAreaDefinition,
    type Vector2,
    type WorldObjectBounds,
    type WorldSnapshot,
} from '@my-game-ratata/contracts'
import { BoundingBox, Engine, type ImageSource, type SpriteSheet } from 'excalibur'

import type { CharacterId } from '../assets/characterCatalog'
import { AutoActionView } from './autoActionView'
import { CombatEffects } from './combatEffects'
import { CorpseViews } from './corpseViews'
import { DepthPropViews } from './depthPropViews'
import { FootstepViews } from './footstepViews'
import { type InteractionObjectImages, InteractionObjectViews } from './interactionObjectViews'
import { InteractionTargetViews, type TargetHighlight } from './interactionTargetViews'
import type { MagicViews } from './magicViews'
import {
    createObstacleUpdater,
    interactionHasLineOfSight,
    type MapVisibility,
} from './mapVisibility'
import type { MotionTiming } from './ownerMotionLead'
import { PlotViews } from './plotViews'
import type { PrayerAreaViews } from './prayerAreaViews'
import type { PrayerPreviewHighlight } from './prayerPreviewPresentation'
import { isLocalDeath } from './runtimeEventFeedback'
import type { SnapshotReference } from './runtimeSnapshotStream'
import { SceneCharacterViews } from './sceneCharacterViews'
import { SceneLocationMarkers } from './sceneLocationMarkers'
import { SceneMapView } from './sceneMapActor'
import { StatusViews } from './statusViews'
import type { RenderedTiledMap } from './tiledMap'
import { observerTrainingArea, TrainingGuides } from './trainingGuides'
import { WorldSceneActors, type WorldSceneImages } from './worldSceneActors'

export class SceneActors {
    private readonly characters: SceneCharacterViews
    private gravePositions = new Map<string, Vector2>()
    private readonly plots: PlotViews
    private readonly interactionObjects: InteractionObjectViews
    private readonly depthProps: DepthPropViews
    private readonly corpseViews: CorpseViews
    private readonly worldActors: WorldSceneActors
    private readonly guides: TrainingGuides
    private trainingAreas: TrainingAreaDefinition[] = []
    private readonly combatTarget: InteractionTargetViews
    private mapVisibility: MapVisibility | undefined
    private updateObstacles: ReturnType<typeof createObstacleUpdater> | undefined
    private playerPosition: Vector2 | undefined
    private readonly mapView: SceneMapView
    private mapBounds = new BoundingBox()
    private localPlayerId: string | undefined
    private readonly autoAction: AutoActionView
    private readonly statusViews: StatusViews
    private readonly footsteps: FootstepViews
    private readonly combatEffects: CombatEffects
    private readonly locationMarkers: SceneLocationMarkers

    public constructor(
        private readonly engine: Engine,
        sheets: Map<CharacterId, SpriteSheet>,
        itemImages: Map<ItemId, ImageSource>,
        images: WorldSceneImages & InteractionObjectImages,
        private readonly magicViews: MagicViews,
        private readonly prayerAreas: PrayerAreaViews
    ) {
        this.mapView = new SceneMapView(engine, this.characterPosition, magicViews.portalPositions)
        this.interactionObjects = new InteractionObjectViews(engine, images, itemImages)
        this.guides = new TrainingGuides(engine)
        const characterVisible = (id: string) => this.isCharacterVisible(id)
        this.combatTarget = new InteractionTargetViews(
            engine,
            characterVisible,
            this.characterPosition,
            (id) => this.worldActors.cartPosition(id),
            (id) => this.interactionObjects.nameAnchor(id)
        )
        this.locationMarkers = new SceneLocationMarkers(engine)
        this.plots = new PlotViews(engine)
        this.depthProps = new DepthPropViews(engine)
        this.corpseViews = new CorpseViews(engine, sheets)
        this.worldActors = new WorldSceneActors(engine, itemImages, images, this.characterPosition)
        this.statusViews = new StatusViews(engine, this.characterPosition)
        this.autoAction = new AutoActionView(engine, itemImages, this.characterPosition)
        this.footsteps = new FootstepViews(engine, itemImages.get('boots'))
        this.combatEffects = new CombatEffects(
            engine,
            (id) => (this.isCharacterVisible(id) ? this.characters.snapshot(id) : undefined),
            (target) => {
                const position = this.gravePositions.get(target.id)
                return position && this.isPositionVisible(position) ? { position } : undefined
            },
            this.characterPosition,
            (event) => this.depthProps.gatherCaption(event)
        )
        this.characters = new SceneCharacterViews(
            engine,
            sheets,
            (id) => {
                this.combatEffects.forgetCharacter(id)
                this.combatTarget.forgetCharacter(id)
            },
            () => this.placeAttachedViews()
        )
    }

    public clearDamage(): void {
        this.autoAction.clear()
        this.guides.clear()
        this.characters.clearDamage()
        this.worldActors.resetCartMotion()
        this.combatEffects.clear()
        this.magicViews.clear()
        this.prayerAreas.clear()
        this.statusViews.clear()
        this.footsteps.clear()
    }
    public dispose(): void {
        this.plots.dispose()
        this.interactionObjects.dispose()
        this.mapView.dispose()
        this.guides.dispose()
        this.corpseViews.dispose()
        this.depthProps.dispose()
        this.characters.dispose()
        this.worldActors.clear()
        this.combatEffects.dispose()
        this.magicViews.dispose()
        this.prayerAreas.clear()
        this.statusViews.dispose()
        this.autoAction.dispose()
        this.footsteps.dispose()
        this.locationMarkers.dispose()
        this.combatTarget.dispose()
        this.mapVisibility?.resourceInterest?.clear()
        this.mapVisibility = this.playerPosition = undefined
        this.updateObstacles = undefined
        this.gravePositions.clear()
    }
    public showDamage(event: GameEventPayload): void {
        if (isLocalDeath(event, this.localPlayerId)) this.autoAction.clear()
        this.mapView.receiveDungeonEvent(event)
        this.interactionObjects.receive(event)
        this.combatEffects.receive(event)
        this.characters.receive(event, event.targetId === this.localPlayerId)
    }

    public addMap(map: RenderedTiledMap): void {
        this.clearDamage()
        this.corpseViews.dispose()
        this.depthProps.dispose()
        this.worldActors.clear()
        this.setCombatTarget(undefined)
        this.locationMarkers.clear()
        this.interactionObjects.setMap(map.visibility, map.facadeDoorIds, map.dungeonDoorArt)
        this.trainingAreas = map.training.areas
        this.mapVisibility?.resourceInterest?.clear()
        this.mapVisibility = map.visibility
        this.updateObstacles = createObstacleUpdater(map.visibility)
        this.characters.setMap(map.visibility, map.dungeonLights !== undefined)
        this.playerPosition = undefined
        this.gravePositions.clear()
        this.mapBounds = new BoundingBox(0, 0, map.worldWidth, map.worldHeight)
        this.mapView.setMap(map)
        const { depthProps, harvestGraphics, dungeonMasonryColumns } = map
        this.depthProps.setProps(depthProps, harvestGraphics, dungeonMasonryColumns?.props)
        this.plots.setMap(map)
    }

    public update(
        snapshot: WorldSnapshot,
        localPlayerId: string | undefined,
        reference?: SnapshotReference
    ): void {
        if (this.localPlayerId !== localPlayerId) this.setCombatTarget(undefined)
        this.localPlayerId = localPlayerId
        this.updateResourceViews(snapshot)
        const player = snapshot.characters.find((character) => character.id === localPlayerId)
        this.updateObserver(player, snapshot)
        this.plots.update(player?.position, snapshot.plots)
        this.locationMarkers.update(snapshot, player, this.isPositionVisible)
        this.magicViews.sync(snapshot, this.isPositionVisible)
        this.interactionObjects.update(snapshot, player, this.isPositionVisible, (point) =>
            this.isInteractionVisible(point, undefined, DOOR_INTERACTION_RANGE)
        )

        this.characters.sync(
            snapshot,
            localPlayerId,
            (character) =>
                character.id === localPlayerId || this.isPositionVisible(character.position),
            reference
        )

        const visibleCharacters = snapshot.characters.filter((character) =>
            this.isCharacterVisible(character.id)
        )
        this.statusViews.sync(visibleCharacters)
        this.autoAction.sync(player, snapshot.adventure?.resourceNodes ?? [], snapshot)
        this.combatEffects.sync(visibleCharacters)
        this.prayerAreas.sync(visibleCharacters, snapshot.serverTime)
        this.corpseViews.update(snapshot.chests, snapshot.characters)
        this.worldActors.update(snapshot)
        this.placeAttachedViews()
        this.guides.update(
            observerTrainingArea(this.trainingAreas, player),
            snapshot.characters,
            (id) => {
                const actor = this.characters.snapshot(id)
                return (
                    this.isCharacterVisible(id) &&
                    actor !== undefined &&
                    (id === localPlayerId ||
                        this.isInteractionVisible(actor.position, undefined, 240))
                )
            },
            player
        )
        const body = player && this.characters.body(player.id)
        if (body) this.mapView.follow(body)
        this.mapView.updateLighting(snapshot.characters, localPlayerId)
    }

    public readonly buildingCoverStates = () => this.plots.buildings.coverStates()
    public readonly displayedTargetName = () => this.combatTarget.visibleName
    public readonly prayerAreaStates = () => this.prayerAreas.states()
    public readonly heardFootstepIds = () => this.footsteps.ids()
    public readonly characterOpacity = (id: string) =>
        this.isCharacterVisible(id) ? this.characters.body(id)?.graphics.opacity : undefined
    public readonly characterNameOpacity = (id: string) => this.characters.nameOpacity(id)

    public readonly renderedCharacters = () => this.characters.rendered()
    public readonly renderedCartPosition = (id: string) => this.worldActors.cartPosition(id)
    public readonly lastDrawnOwnerPose = () => this.characters.lastDrawnOwnerPose()
    public readonly setMotionTiming = (timing: MotionTiming) =>
        this.characters.setMotionTiming(timing)
    public readonly resetMotion = () => {
        this.characters.resetMotion()
        this.worldActors.resetCartMotion()
    }
    public readonly holdMotion = () => {
        this.autoAction.clear()
        this.characters.holdMotion()
    }
    public readonly beginStop = (requestId: number) =>
        this.localPlayerId ? this.characters.beginStop(this.localPlayerId, requestId) : undefined
    public readonly cancelStop = () => this.characters.cancelStop()

    private updateResourceViews(snapshot: WorldSnapshot): void {
        const { adventure, graves, serverTime, viewBounds } = snapshot
        const terrainChanged = this.mapView.revealDungeon(snapshot.dungeonReveals)
        if (terrainChanged) this.depthProps.syncMasonryColumns()
        this.mapView.syncDungeonFixtures(serverTime, adventure?.worldObjects)
        this.gravePositions = new Map((graves ?? []).map((grave) => [grave.id, grave.position]))
        const nodes = adventure?.resourceNodes ?? []
        this.depthProps.updateResources(nodes, viewBounds)
        this.depthProps.updateGraves(graves ?? [], viewBounds)
        if (this.updateObstacles?.(snapshot) || terrainChanged)
            this.mapView.refreshDungeonOcclusion()
    }

    private updateObserver(player: CharacterSnapshot | undefined, snapshot: WorldSnapshot): void {
        this.playerPosition =
            player?.alive && !player.tags.includes('offline') ? player.position : undefined
        if (!this.playerPosition) this.setCombatTarget(undefined)
        this.footsteps.sync(snapshot, this.playerPosition !== undefined, this.mapBounds.bottom + 32)
    }

    public setShotPreview(path: ProjectilePath | undefined): void {
        this.guides.setShot(path)
    }

    public clearWaypoints(): void {
        this.locationMarkers.clearWaypoints()
    }

    public setPrayerPreview(preview: PrayerPreviewHighlight | undefined): void {
        this.guides.setPrayer(preview)
    }

    public setCombatTarget(target: TargetHighlight | undefined): void {
        this.combatTarget.set(target)
        this.characters.setNameFocus(this.combatTarget.characterId)
    }

    public readonly isPositionVisible = (position: Vector2): boolean =>
        !this.plots.buildings.hidesCharacter(position)

    public isInteractionVisible(
        position: Vector2,
        bounds?: WorldObjectBounds,
        range = 48
    ): boolean {
        const map = this.mapVisibility
        const from = this.playerPosition
        if (!map || !from || !this.isPositionVisible(position)) return false
        return interactionHasLineOfSight(map, from, position, bounds, range)
    }

    public readonly characterPosition = (id: string): Vector2 | undefined =>
        this.characters?.position(id)

    public isCharacterVisible(id: string): boolean {
        return this.characters.visible(id)
    }

    private placeAttachedViews(): void {
        this.worldActors.repositionCarts()
        this.autoAction.reposition()
        this.statusViews.reposition()
        this.combatEffects.reposition()
        this.prayerAreas.reposition(this.characterPosition)
        this.combatTarget.reposition()
    }
}
