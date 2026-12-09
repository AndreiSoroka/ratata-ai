import '../../../assets/app.css'

import {
    type CharacterArchetype,
    characterArchetypes,
    HERO_BACKGROUND_DEFINITIONS,
    type HeroClass,
    heroClasses,
} from '@my-game-ratata/contracts'
import type { Meta, StoryObj } from '@storybook/web-components-vite'
import { h, ref } from 'vue'

import { renderVueStory, type StorySlot, storySlot, storySlotControl } from '@/shared/lib/storybook'

import { parseStoryHeroClass } from '../../../game/stories/storyHeroClass'
import JoinGamePanel from './JoinGamePanel.vue'
import StartGameReadiness from './StartGameReadiness.vue'
import StartGameSettings from './StartGameSettings.vue'

interface StoryArgs {
    archetype: CharacterArchetype
    debugCharacterSelection: boolean
    heroClass: HeroClass
    nickname: string
    canJoin: boolean
    errorMessage: string
    settings: StorySlot
    readiness: StorySlot
}

const meta = {
    title: 'Game/JoinGamePanel',
    args: {
        archetype: 'human',
        debugCharacterSelection: false,
        heroClass: 'vanguard',
        nickname: 'Андрей Сорока',
        canJoin: true,
        errorMessage: '',
        settings: 'none',
        readiness: 'none',
    },
    argTypes: {
        archetype: { options: characterArchetypes, control: 'select' },
        debugCharacterSelection: { control: 'boolean' },
        nickname: { control: 'text' },
        canJoin: { control: 'boolean' },
        errorMessage: { control: 'text' },
        settings: storySlotControl('Дополнительные настройки'),
        readiness: storySlotControl('Готовность мира'),
        heroClass: {
            name: 'Прошлое героя',
            options: heroClasses,
            control: {
                type: 'select',
                labels: Object.fromEntries(
                    heroClasses.map((id) => [id, HERO_BACKGROUND_DEFINITIONS[id].name])
                ),
            },
        },
    },
    render: ({ settings, readiness, ...args }, { globals }) =>
        renderVueStory(
            {
                setup() {
                    const archetype = ref(args.archetype)
                    const heroClass = ref(parseStoryHeroClass(globals.heroClass) ?? args.heroClass)
                    const nickname = ref(args.nickname)
                    return () =>
                        h(
                            JoinGamePanel,
                            {
                                ...args,
                                archetype: archetype.value,
                                heroClass: heroClass.value,
                                nickname: nickname.value,
                                'onUpdate:heroClass': (value) => (heroClass.value = value),
                                'onUpdate:archetype': (value) => (archetype.value = value),
                                'onUpdate:nickname': (value) => (nickname.value = value),
                            },
                            {
                                settings: storySlot(settings, 'Дополнительные настройки', () =>
                                    h(StartGameSettings, { href: 'http://127.0.0.1:3002/' })
                                ),
                                readiness: storySlot(readiness, 'Мир готов', () =>
                                    h(StartGameReadiness, { status: 'ready' })
                                ),
                            }
                        )
                },
            },
            {},
            { padding: '0' }
        ),
} satisfies Meta<StoryArgs>
export default meta
type Story = StoryObj<StoryArgs>

export const Default: Story = {}
export const Ready: Story = {}
export const ProvingGrounds: Story = { args: { debugCharacterSelection: true, archetype: 'slime' } }
