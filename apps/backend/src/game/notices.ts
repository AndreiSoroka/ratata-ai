import {
    type AuthoredPhrase,
    authoredPhrase,
    type AuthoredTextKey,
    type GameEventPayload,
    type LocalizedMessage,
} from '@my-game-ratata/contracts'

export interface NoticeState {
    notice: string | null
    noticeId: number
    noticeMessage?: LocalizedMessage
}

export function privateNoticeEvent(
    actorId: string,
    text: string,
    textMessage?: LocalizedMessage
): GameEventPayload {
    return {
        kind: 'notice',
        actorId,
        audienceIds: [actorId],
        text,
        ...(textMessage === undefined ? {} : { textMessage }),
    }
}

/** A receipt identifies a new action result, even when its text repeats. */
export function setNotice<Text extends string | null>(
    state: NoticeState,
    text: Text,
    message?: LocalizedMessage
): Text {
    state.notice = text
    if (message === undefined) {
        delete state.noticeMessage
    } else {
        state.noticeMessage = message
    }
    state.noticeId += 1
    return text
}

export function setAuthoredNotice(
    state: NoticeState,
    key: AuthoredTextKey,
    params?: LocalizedMessage['params']
): string {
    const { text, textMessage } = authoredPhrase(key, params)
    return setNotice(state, text, textMessage)
}

export function rejectAdventureAction(
    state: NoticeState,
    reason: AuthoredTextKey | AuthoredPhrase
) {
    const { text, textMessage } =
        typeof reason === 'string' ? authoredPhrase(reason) : reason
    return {
        accepted: false,
        error: setNotice(state, text, textMessage),
        errorMessage: textMessage,
        events: [],
    }
}

export class NoticeStore {
    private readonly states = new Map<string, NoticeState>()

    public set(actorId: string, notice: string | AuthoredPhrase): void {
        const state = this.states.get(actorId) ?? { notice: null, noticeId: 0 }
        if (typeof notice === 'string') {
            setNotice(state, notice)
        } else {
            setNotice(state, notice.text, notice.textMessage)
        }
        this.states.set(actorId, state)
    }

    public snapshot(actorId: string): NoticeState {
        return this.states.get(actorId) ?? { notice: null, noticeId: 0 }
    }

    public delete(actorId: string): void {
        this.states.delete(actorId)
    }
}
