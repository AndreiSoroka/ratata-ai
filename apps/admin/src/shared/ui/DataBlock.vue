<script setup lang="ts">
import { computed, ref, watch } from 'vue'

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
const message = ref('')
const open = ref(props.expanded === true)
function toggle(event: Event) {
    open.value = (event.currentTarget as HTMLDetailsElement).open
    message.value = ''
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
        message.value = 'Скопировано'
    } catch {
        message.value =
            'Браузер не разрешил копирование. Выделите текст вручную.'
    }
}
</script>
<template>
    <details class="data-block" :open="open" @toggle="toggle">
        <summary>{{ title }}</summary>
        <div class="row copy" v-if="open">
            <button type="button" @click="copy">Копировать</button
            ><small role="status">{{ message }}</small>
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
