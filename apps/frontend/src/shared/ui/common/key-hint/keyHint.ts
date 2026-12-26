import {
    isKenneyKeyboardIcon,
    type KenneyInputPromptProps,
    type KenneyKeyboardIcon,
} from '@/shared/ui/external'

const groups = {
    WASD: ['W', 'A', 'S', 'D'],
    Arrows: ['ArrowLeft', 'ArrowUp', 'ArrowDown', 'ArrowRight'],
    '←': ['ArrowLeft'],
    '→': ['ArrowRight'],
    '↑': ['ArrowUp'],
    '↓': ['ArrowDown'],
    '−': ['-'],
} as const satisfies Record<string, readonly KenneyKeyboardIcon[]>

export type KeyHintKey = KenneyKeyboardIcon | keyof typeof groups | '1–4'
export interface UiKeyHintProps extends Pick<KenneyInputPromptProps, 'size' | 'variant'> {
    text: string
    /** Only replace explicitly declared shortcuts in a localized UI hint. */
    keys: readonly KeyHintKey[]
}

type KeyPart = { icon: KenneyKeyboardIcon } | { separator: string }
type KeyGroup = { label: string; parts: KeyPart[] }

function shortcut(token: string): KeyHintKey | undefined {
    if (/^(стрелки|стрелками|arrows|arrow keys)$/iu.test(token)) return 'Arrows'
    if (token === 'Пробел') return 'Space'
    if (token === '1–4' || isKenneyKeyboardIcon(token)) return token
    if (Object.hasOwn(groups, token)) return token as keyof typeof groups
}

function keyParts(key: KeyHintKey): KeyPart[] {
    if (key === '1–4') return [{ icon: '1' }, { separator: '–' }, { icon: '4' }]
    if (isKenneyKeyboardIcon(key)) return [{ icon: key }]
    return groups[key].map((icon) => ({ icon }))
}

// Keep alternatives and chords on one line. Ordinary words and numbers stay intact.
export function keyHintParts(text: string, keys: readonly KeyHintKey[]): (string | KeyGroup)[] {
    const result: (string | KeyGroup)[] = []
    let end = 0
    for (const match of text.matchAll(/[Aa]rrow keys|1–4|[\p{L}\p{N}_]+|[^\s]/gu)) {
        const token = match[0]
        const key = shortcut(token)
        if (!key || !keys.includes(key)) continue
        const between = text.slice(end, match.index)
        const previous = result.at(-1)
        if (previous && typeof previous !== 'string' && /^ *[+/–]? *$/.test(between)) {
            previous.label += between + token
            if (between.trim()) previous.parts.push({ separator: between.trim() })
            previous.parts.push(...keyParts(key))
        } else {
            if (between) result.push(between)
            result.push({ label: token, parts: keyParts(key) })
        }
        end = match.index + token.length
    }
    if (end < text.length) result.push(text.slice(end))
    return result
}
