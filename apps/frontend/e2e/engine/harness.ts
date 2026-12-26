import { AudioContextFactory, Future } from 'excalibur'

import { verifyAmbience, verifyForcedSilentAmbience, verifyGestureAmbience } from './ambienceProbe'
import { verifyAudio } from './audioProbe'
import { verifyBattleMusic } from './battleMusicProbe'
import { verifyCastAndWaterAudio } from './castAndWaterProbe'
import { verifyDungeonDoorCry } from './doorCryProbe'
import { verifyDungeonDoorArt } from './dungeonDoorArtProbe'
import { verifyDungeonExit, verifyDungeonFixtures } from './dungeonFixturesProbe'
import {
    verifyDungeonAscents,
    verifyDungeonLanding,
    verifyDungeonStairMasonry,
    verifySecretMouth,
} from './dungeonLandingProbe'
import { verifyDungeonLighting } from './dungeonLightingProbe'
import { verifyNativeMasonry, verifyNativeMasonryColumns } from './dungeonNativeMasonryProbe'
import { verifyDungeonPartition, verifyDungeonWallStrips } from './dungeonPartitionProbe'
import { verifyDungeonSideStairs } from './dungeonSideStairsProbe'
import { verifyDungeonStairPerspective } from './dungeonStairPerspectiveProbe'
import { verifyDungeonMasonryEdges, verifyDungeonWallJunctions } from './dungeonWallJunctionProbe'
import { verifyCancellation, verifyReentry, verifyStartupFailures } from './lifecycleProbe'
import { verifyPlotStages } from './plotStagesProbe'
import {
    verifyAshExhaustionRendering,
    verifyHolyImpactRendering,
    verifyRendering,
} from './renderingProbe'
import {
    verifyReducedWaterMotion,
    verifyWaterFallback,
    verifyWaterRendering,
} from './waterRenderingProbe'

interface EngineHarness {
    plotStages: typeof verifyPlotStages
    render: () => ReturnType<typeof verifyRendering>
    ashExhaustion: () => ReturnType<typeof verifyAshExhaustionRendering>
    holyImpact: () => ReturnType<typeof verifyHolyImpactRendering>
    dungeon: () => ReturnType<typeof verifyDungeonLighting>
    dungeonLanding: () => ReturnType<typeof verifyDungeonLanding>
    dungeonAscents: typeof verifyDungeonAscents
    dungeonStairMasonry: typeof verifyDungeonStairMasonry
    dungeonSideStairs: typeof verifyDungeonSideStairs
    dungeonStairPerspective: typeof verifyDungeonStairPerspective
    dungeonPartition: typeof verifyDungeonPartition
    dungeonWallStrips: typeof verifyDungeonWallStrips
    dungeonWallJunctions: typeof verifyDungeonWallJunctions
    dungeonMasonryEdges: typeof verifyDungeonMasonryEdges
    nativeMasonry: typeof verifyNativeMasonry
    nativeMasonryColumns: typeof verifyNativeMasonryColumns
    dungeonExit: typeof verifyDungeonExit
    dungeonDoorArt: typeof verifyDungeonDoorArt
    secretMouth: typeof verifySecretMouth
    dungeonFixtures: typeof verifyDungeonFixtures
    water: () => ReturnType<typeof verifyWaterRendering>
    waterFallback: () => ReturnType<typeof verifyWaterFallback>
    waterReducedMotion: () => ReturnType<typeof verifyReducedWaterMotion>
    audio: () => ReturnType<typeof verifyAudio>
    ambience: () => ReturnType<typeof verifyAmbience>
    dungeonDoorCry: () => ReturnType<typeof verifyDungeonDoorCry>
    silentAmbience: () => ReturnType<typeof verifyForcedSilentAmbience>
    gestureAmbience: () => ReturnType<typeof verifyGestureAmbience>
    castAndWaterAudio: () => ReturnType<typeof verifyCastAndWaterAudio>
    battleMusic: () => ReturnType<typeof verifyBattleMusic>
    cancel: () => ReturnType<typeof verifyCancellation>
    fail: () => ReturnType<typeof verifyStartupFailures>
    reenter: (entries: number) => ReturnType<typeof verifyReentry>
}

declare global {
    interface Window {
        engineHarness: EngineHarness
    }
}

const unlock = document.querySelector('#unlock-audio')
if (unlock === null) throw new Error('Audio unlock button is missing')
const audioReady = new Future<AudioContext>()
unlock.addEventListener(
    'click',
    (event) => {
        if (!event.isTrusted || !navigator.userActivation.isActive) {
            audioReady.reject(new Error('Engine harness requires an actual user gesture'))
            return
        }
        const context = AudioContextFactory.create()
        void context.resume().then(
            () => audioReady.resolve(context),
            (error: unknown) =>
                audioReady.reject(new Error('Web Audio could not start', { cause: error }))
        )
    },
    { once: true }
)

window.engineHarness = {
    plotStages: () => audioReady.promise.then(verifyPlotStages),
    render: () => audioReady.promise.then(verifyRendering),
    ashExhaustion: () => audioReady.promise.then(verifyAshExhaustionRendering),
    holyImpact: () => audioReady.promise.then(verifyHolyImpactRendering),
    dungeon: () => audioReady.promise.then(verifyDungeonLighting),
    dungeonLanding: () => audioReady.promise.then(verifyDungeonLanding),
    dungeonAscents: () => audioReady.promise.then(verifyDungeonAscents),
    dungeonStairMasonry: () => audioReady.promise.then(verifyDungeonStairMasonry),
    dungeonSideStairs: (views) => audioReady.promise.then(() => verifyDungeonSideStairs(views)),
    dungeonStairPerspective: (views) =>
        audioReady.promise.then(() => verifyDungeonStairPerspective(views)),
    dungeonPartition: () => audioReady.promise.then(verifyDungeonPartition),
    dungeonWallStrips: () => audioReady.promise.then(verifyDungeonWallStrips),
    dungeonWallJunctions: (views) =>
        audioReady.promise.then(() => verifyDungeonWallJunctions(views)),
    dungeonMasonryEdges: () => audioReady.promise.then(verifyDungeonMasonryEdges),
    nativeMasonry: () => audioReady.promise.then(verifyNativeMasonry),
    nativeMasonryColumns: (reveals) =>
        audioReady.promise.then(() => verifyNativeMasonryColumns(reveals)),
    dungeonExit: () => audioReady.promise.then(verifyDungeonExit),
    dungeonDoorArt: (doors, id) => audioReady.promise.then(() => verifyDungeonDoorArt(doors, id)),
    secretMouth: (reveals) => audioReady.promise.then(() => verifySecretMouth(reveals)),
    dungeonFixtures: (spikes) => audioReady.promise.then(() => verifyDungeonFixtures(spikes)),
    water: () => audioReady.promise.then(verifyWaterRendering),
    waterFallback: () => audioReady.promise.then(verifyWaterFallback),
    waterReducedMotion: () => audioReady.promise.then(verifyReducedWaterMotion),
    audio: () => audioReady.promise.then(verifyAudio),
    ambience: () => audioReady.promise.then(verifyAmbience),
    dungeonDoorCry: () => audioReady.promise.then(verifyDungeonDoorCry),
    silentAmbience: () => audioReady.promise.then(verifyForcedSilentAmbience),
    gestureAmbience: () =>
        audioReady.promise.then((context) => verifyGestureAmbience(context, unlock)),
    castAndWaterAudio: () => audioReady.promise.then(verifyCastAndWaterAudio),
    battleMusic: () => audioReady.promise.then(verifyBattleMusic),
    cancel: () => audioReady.promise.then(verifyCancellation),
    fail: () => audioReady.promise.then(verifyStartupFailures),
    reenter: (entries) => audioReady.promise.then(() => verifyReentry(entries)),
}
