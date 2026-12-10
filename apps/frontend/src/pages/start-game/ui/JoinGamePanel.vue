<script setup lang="ts">
import {
    type CharacterArchetype,
    characterArchetypes,
    type GameLocale,
    type HeroClass,
    heroClasses,
} from '@my-game-ratata/contracts'
import { computed, nextTick, onBeforeUnmount, useTemplateRef, watch } from 'vue'

import { JoinAssetCredits } from '@/entities/asset-credits'
import { HeroBackgroundSummary, HeroClassIcon, heroClassTheme } from '@/entities/character-window'
import { RegionLore } from '@/entities/region-lore'
import {
    backgroundDescription,
    backgroundName,
    gameLocale,
    gameLocaleNames,
    gameLocales,
    setGameLocale,
    tGame,
} from '@/shared/lib/i18n'
import { RefreshIcon, UiButton, UiFieldFrame, UiFrame, UiInput, UiSelect } from '@/shared/ui/common'
import { FantasyBorder } from '@/shared/ui/external'
import { darkPanelThemeStyle, provideDarkPanelTheme } from '@/shared/ui/theme'

const nickname = defineModel<string>('nickname', { required: true })
const heroClass = defineModel<HeroClass>('heroClass', { required: true })
const archetype = defineModel<CharacterArchetype>('archetype', { default: 'human' })
const props = defineProps<{
    canJoin: boolean
    errorMessage: string
    debugCharacterSelection?: boolean
}>()
const transitionDuration = 260
const form = useTemplateRef<HTMLFormElement>('form')
const showBackground = computed(() => !props.debugCharacterSelection || archetype.value === 'human')
const theme = computed(() =>
    showBackground.value ? heroClassTheme(heroClass.value, 'form') : undefined
)
provideDarkPanelTheme(() => {
    const currentTheme = theme.value
    return (
        currentTheme && {
            ...currentTheme,
            surface: 'var(--join-panel-surface)',
            accent: 'var(--join-panel-accent)',
        }
    )
})
defineEmits<{ join: []; 'nickname-edited': []; 'regenerate-name': [] }>()
const selectedLocale = computed<GameLocale>({ get: () => gameLocale.value, set: setGameLocale })
const classes = heroClasses.map((id) => ({
    id,
    theme: heroClassTheme(id, 'form'),
}))
function selectNickname({ currentTarget }: MouseEvent): void {
    if (currentTarget instanceof HTMLInputElement) currentTarget.select()
}

let heightAnimation: Animation | undefined
watch([heroClass, showBackground], async (_, __, invalidate) => {
    const panel = form.value
    if (!panel?.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        heightAnimation?.cancel()
        return
    }
    const from = panel.getBoundingClientRect().height
    let stale = false
    invalidate(() => {
        stale = true
    })
    await nextTick()
    if (stale) return

    heightAnimation?.cancel()
    const to = panel.getBoundingClientRect().height
    if (Math.abs(from - to) < 1) return
    heightAnimation = panel.animate(
        [from, to].map((height) => ({ height: `${height}px`, overflow: 'clip' })),
        { duration: transitionDuration, easing: 'ease-out' }
    )
})
onBeforeUnmount(() => heightAnimation?.cancel())
</script>

<template>
    <section class="join-screen" aria-labelledby="join-title">
        <div class="join-screen__lore">
            <RegionLore />
            <slot name="settings" />
        </div>
        <form
            ref="form"
            class="join-panel game-frame-host"
            :style="{
                '--join-panel-surface': theme?.surface,
                '--join-panel-accent': theme?.accent,
                '--join-panel-duration': `${transitionDuration}ms`,
            }"
            autocomplete="off"
            @submit.prevent="$emit('join')"
        >
            <UiFrame variant="window" />
            <div class="join-heading">
                <h1 id="join-title">Ratata</h1>
                <UiSelect
                    :border-width="4"
                    v-model="selectedLocale"
                    :aria-label="tGame('game.menu.language')"
                >
                    <option
                        v-for="locale in gameLocales"
                        :key="locale"
                        :lang="locale"
                        :value="locale"
                    >
                        {{ gameLocaleNames[locale] }}
                    </option>
                </UiSelect>
            </div>
            <div v-if="debugCharacterSelection" class="join-archetype">
                <label for="character-archetype">{{ tGame('game.join.characterArchetype') }}</label>
                <UiSelect id="character-archetype" v-model="archetype" :border-width="4">
                    <option v-for="option in characterArchetypes" :key="option" :value="option">
                        {{ tGame(`game.join.${option}`) }}
                    </option>
                </UiSelect>
            </div>
            <label for="nickname">{{ tGame('game.join.heroName') }}</label>
            <div class="join-row">
                <UiFieldFrame focus-ring>
                    <UiInput
                        id="nickname"
                        v-model="nickname"
                        :focus-ring="false"
                        :framed="false"
                        autocomplete="off"
                        maxlength="24"
                        minlength="1"
                        required
                        @click="selectNickname"
                        @input="$emit('nickname-edited')"
                    />
                </UiFieldFrame>
                <UiButton
                    appearance="panel"
                    panel="panel-001"
                    class="join-regenerate"
                    :aria-label="tGame('game.join.regenerateName')"
                    :title="tGame('game.join.regenerateName')"
                    @click="$emit('regenerate-name')"
                >
                    <RefreshIcon />
                </UiButton>
                <UiButton
                    variant="primary"
                    class="join-submit"
                    :disabled="!canJoin || nickname.trim().length === 0"
                    type="submit"
                >
                    {{ tGame('game.join.enter') }}
                </UiButton>
            </div>
            <slot name="readiness" />
            <template v-if="showBackground">
                <fieldset class="class-choices" aria-describedby="class-description class-hint">
                    <legend>{{ tGame('game.join.background') }}</legend>
                    <div class="class-grid">
                        <label v-for="option in classes" :key="option.id" class="class-card">
                            <UiInput
                                :id="
                                    heroClass === option.id
                                        ? 'hero-class'
                                        : `hero-class-${option.id}`
                                "
                                v-model="heroClass"
                                type="radio"
                                name="hero-class"
                                :value="option.id"
                            />
                            <span
                                class="class-card__content"
                                :class="{
                                    'class-card__content--selected': heroClass === option.id,
                                    'class-card__content--stone': option.id === 'vanguard',
                                }"
                                :style="darkPanelThemeStyle(option.theme)"
                            >
                                <FantasyBorder
                                    as="span"
                                    class="class-card__frame"
                                    :border="option.theme?.border"
                                    color="var(--ui-themed-panel-accent)"
                                    aria-hidden="true"
                                />
                                <HeroClassIcon :hero-class="option.id" />
                                <span>{{ backgroundName(option.id) }}</span>
                            </span>
                        </label>
                    </div>
                </fieldset>
                <p id="class-description" class="class-description" aria-live="polite">
                    {{ backgroundDescription(heroClass) }}
                </p>
                <HeroBackgroundSummary :hero-class="heroClass" :show-title="false" />
                <p id="class-hint" class="class-hint">
                    {{ tGame('game.join.backgroundHint') }}
                </p>
            </template>
            <p v-if="errorMessage" class="join-error" role="alert">{{ errorMessage }}</p>
        </form>
        <JoinAssetCredits class="join-screen__credits" />
    </section>
</template>

<style scoped src="./joinGamePanel.css" />
