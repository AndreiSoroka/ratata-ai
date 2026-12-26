export const ATLAS_COLUMNS = 34
export const ATLAS_ROWS = 24
export const ATLAS_SIZE = ATLAS_COLUMNS * ATLAS_ROWS

// The two keyboards start halfway across the packed sheet. Wide keys occupy
// consecutive cells, and the L-shaped Enter includes the end of the next row.
const keyboardRows = [
    [
        'Esc',
        'F1',
        'F2',
        'F3',
        'F4',
        'F5',
        'F6',
        'F7',
        'F8',
        'F9',
        'F10',
        'F11',
        'F12',
        '~',
        '!',
        '@',
        '#',
    ],
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '+', '=', '_', '|', ['Backspace', 2]],
    ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P', '[', ']', '{', '}', '\\', ['Enter', 2, 2]],
    ['ShiftArrow', 'A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', "'", '"', ':', ';', '*'],
    [
        'SpaceSymbol',
        'Meta',
        'Z',
        'X',
        'C',
        'V',
        'B',
        'N',
        'M',
        '<',
        '>',
        '?',
        '/',
        'ArrowUp',
        'ArrowRight',
        'ArrowDown',
        'ArrowLeft',
    ],
    [
        ['Alt', 2],
        ['Tab', 2],
        ['Delete', 2],
        ['End', 2],
        ['NumLock', 2],
        '.',
        '$',
        '%',
        '^',
        '¢',
        '(',
        ')',
    ],
    [
        ['Ctrl', 2],
        ['CapsLock', 2],
        ['Home', 2],
        ['PageUp', 2],
        ['PageDown', 2],
        ',',
        'Menu',
        'Blank',
        'Record',
        ['Space', 3],
    ],
    [
        ['Shift', 2],
        ['Insert', 2],
        ['PrintScreen', 2],
        ['ScrollLock', 2],
        ['Pause', 2],
        'MediaPlay',
        'MediaPause',
        'MediaStop',
        'MediaRewind',
        'MediaFastForward',
        'MediaPrevious',
        'MediaNext',
    ],
] as const

type KeyCell = (typeof keyboardRows)[number][number]
export type KenneyKeyboardIcon = Extract<KeyCell, string> | Exclude<KeyCell, string>[0]
export type KenneyInputIcon = KenneyKeyboardIcon | `tile-${number}`

export interface KenneyInputPromptProps {
    icon: KenneyInputIcon
    variant?: 'light' | 'dark'
    /** Size of one atlas cell in CSS pixels. */
    size?: number
    /** Defaults to the key name. An empty string marks a decorative icon. */
    label?: string
}

interface Region {
    tile: number
    width: number
    height: number
}

const keyboard = new Map<string, Region>()
for (const [row, cells] of keyboardRows.entries()) {
    let tile = row * ATLAS_COLUMNS + ATLAS_COLUMNS / 2
    for (const cell of cells) {
        const [name, width = 1, height = 1] = typeof cell === 'string' ? ([cell] as const) : cell
        keyboard.set(name, { tile, width, height })
        tile += width
    }
}

export const keyboardIcons = Array.from(keyboard.keys()) as KenneyKeyboardIcon[]

export function isKenneyKeyboardIcon(value: string): value is KenneyKeyboardIcon {
    return keyboard.has(value)
}

export function resolveInputIcon(
    icon: KenneyInputIcon,
    variant?: 'light' | 'dark'
): Region | undefined {
    const key = keyboard.get(icon)
    if (key) {
        const offset = variant === 'dark' ? keyboardRows.length * ATLAS_COLUMNS : 0
        return { ...key, tile: key.tile + offset }
    }
    if (typeof icon !== 'string' || !/^tile-(0|[1-9]\d{0,2})$/.test(icon)) return
    const tile = Number(icon.slice(5))
    if (tile < ATLAS_SIZE) return { tile, width: 1, height: 1 }
}
