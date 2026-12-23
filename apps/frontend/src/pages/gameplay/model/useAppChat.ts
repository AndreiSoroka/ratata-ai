import { ref } from 'vue'

import { createChatHistoryStore } from '@/entities/chats'

import { type ChatInputState, chatMaxLength } from '../../../game/runtime/chatInput'

export function useAppChat() {
    const chatInput = ref<ChatInputState>({ active: false, draft: '', maxLength: chatMaxLength })
    const chatHistory = createChatHistoryStore()
    return { chatInput, chatHistory }
}
