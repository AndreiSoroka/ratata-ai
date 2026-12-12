/** Existing gameplay fixtures assert Russian UI labels. Leave the admin origin untouched. */
export function russianGameStorageState(baseURL: string) {
    return {
        cookies: [],
        origins: [
            {
                origin: new URL(baseURL).origin,
                localStorage: [{ name: 'ratata.locale', value: 'ru' }],
            },
        ],
    }
}
