<script setup lang="ts">
import { tGame } from '@/shared/lib/i18n'
import { UiKeyHint } from '@/shared/ui/common'
import { KenneyInputPrompt } from '@/shared/ui/external'

import { worldHudButtonAttrs } from '../model/uiKeyboard'

defineProps<{ prompt?: string | undefined }>()
const emit = defineEmits<{ interact: [] }>()
</script>
<template>
    <button
        v-if="prompt"
        v-bind="worldHudButtonAttrs"
        type="button"
        class="target-help nearby-prompt"
        aria-keyshortcuts="F"
        @click="emit('interact')"
    >
        <KenneyInputPrompt icon="F" :size="20" />
        {{ prompt }}
    </button>
    <span v-else class="target-help">
        <UiKeyHint
            :text="tGame('game.world.targetControlsHint')"
            :keys="['Q', 'Tab', 'E', 'Shift', 'F']"
            :size="16"
        />
    </span>
</template>
<style scoped src="./gameplayOverlay.css"></style>
