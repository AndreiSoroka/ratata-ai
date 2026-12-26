<script setup lang="ts">
import { computed } from 'vue'

import { KenneyInputPrompt } from '@/shared/ui/external'

import { keyHintParts, type UiKeyHintProps } from './keyHint'

const props = withDefaults(defineProps<UiKeyHintProps>(), { size: 20, variant: 'light' })
const phrases = computed(() =>
    props.text.split(' · ').map((text) => keyHintParts(text, props.keys))
)
</script>

<template>
    <span class="ui-key-hint">
        <template v-for="(phrase, index) in phrases" :key="index">
            <template v-if="index">{{ ' · ' }}</template>
            <span :class="{ 'ui-key-hint__phrase': phrases.length > 1 }">
                <template v-for="(segment, offset) in phrase" :key="offset">
                    <template v-if="typeof segment === 'string'">{{ segment }}</template>
                    <span v-else class="ui-key-hint__group">
                        <span class="ui-key-hint__label">{{ segment.label }}</span>
                        <template v-for="(part, position) in segment.parts" :key="position">
                            <KenneyInputPrompt
                                v-if="'icon' in part"
                                :icon="part.icon"
                                :variant="variant"
                                :size="
                                    part.icon === 'Enter' ? Math.max(12, Math.ceil(size / 2)) : size
                                "
                                label=""
                            />
                            <span v-else aria-hidden="true" :data-separator="part.separator" />
                        </template>
                    </span>
                </template>
            </span>
        </template>
    </span>
</template>

<style scoped>
.ui-key-hint__phrase {
    display: inline-block;
    max-inline-size: 100%;
    text-wrap: pretty;
}

.ui-key-hint__group {
    position: relative;
    display: inline-flex;
    align-items: center;
    vertical-align: middle;
    white-space: nowrap;
}

.ui-key-hint__label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
}

[data-separator]::before {
    content: attr(data-separator);
    padding-inline: 0.12em;
}
</style>
