import type {
    CharacterSnapshot,
    ClientMessage,
    WorldLocation,
    WorldSnapshot,
} from '@my-game-ratata/contracts'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { h, nextTick, ref } from 'vue'

import App from '@/app/App.vue'

import type { RatataGameOptions } from '../../../game/runtime/runtimeOptions'
import {
    adventureFixture,
    characterFixture,
    worldFixture,
} from '../../../game/testing/characterFixture'
import { stubReadyGameServer } from '../../../game/testing/stubReadyGameServer'
import { createCharacterResumeSession } from './characterResumeSession'
import { useGameplaySession } from './useGameplaySession'

const runtime = vi.hoisted(() => ({
    attempts: [] as RatataGameOptions[],
    stop: vi.fn<(reason?: 'logout') => void>(),
    send: vi.fn<(command: ClientMessage) => void>(),
}))
vi.mock('../../../game/runtime/ratataGame', () => ({
    RatataGame: class {
        constructor(private readonly options: RatataGameOptions) {}
        start() {
            runtime.attempts.push(this.options)
            this.options.onStatus('Connecting')
            return Promise.resolve()
        }
        stop = runtime.stop
        sendCommand = runtime.send
        isCharacterVisible = () => true
    },
}))

const player = characterFixture('hero', { nickname: 'Север' })
const key = 'A'.repeat(43)
const world = (hero: CharacterSnapshot = player): WorldSnapshot => ({
    ...worldFixture([hero]),
    serverEpoch: 'world',
})
const current = () => runtime.attempts.at(-1)!
function accept(options = current(), snapshot = world()) {
    options.onStatus('Loading map')
    options.onSnapshot(snapshot, player.id)
}
async function disconnect() {
    current().onStatus('Disconnected')
    current().onDisconnected?.()
    await nextTick()
}

let unmount: (() => void) | undefined
beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    vi.useFakeTimers()
})
afterEach(() => {
    unmount?.()
    unmount = undefined
    vi.restoreAllMocks()
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
    runtime.attempts.length = 0
})

async function join({
    generated = false,
    credential = true,
    connectionToken = 'C'.repeat(43),
} = {}) {
    let session!: ReturnType<typeof useGameplaySession>
    const ready = vi.fn<() => Promise<boolean>>(async () => true)
    const wrapper = mount({
        setup() {
            session = useGameplaySession(ref(false), ready, () => true)
            return () => h('div', { ref: session.gameHost })
        },
    })
    unmount = () => wrapper.unmount()
    if (!generated) session.heroName.setManually(' Север ')
    await session.joinGame()
    if (credential) current().onResumeToken?.(player.nickname, key, connectionToken)
    accept()
    current().onStatus('Connected')
    await nextTick()
    return { session, ready }
}

it('keeps the replacement key only in the open page and rotates it on accepted returns', async () => {
    const first = 'C'.repeat(43)
    const second = 'D'.repeat(43)
    const { session } = await join({ connectionToken: first })
    expect(current().connectionToken).toBeUndefined()
    await disconnect()
    expect(current().connectionToken === first).toBe(true)
    current().onResumeToken?.(player.nickname, key, second)
    accept()
    current().onStatus('Connected')
    for (const storage of [localStorage, sessionStorage]) {
        expect(JSON.stringify(storage).includes(first)).toBe(false)
        expect(JSON.stringify(storage).includes(second)).toBe(false)
    }
    await disconnect()
    session.retryConnection()
    await nextTick()
    expect(current().connectionToken === second).toBe(true)
    current().onResumeToken?.(player.nickname, key, 'bad')
    accept()
    await disconnect()
    session.retryConnection()
    await nextTick()
    expect(current().connectionToken).toBeUndefined()
    expect(current().resumeToken === key).toBe(true)
    session.cancelConnection()
    await session.joinGame()
    expect(current().connectionToken).toBeUndefined()
    expect(current().resumeToken === key).toBe(true)
})

it('keeps chat and notice receipts private during recovery and forgets them on exit', async () => {
    const { session } = await join()
    const notice = 'Собрано +1'
    const received = (noticeId: number) => ({
        ...world(),
        adventure: { ...adventureFixture(), notice, noticeId },
    })
    current().onSnapshot(received(1), player.id)
    current().onEvent?.({ kind: 'chat', actorId: 'other', speechId: 1, text: 'Привет' })
    expect(session.notice.value).toBe(notice)
    await disconnect()
    expect(session.notice.value).toBe('')
    expect(session.chatHistory.entries.value).toEqual([])
    current().onError('failed')
    session.retryConnection()
    await nextTick()
    expect(session.chatHistory.entries.value).toEqual([])
    accept(current(), received(1))
    expect(session.chatHistory.entries.value.map((entry) => entry.text)).toEqual(['Привет'])
    expect(session.notice.value).toBe('')
    current().onSnapshot(received(2), player.id)
    expect(session.notice.value).toBe(notice)
    await disconnect()
    session.cancelConnection()
    await session.joinGame()
    accept(current(), received(2))
    expect(session.chatHistory.entries.value).toEqual([])
    expect(session.notice.value).toBe(notice)
})

it.each([true, false])(
    'returns using only the accepted life (generated name %s)',
    async (generated) => {
        const { session, ready } = await join({ generated })
        expect(current().createOnly === true).toBe(generated)
        session.heroName.setManually('Другое имя')
        const other = createCharacterResumeSession()
        other.remember(player.nickname, 'B'.repeat(43))
        await disconnect()
        expect(ready).toHaveBeenCalledOnce()
        expect(runtime.attempts.length).toBe(2)
        expect(current().nickname).toBe(player.nickname)
        expect(current().resumeToken === key).toBe(true)
        expect(current().resumeIdentity).toEqual({ playerId: 'hero', serverEpoch: 'world' })
        expect(current().createOnly).toBeUndefined()
        expect(current().heroClass).toBeUndefined()
        expect(current().archetype).toBeUndefined()
        current().onError('rejected', 'resume_invalid')
        expect(session.connectionRecovery.value).toBe('invalid')
        expect(createCharacterResumeSession().tokenFor(player.nickname) === 'B'.repeat(43)).toBe(
            true
        )
        session.retryConnection()
        await nextTick()
        expect(runtime.attempts.length).toBe(2)
    }
)

it.each(['key', 'server'])(
    'never falls back to a name when the %s is unavailable',
    async (missing) => {
        const { session } = await join({ credential: missing !== 'key' })
        if (missing === 'server') vi.stubEnv('VITE_BACKEND_WS_URL', 'wss://another.example/ws')
        else createCharacterResumeSession().remember(player.nickname, key)
        await disconnect()
        session.retryConnection()
        await nextTick()
        expect(session.connectionRecovery.value).toBe('unavailable')
        expect(runtime.attempts.length).toBe(1)
    }
)

it('gives a fallen hero keyboard access to retry the map before the life choice takes focus', async () => {
    vi.useRealTimers()
    stubReadyGameServer()
    const app = mount(App, {
        attachTo: document.body,
        global: {
            stubs: { GameplayOverlay: true, GameplayAdventurePanel: true, NearbyInteraction: true },
        },
    })
    unmount = () => app.unmount()
    await app.get('#nickname').setValue(player.nickname)
    await app.get('form').trigger('submit')
    await flushPromises()
    current().onResumeToken?.(player.nickname, key)
    accept()
    current().onStatus('Connected')
    await nextTick()
    await disconnect()
    await flushPromises()
    accept(
        current(),
        world(characterFixture(player.id, { alive: false, nickname: player.nickname }))
    )
    await nextTick()
    current().onStatus('Map loading failed')
    current().onMapError?.('map')
    await nextTick()
    expect(app.find('.death-overlay').exists()).toBe(false)
    expect(document.activeElement).toBe(app.get('.game-error button').element)
    current().onMapError?.(null)
    current().onStatus('Connected')
    await nextTick()
    expect(document.activeElement).toBe(app.get('.death-overlay__card').element)
    expect(runtime.send).not.toHaveBeenCalledWith({ type: 'abandon_life' })
})

it('keeps the key of a newer life when a defeated tab returns to sign-in', async () => {
    const { session } = await join()
    current().onDefeat?.()
    expect(createCharacterResumeSession().tokenFor(player.nickname)).toBeUndefined()
    createCharacterResumeSession().remember(player.nickname, 'B'.repeat(43))
    session.leaveSession('hero-class')
    expect(createCharacterResumeSession().tokenFor(player.nickname) === 'B'.repeat(43)).toBe(true)
})

it('rejects a late welcome even if a background tab postpones the timeout callback', async () => {
    const { session } = await join()
    await disconnect()
    vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 10_001)
    current().onResumeToken?.(player.nickname, 'B'.repeat(43))
    accept()
    expect(session.connectionRecovery.value).toBe('failed')
    expect(session.snapshot.value).toBeUndefined()
    expect(createCharacterResumeSession().tokenFor(player.nickname) === key).toBe(true)
})

it('expires a pending join, ignores late callbacks and permits only one manual attempt at a time', async () => {
    const { session } = await join()
    const first = current()
    await disconnect()
    const expired = current()
    vi.advanceTimersByTime(9_999)
    expect(session.connectionRecovery.value).toBe('reconnecting')
    expect(session.snapshot.value).toBeUndefined()
    vi.advanceTimersByTime(1)
    expect(session.connectionRecovery.value).toBe('failed')
    expect(runtime.stop).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(60_000)
    session.retryConnection()
    session.retryConnection()
    await nextTick()
    expect(runtime.attempts.length).toBe(3)
    accept()
    current().onStatus('Connected')
    expired.onResumeToken?.(player.nickname, 'B'.repeat(43))
    accept(expired, world(characterFixture('stranger')))
    expired.onError('bad', 'resume_invalid')
    first.onDisconnected?.()
    first.onDefeat?.()
    first.onMapError?.('old map')
    vi.advanceTimersByTime(20_000)
    expect(session.status.value).toBe('Connected')
    expect(session.connectionRecovery.value).toBeUndefined()
    expect(session.defeated.value).toBe(false)
    expect(session.errorMessage.value).toBe('')
    expect(session.localCharacter.value?.id).toBe(player.id)
    expect(createCharacterResumeSession().tokenFor(player.nickname) === key).toBe(true)
    expect(runtime.stop).toHaveBeenCalledTimes(2)
})

it('counts uninterrupted time only from the first ready map after each return', async () => {
    const { session } = await join()
    await disconnect()
    accept()
    vi.advanceTimersByTime(40_000)
    expect(session.connectionRecovery.value).toBeUndefined()
    await disconnect()
    expect(session.connectionRecovery.value).toBe('failed')
    session.retryConnection()
    await nextTick()
    accept()
    current().onStatus('Connected')
    vi.advanceTimersByTime(14_999)
    await disconnect()
    expect(session.connectionRecovery.value).toBe('failed')
    session.retryConnection()
    await nextTick()
    accept()
    current().onStatus('Connected')
    vi.advanceTimersByTime(14_999)
    current().onStatus('Connected')
    vi.advanceTimersByTime(1)
    await disconnect()
    expect(session.connectionRecovery.value).toBe('reconnecting')
    expect(runtime.attempts.length).toBe(5)
})

it('restores a changed world and a fallen hero, keeping map retries separate from login', async () => {
    const { session } = await join()
    const initial = world()
    initial.party = {
        partyId: 'party',
        leaderId: player.id,
        members: [],
        jobs: [],
        activeJobs: [],
        invitations: [],
        notice: null,
    }
    current().onSnapshot(initial, player.id)
    current().onChatState({ active: true, draft: 'draft', maxLength: 100 })
    session.inventoryOpen.value = true
    session.planting.value = true
    session.game.value?.sendCommand({ type: 'attack' })
    current().onGraphicsRecovery?.('recovering')
    expect(runtime.attempts.length).toBe(1)
    await disconnect()
    expect(session.inventoryOpen.value || session.planting.value).toBe(false)
    expect(session.graphicsRecovery.value).toBeUndefined()
    expect(session.chatInput.value.draft).toBe('')
    const life = { retired: false, reviveUntil: 109_000, reviveMsLeft: 9_000 }
    const fallen = world(
        characterFixture(player.id, { nickname: player.nickname, alive: false, life })
    )
    fallen.location = { id: 'other' } as WorldLocation
    accept(current(), fallen)
    current().onStatus('Map loading failed')
    current().onMapError?.('map')
    vi.advanceTimersByTime(20_000)
    expect(session.connectionRecovery.value).toBeUndefined()
    expect(session.errorMessage.value).toBe('map')
    expect(session.worldInputBlocked.value).toBe(true)
    session.abandonLife()
    current().onMapError?.(null)
    current().onStatus('Connected')
    expect(session.snapshot.value?.location?.id).toBe('other')
    expect(session.snapshot.value?.party).toBeUndefined()
    expect(session.localCharacter.value?.life).toEqual(life)
    expect(runtime.send.mock.calls).toEqual([[{ type: 'attack' }]])
    expect(runtime.attempts.length).toBe(2)
})

it.each(['protocol', 'resume_busy', undefined])(
    'handles rejection %s and cancels without losing a valid key',
    async (code) => {
        const { session } = await join()
        await disconnect()
        current().onError('error', code)
        const state = code === 'protocol' ? 'incompatible' : code ? 'busy' : 'failed'
        expect(session.connectionRecovery.value).toBe(state)
        session.retryConnection()
        await nextTick()
        const last = current()
        expect(runtime.attempts.length).toBe(code === 'protocol' ? 2 : 3)
        session.cancelConnection()
        expect(runtime.stop).not.toHaveBeenCalledWith('logout')
        accept(last)
        last.onDisconnected?.()
        vi.advanceTimersByTime(30_000)
        expect(session.isStarted.value).toBe(false)
        expect(session.snapshot.value).toBeUndefined()
        expect(createCharacterResumeSession().automatic()).toBeUndefined()
        expect(createCharacterResumeSession().tokenFor(player.nickname) === key).toBe(true)
    }
)

it.each([true, false])('cancels the timer and startup on unmount (started %s)', async (started) => {
    const { session } = await join()
    const pending = disconnect()
    if (started) await pending
    unmount?.()
    unmount = undefined
    await nextTick()
    current().onDisconnected?.()
    vi.advanceTimersByTime(20_000)
    expect(runtime.stop).toHaveBeenCalledTimes(started ? 2 : 1)
    expect(runtime.stop).not.toHaveBeenCalledWith('logout')
    expect(runtime.attempts.length).toBe(started ? 2 : 1)
    expect(session.connectionRecovery.value).toBeUndefined()
})
