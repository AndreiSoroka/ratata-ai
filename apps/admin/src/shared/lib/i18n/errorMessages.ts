import type { AdminApiError } from '@my-game-ratata/contracts'

type ErrorCode = NonNullable<AdminApiError['code']>

export const serverErrors = {
    admin_unavailable: [
        'Admin access is restricted to the host computer.',
        'Доступ разрешён только на компьютере сервера.',
    ],
    request_failed: ['The request failed.', 'Не удалось выполнить запрос.'],
    cross_site_rejected: [
        'The server rejected a request from another site.',
        'Сервер отклонил запрос с другого сайта.',
    ],
    method_not_allowed: [
        'This request method is unavailable.',
        'Метод недоступен.',
    ],
    invalid_world_mode: [
        'Choose a valid world mode.',
        'Выберите допустимый режим мира.',
    ],
    world_settings_unavailable: [
        'World settings are unavailable.',
        'Настройки мира недоступны.',
    ],
    invalid_request: ['The request is invalid.', 'Неверный запрос.'],
    unknown_provider: [
        'Choose a supported AI provider.',
        'Выберите поддерживаемого провайдера ИИ.',
    ],
    provider_selection_failed: [
        'Enable at least one installed AI provider and check its settings.',
        'Включите хотя бы одного установленного провайдера ИИ и проверьте его настройки.',
    ],
    not_found: [
        'The requested resource is unavailable.',
        'Запрошенный ресурс недоступен.',
    ],
    record_unavailable: [
        'The record or character is no longer available.',
        'Запись или персонаж больше недоступны.',
    ],
    invalid_relationship_pair: [
        'Choose two different characters.',
        'Выберите двух разных персонажей.',
    ],
    invalid_recording: [
        'The recording mode is invalid.',
        'Неверный режим записи.',
    ],
    invalid_search_query: [
        'Enter a query between 1 and 300 characters.',
        'Введите запрос длиной от 1 до 300 символов.',
    ],
    search_interrupted: [
        'The test search was interrupted. Try again.',
        'Пробный поиск прерван. Повторите запрос.',
    ],
    search_actor_changed: [
        'The character state has changed. Try the search again.',
        'Состояние персонажа изменилось. Повторите поиск.',
    ],
    world_not_ready: [
        'Wait for the world to start.',
        'Мир ещё не готов. Дождитесь запуска.',
    ],
    search_busy: [
        'Another test search is in progress.',
        'Другой пробный поиск ещё выполняется.',
    ],
} as const satisfies Record<ErrorCode, readonly [string, string]>

export const clientErrors = {
    network: [
        'No response from the server. Check your connection.',
        'Нет ответа от сервера. Проверьте подключение.',
    ],
    ...serverErrors,
} as const
