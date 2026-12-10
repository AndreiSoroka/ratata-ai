<script setup lang="ts">
defineProps<{ error: string; loading?: boolean }>()
defineEmits<{ retry: [] }>()
</script>
<template>
    <div v-if="error" class="notice warning row" role="alert">
        <span>{{ error }}</span
        ><button type="button" @click="$emit('retry')">Повторить</button>
    </div>
    <p v-else-if="loading" class="muted" role="status">Загрузка…</p>
</template>
