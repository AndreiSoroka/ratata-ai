<script setup lang="ts">
import { computed } from 'vue'

import {
    FantasyBorder,
    getFantasyBorderMetrics,
} from '@/shared/ui/external/fantasy-ui-borders/border'
import { darkPanelThemeStyle, useDarkPanelTheme } from '@/shared/ui/theme'

const props = withDefaults(
    defineProps<{ framed?: boolean; borderWidth?: number; focusRing?: boolean }>(),
    {
        framed: true,
    }
)
defineSlots<{ default?: () => unknown }>()

const theme = useDarkPanelTheme()
const border = computed(() => theme.value?.border ?? 'border-006')
const framePadding = computed(() => {
    const width = props.borderWidth
    return width !== undefined && Number.isFinite(width) && width > 0
        ? width
        : getFantasyBorderMetrics(border.value).cornerSize
})
const framedStyle = computed(() => ({
    ...darkPanelThemeStyle(theme.value),
    padding: `${framePadding.value}px`,
}))
</script>

<template>
    <div
        class="ui-field-frame"
        :class="{ 'ui-field-frame--framed': framed }"
        :style="framed ? framedStyle : undefined"
        :data-focus-ring="focusRing"
    >
        <FantasyBorder
            v-if="framed"
            as="span"
            :border="border"
            :border-width="borderWidth"
            class="ui-field-frame__border"
            color="var(--ui-themed-panel-accent, var(--ui-dark-panel-border))"
            aria-hidden="true"
        />
        <slot />
    </div>
</template>

<style scoped>
.ui-field-frame {
    position: relative;
    isolation: isolate;
    min-inline-size: 0;
}

.ui-field-frame--framed {
    --ui-field-frame-surface: var(--ui-themed-panel-surface, var(--ui-dark-panel-surface));
    background: linear-gradient(
        155deg,
        color-mix(
            in srgb,
            var(--ui-field-frame-surface) 86%,
            var(--ui-themed-panel-accent, var(--ui-dark-bar-track))
        ),
        var(--ui-field-frame-surface) 70%
    );
}

.ui-field-frame[data-focus-ring='true']:focus-within {
    outline: 2px solid var(--game-ui-focus);
    outline-offset: 2px;
}

.ui-field-frame__border {
    position: absolute;
    z-index: -1;
    inset: 0;
    pointer-events: none;
}
</style>
