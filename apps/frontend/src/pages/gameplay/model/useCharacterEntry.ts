import {
    type CharacterArchetype,
    type CharacterSnapshot,
    type HeroClass,
    isPlayerResumeToken,
} from '@my-game-ratata/contracts'
import { onBeforeUnmount, onMounted } from 'vue'

import type { useHeroName } from '../../../game/names/useHeroName'
import type { RatataGameOptions } from '../../../game/runtime/runtimeOptions'
import { createCharacterResumeSession } from './characterResumeSession'

type HeroName = ReturnType<typeof useHeroName>
type ResumeIdentity = NonNullable<RatataGameOptions['resumeIdentity']>
interface EntryRequest {
    nickname: string
    createOnly?: boolean
    archetype: CharacterArchetype | undefined
    heroClass: HeroClass | undefined
    requestResumeToken: boolean
    resumeToken?: string | undefined
    connectionToken?: string | undefined
    resumeIdentity?: ResumeIdentity
    onResumeToken: NonNullable<RatataGameOptions['onResumeToken']>
    onJoinRejected: (code: string | undefined) => void
    onJoinAccepted: (player: CharacterSnapshot, serverEpoch: string | undefined) => void
}

interface CharacterEntryOptions {
    heroName: Pick<HeroName, 'attempt' | 'setManually'>
    selectedCharacter: () => { archetype: CharacterArchetype; heroClass: HeroClass }
    debugCharacterSelection: () => boolean
    canEnterWorld: () => Promise<boolean>
    started: () => boolean
    activate: (request: EntryRequest) => Promise<void>
}

export function useCharacterEntry(options: CharacterEntryOptions) {
    const resume = createCharacterResumeSession()
    const life = createLifeCredentials(resume)
    let entering = false
    let disposed = false

    function readDraft() {
        return {
            ...options.heroName.attempt(),
            ...options.selectedCharacter(),
        }
    }

    function joinSelection(draft: ReturnType<typeof readDraft>, automatic: boolean) {
        const archetype =
            !automatic && options.debugCharacterSelection() ? draft.archetype : undefined
        const useBackground = !automatic && (archetype === undefined || archetype === 'human')
        return { archetype, heroClass: useBackground ? draft.heroClass : undefined }
    }

    async function enter(automatic: boolean): Promise<void> {
        if (entering || options.started() || disposed) return
        const attempt = readDraft()
        entering = true
        try {
            if (!(await options.canEnterWorld()) || disposed || options.started()) return
            const current = readDraft()
            if (
                current.nickname !== attempt.nickname ||
                current.createOnly !== attempt.createOnly ||
                current.archetype !== attempt.archetype ||
                current.heroClass !== attempt.heroClass
            )
                return
            const token = attempt.createOnly ? undefined : resume.tokenFor(attempt.nickname)
            life.clear()
            await options.activate({
                ...attempt,
                ...joinSelection(attempt, automatic),
                ...life.credentials(attempt.nickname, token, attempt.onJoinAccepted),
            })
        } finally {
            entering = false
        }
    }

    function reconnect(): boolean {
        const active = life.current()
        if (disposed || !active || !resume.sameBackend()) return false
        void options.activate({
            nickname: active.nickname,
            resumeIdentity: active.identity,
            connectionToken: active.connectionToken,
            archetype: undefined,
            heroClass: undefined,
            ...life.credentials(active.nickname, active.token),
        })
        return true
    }

    onMounted(() => {
        const previous = resume.automatic()
        if (!previous || options.started()) return
        options.heroName.setManually(previous)
        void enter(true)
    })
    onBeforeUnmount(() => {
        disposed = true
    })

    return {
        joinGame: () => enter(false),
        reconnect,
        pauseEntry: () => {
            life.clear()
            resume.pause()
        },
        retireCharacter: life.retire,
    }
}

interface IssuedCredentials {
    nickname: string
    token: string
    connectionToken?: string
}

function createLifeCredentials(resume: ReturnType<typeof createCharacterResumeSession>) {
    let active: (IssuedCredentials & { identity: ResumeIdentity }) | undefined
    function credentials(name: string, token?: string, accepted?: () => void) {
        let issued: IssuedCredentials | undefined
        return {
            requestResumeToken: resume.canPersist,
            resumeToken: token,
            onResumeToken: (nickname: string, value: string, connectionToken?: string) => {
                if (!isPlayerResumeToken(value)) return
                issued = { nickname, token: value }
                if (isPlayerResumeToken(connectionToken)) issued.connectionToken = connectionToken
            },
            onJoinAccepted: (player: CharacterSnapshot, serverEpoch: string | undefined) => {
                accepted?.()
                const nickname = player.nickname
                const current = issued?.nickname === nickname ? issued : undefined
                const key = current?.token ?? token
                if (!key) return
                // Only this page can replace its current connection. Persist the life key alone.
                active = {
                    ...current,
                    nickname,
                    token: key,
                    identity: { playerId: player.id, serverEpoch },
                }
                resume.remember(nickname, key)
            },
            onJoinRejected: (code: string | undefined) => {
                if (code === 'resume_invalid' && token) {
                    active = undefined
                    resume.forget(name, token)
                }
            },
        }
    }

    return {
        credentials,
        current: () => active,
        retire: () => {
            if (active) resume.forget(active.nickname, active.token)
            active = undefined
        },
        clear: () => {
            active = undefined
        },
    }
}
