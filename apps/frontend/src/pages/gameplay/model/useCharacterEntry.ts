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
    resumeIdentity?: ResumeIdentity
    onResumeToken: (nickname: string, token: string) => void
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

function createLifeCredentials(resume: ReturnType<typeof createCharacterResumeSession>) {
    let active: { nickname: string; token: string; identity: ResumeIdentity } | undefined
    function credentials(name: string, token?: string, accepted?: () => void) {
        let issued: { nickname: string; token: string } | undefined
        return {
            requestResumeToken: resume.canPersist,
            resumeToken: token,
            onResumeToken: (nickname: string, value: string) => {
                if (isPlayerResumeToken(value)) issued = { nickname, token: value }
            },
            onJoinAccepted: (player: CharacterSnapshot, serverEpoch: string | undefined) => {
                accepted?.()
                const nickname = player.nickname
                const key = issued?.nickname === nickname ? issued.token : token
                if (!key) return
                // Keep this life's credential even if another tab later changes browser storage.
                active = { nickname, token: key, identity: { playerId: player.id, serverEpoch } }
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
