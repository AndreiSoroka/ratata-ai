import crosshair from './assets/icon_crosshair.png'
import hand from './assets/icon_hand.png'
import chevrons from './assets/icon_jump.png'
import search from './assets/icon_search.png'
import sword from './assets/icon_sword.png'

export const mobileButtonIcons = { sword, hand, crosshair, chevrons, search }
export type KenneyMobileButtonIcon = keyof typeof mobileButtonIcons

export interface KenneyMobileButtonProps {
    label: string
    icon?: KenneyMobileButtonIcon
    active?: boolean
}
