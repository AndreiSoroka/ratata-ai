<script setup lang="ts">
import { tAdmin } from '@/shared/lib/i18n'

defineProps<{ error: string; loading?: boolean }>()
defineEmits<{ retry: [] }>()
</script>
<template>
    <div v-if="error" class="notice warning row" role="alert">
        <span>{{ error }}</span
        ><button type="button" @click="$emit('retry')">
            {{ tAdmin('common.retry') }}
        </button>
    </div>
    <p v-else-if="loading" class="muted" role="status">
        {{ tAdmin('common.loading') }}
    </p>
</template>
