<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { type AdminMessageKey, tAdmin } from '@/shared/lib/i18n'

const props = defineProps<{
    title: string
    value: unknown
    expanded?: boolean
}>()
const content = computed(() =>
    typeof props.value === 'string'
        ? props.value
        : JSON.stringify(props.value, null, 2)
)
const message = ref<AdminMessageKey>()
const open = ref(props.expanded === true)
function toggle(event: Event) {
    open.value = (event.currentTarget as HTMLDetailsElement).open
    message.value = undefined
}
watch(
    () => props.expanded,
    (value) => {
        open.value = !!value
    }
)
async function copy() {
    try {
        await navigator.clipboard.writeText(content.value)
        message.value = 'common.copied'
    } catch {
        message.value = 'common.copyFailed'
    }
}
</script>
<template>
    <details class="data-block" :open="open" @toggle="toggle">
        <summary>{{ title }}</summary>
        <div class="row copy" v-if="open">
            <button type="button" @click="copy">
                {{ tAdmin('common.copy') }}</button
            ><small role="status">{{ message ? tAdmin(message) : '' }}</small>
        </div>
        <pre v-if="open" tabindex="0">{{ content }}</pre>
    </details>
</template>
<style scoped>
.copy {
    margin: 0.7rem 0;
}
pre {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font: 0.858rem/1.6 var(--mono);
    padding: 16px;
    background: var(--well);
    margin: 0;
    max-height: 60vh;
    overflow: auto;
    border-radius: var(--radius);
}
</style>
