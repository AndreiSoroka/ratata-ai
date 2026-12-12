import { adminLocale } from './i18n'

export { formatAdminNumber as number, formatAdminTime as time } from './i18n'

export function contains(query: string, ...values: string[]) {
    const locale = adminLocale.value
    const needle = query.trim().toLocaleLowerCase(locale)
    return values.some((value) =>
        value.toLocaleLowerCase(locale).includes(needle)
    )
}
