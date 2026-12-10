const timeFormat = new Intl.DateTimeFormat('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
})
export function time(at: number) {
    return timeFormat.format(at)
}

export function number(value: number) {
    return value.toLocaleString('ru-RU', { maximumFractionDigits: 2 })
}

export function contains(query: string, ...values: string[]) {
    const needle = query.trim().toLocaleLowerCase('ru')
    return values.some((value) =>
        value.toLocaleLowerCase('ru').includes(needle)
    )
}
