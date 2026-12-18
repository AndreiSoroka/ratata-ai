import {
    type GameEventPayload,
    type HeardAction,
    type Vector2,
    WORLD_SOUND_RADII,
    type WorldAudioCue,
} from '@my-game-ratata/contracts'
import type { PlayOptions, Sound } from 'excalibur'

import type { GameSoundId } from '../assets/soundCatalog'
import { footstepGain } from './footsteps'
import { SoundVoices } from './soundVoices'
import type { WorldAmbienceSounds } from './worldAmbienceSounds'

const personalSounds = new Map<GameEventPayload['kind'], GameSoundId>([
    ['item_eat', 'drink'],
    ['item_pickup', 'pickup'],
    ['item_stash', 'stash'],
])

const receiptLimit = 128

export class WorldEventAudio {
    private readonly voices = new SoundVoices(12)
    private readonly fallVoices = new SoundVoices(2)
    private readonly receipts = new Set<string>()
    private epoch: string | undefined
    private playerId: string | undefined

    public constructor(
        private readonly sounds: ReadonlyMap<GameSoundId, Sound>,
        private readonly casts?: Pick<WorldAmbienceSounds, 'play'>
    ) {}

    public observeSession(epoch: string | undefined, playerId: string | undefined): void {
        if (this.epoch === epoch && this.playerId === playerId) return
        this.stop()
        this.receipts.clear()
        this.epoch = epoch
        this.playerId = playerId
    }

    public receive(event: GameEventPayload, locationId: string, listener: Vector2): void {
        if (event.heardAction !== undefined) {
            this.playHeardAction(event.heardAction, locationId)
            return
        }
        if (event.audioCue !== undefined) {
            this.playCue(event.audioCue, locationId, listener)
            return
        }
        if (event.kind === 'item_pickup' && event.chestId !== undefined) return
        const sound = personalSounds.get(event.kind)
        if (sound !== undefined && event.actorId === this.playerId) {
            this.voices.play(this.sounds.get(sound), { volume: 1 })
        }
    }

    private playHeardAction(cue: HeardAction, locationId: string): void {
        if (cue.locationId !== locationId || !this.recordCue(cue.id)) return
        const options: PlayOptions = {
            volume: cue.faint ? 0.3 : 0.7,
            onPlay: ({ audioContext, source, destination, track }) => {
                if (!cue.side || !audioContext.createStereoPanner) {
                    source.connect(destination)
                    return
                }
                const panner = audioContext.createStereoPanner()
                panner.pan.value = cue.side * 0.75
                source.connect(panner).connect(destination)
                const disconnect = () => panner.disconnect()
                void track.done.then(disconnect, disconnect)
            },
        }
        const { effect } = cue
        if (effect === 'attack') this.voices.play(this.sounds.get(effect), options)
        else this.voices.playTrack(() => this.casts?.play(effect, options))
    }

    public playOwnFall(actorId: string, cue: WorldAudioCue | undefined): void {
        if (actorId !== this.playerId || cue?.effect !== 'dungeonFall' || !this.recordCue(cue.id))
            return
        this.fallVoices.play(this.sounds.get(cue.effect), { volume: 1 })
    }

    private playCue(cue: WorldAudioCue, locationId: string, listener: Vector2): void {
        if (cue.locationId !== locationId) return
        const radius = WORLD_SOUND_RADII[cue.effect]
        const distance = Math.hypot(listener.x - cue.position.x, listener.y - cue.position.y)
        if (!Number.isFinite(distance) || !(radius > 0) || !this.recordCue(cue.id)) return
        const volume = footstepGain(distance, radius) * (cue.obstructed ? 0.5 : 1)
        if (volume > 0) this.voices.play(this.sounds.get(cue.effect), { volume })
    }

    private recordCue(id: string): boolean {
        if (this.receipts.has(id)) return false
        this.receipts.add(id)
        if (this.receipts.size > receiptLimit) {
            this.receipts.delete(this.receipts.values().next().value!)
        }
        return true
    }

    public stop(keepFallSound = false): void {
        this.voices.stop()
        if (!keepFallSound) this.fallVoices.stop()
    }
}
