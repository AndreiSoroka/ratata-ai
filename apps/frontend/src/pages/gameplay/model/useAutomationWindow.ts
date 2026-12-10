import { nextTick, ref, watch } from 'vue'

import { focusWorldInput } from '@/game/ui/keyboardOwnership'

type AutomationWindow = 'markers' | 'scenarios'
interface ScenarioEditor {
    guardDraft(action: () => void): Promise<void>
}

export function useAutomationWindow(identity: () => string, prepare: () => void) {
    const activeWindow = ref<AutomationWindow | null>(null)
    const editor = ref<ScenarioEditor>()

    function transition(action: () => void): void {
        if (activeWindow.value === 'scenarios' && editor.value) void editor.value.guardDraft(action)
        else action()
    }

    function open(window: AutomationWindow): void {
        if (activeWindow.value === window) return
        transition(() => {
            prepare()
            activeWindow.value = window
        })
    }

    function requestClose(next: () => void): void {
        transition(() => {
            activeWindow.value = null
            next()
        })
    }

    // The editor has already confirmed a close initiated by its own button or Escape.
    function close(): void {
        activeWindow.value = null
        void nextTick(() => focusWorldInput())
    }

    watch(identity, () => {
        activeWindow.value = null
    })
    return { activeWindow, editor, open, close, requestClose }
}
