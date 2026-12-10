import { expect, it } from 'vitest'

import { compareContexts } from './compareContexts'
it('compares nested contexts, preserving actual nulls and distinguishing removed values', () => {
    const a = {
        events: [{ text: 'до' }],
        conversation: null,
        order: 'follow',
        '/': { '~': 1 },
    }
    const b = {
        events: [{ text: 'после' }],
        conversation: null,
        task: { id: 'next' },
        '/': { '~': 2 },
    }
    expect(compareContexts(a, b)).toEqual([
        { path: '/events/0/text', before: 'до', after: 'после' },
        { path: '/order', before: 'follow', after: undefined },
        { path: '/~1/~0', before: 1, after: 2 },
        { path: '/task', before: undefined, after: { id: 'next' } },
    ])
    expect(compareContexts(a, structuredClone(a))).toEqual([])
})
