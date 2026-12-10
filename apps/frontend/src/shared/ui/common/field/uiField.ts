import type { FantasyBorderVariant } from '@/shared/ui/external/fantasy-ui-borders/border'

export interface UiFieldProps {
    border?: FantasyBorderVariant
    borderWidth?: number
    focusRing?: boolean
    invalid?: boolean
}

export type UiInputType =
    | 'text'
    | 'search'
    | 'email'
    | 'password'
    | 'tel'
    | 'url'
    | 'number'
    | 'checkbox'
    | 'radio'
    | 'range'

export interface UiInputProps extends UiFieldProps {
    type?: UiInputType
    framed?: boolean
}

export type UiSelectProps = UiFieldProps

interface UiFieldHandle<Element extends HTMLInputElement | HTMLTextAreaElement> {
    readonly element: Element | null
    focus(options?: FocusOptions): void
    select(): void
}

export type UiInputHandle = UiFieldHandle<HTMLInputElement>
export type UiTextareaHandle = UiFieldHandle<HTMLTextAreaElement>
