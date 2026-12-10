import './scenarioPresentation.css'

import { shallowRef, type VNode } from 'vue'

import { renderVueStory } from '@/shared/lib/storybook'

export function renderScenarioField<T>(
    initial: T,
    field: (value: T, update: (next: T) => void) => VNode
): HTMLElement {
    const value = shallowRef(initial)
    function update(next: T): void {
        value.value = next
    }
    const host = renderVueStory(
        () => field(value.value, update),
        {},
        { padding: '16px', background: 'var(--ui-dark-panel-surface)' }
    )
    host.classList.add('automation-fields')
    host.style.maxInlineSize = '480px'
    host.style.minHeight = '0'
    return host
}
