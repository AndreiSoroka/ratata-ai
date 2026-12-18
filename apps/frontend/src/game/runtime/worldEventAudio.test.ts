import { type GameEventPayload, type HeardAction } from '@my-game-ratata/contracts'
import type { PlayOptions, Sound, SoundTrack } from 'excalibur'
import { expect, it, vi } from 'vitest'

import type { WorldAmbienceSounds } from './worldAmbienceSounds'
import { WorldEventAudio } from './worldEventAudio'

function heard(overrides: Partial<HeardAction> = {}): GameEventPayload {
    return {
        kind: 'heard_action',
        heardAction: {
            id: 'hidden:1',
            effect: 'attack',
            locationId: 'forest',
            side: -1,
            faint: true,
            ...overrides,
        },
    }
}

it('pans an anonymous noise by side and plays each receipt only on its own map', async () => {
    const listener = { x: 8, y: 8 }
    const start = vi.fn<Sound['start']>().mockReturnValue(null)
    const attack = { isLoaded: true, start } as unknown as Sound
    const play = vi.fn<WorldAmbienceSounds['play']>()
    const audio = new WorldEventAudio(new Map([['attack', attack]]), { play })
    audio.receive(heard(), 'city', listener)
    expect(start).not.toHaveBeenCalled()
    audio.receive(heard(), 'forest', listener)
    audio.receive(heard(), 'forest', listener)
    expect(start).toHaveBeenCalledOnce()
    const options = start.mock.calls[0]?.[0]
    expect(options?.volume).toBe(0.3)
    const panner = {
        pan: { value: 0 },
        connect: vi.fn<(target: unknown) => void>(),
        disconnect: vi.fn<() => void>(),
    }
    const destination = {}
    const graph = {
        source: { connect: vi.fn<(target: unknown) => typeof panner>(() => panner) },
        audioContext: { createStereoPanner: vi.fn<() => typeof panner>(() => panner) },
        destination,
        track: { done: Promise.resolve() },
    }
    options?.onPlay?.(graph as unknown as Parameters<NonNullable<PlayOptions['onPlay']>>[0])
    expect(graph.source.connect).toHaveBeenCalledWith(panner)
    expect(panner.pan.value).toBe(-0.75)
    expect(panner.connect).toHaveBeenCalledWith(destination)
    await graph.track.done
    expect(panner.disconnect).toHaveBeenCalledOnce()

    const voice = { stop: vi.fn<() => void>(), done: Promise.resolve(true) }
    play.mockReturnValue(voice as unknown as SoundTrack)
    const prayer = heard({ id: 'hidden:2', effect: 'prayerWhisper', side: 1, faint: false })
    audio.receive(prayer, 'forest', listener)
    expect(play).toHaveBeenCalledWith('prayerWhisper', expect.objectContaining({ volume: 0.7 }))
    audio.stop()
    expect(voice.stop).toHaveBeenCalledOnce()
})
