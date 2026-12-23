import type { LocalizedMessage } from '@my-game-ratata/contracts'
import { watch, type WatchHandle } from 'vue'

import { tLocalized } from '@/shared/lib/i18n'

interface SnapshotNotice {
    notice?: string | null
    noticeId?: number | string
    noticeMessage?: LocalizedMessage
}

export interface TransientNotices {
    session: (epoch: string | undefined, playerId: string | undefined) => void
    show: (text: string | (() => string)) => void
    observe: (source: string, value: SnapshotNotice | undefined) => void
    observeReceipt: (source: string, receipt: number | string, render: () => string) => void
    reset: () => void
}

/** Receipt identity, not repeated snapshot arrival, starts the display deadline. */
export function createTransientNotices(
    publish: (text: string) => void,
    durationMs = 5_000
): TransientNotices {
    const receipts = new Map<string, number | string>()
    let sessionKey = ''
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopRendering: WatchHandle | undefined
    const clear = () => {
        clearTimeout(timer)
        timer = undefined
        stopRendering?.()
        stopRendering = undefined
    }
    const show = (text: string | (() => string)): void => {
        clear()
        if (typeof text === 'string') publish(text)
        else
            stopRendering = watch(text, (value) => publish(value), {
                immediate: true,
                flush: 'sync',
            })
        if (text) timer = setTimeout(() => show(''), durationMs)
    }
    const observeReceipt: TransientNotices['observeReceipt'] = (source, receipt, render) => {
        if (receipts.get(source) === receipt) return
        receipts.set(source, receipt)
        show(render)
    }
    function reset(): void {
        sessionKey = ''
        receipts.clear()
        show('')
    }
    return {
        session(epoch, playerId): void {
            const key = JSON.stringify([epoch, playerId])
            if (sessionKey === key) return
            reset()
            sessionKey = key
        },
        show,
        observeReceipt,
        observe(source, value): void {
            if (!value?.notice && !value?.noticeMessage) return
            const receipt = value.noticeId ?? value.notice
            if (receipt === undefined || receipt === null) return
            observeReceipt(source, receipt, () =>
                tLocalized(value.noticeMessage, value.notice ?? '')
            )
        },
        reset,
    }
}
