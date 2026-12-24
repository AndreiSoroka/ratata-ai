const number = (value) =>
    Number.isFinite(value) ? value.toFixed(1).replace('.', ',') : '—'
const name = (mode) => (mode === 'gpu' ? 'GPU' : 'SwiftShader')
const mean = (values) => {
    return values.length && values.every(Number.isFinite)
        ? values.reduce((sum, n) => sum + n, 0) / values.length
        : null
}

export function renderReport({ seed, runs }) {
    const lines = [
        '# Пять игроков в центральном городе',
        '',
        `Зерно мира \`${seed}\`. Жрец играет в окне 1280 × 800, четыре следопыта — в окнах 480 × 360. После 15 с прогрева измеряем 30 с. Для каждого запуска создаём новый мир.`,
        '',
        '## Сравнение режимов',
        '',
        'Средние по успешным запускам. Цель сервера — 20 шагов/с. Прочерк означает, что измерения недоступны.',
        '',
        '| Режим | Успешно | Шагов/с | Шаг, мс | CPU компьютера, % | FPS жреца | FPS следопытов |',
        '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
    ]
    for (const mode of new Set(runs.map((r) => r.mode))) {
        const group = runs.filter((r) => r.mode === mode)
        const valid = group.filter((r) => !r.errors.length)
        const avg = (fn) => number(mean(valid.map(fn)))
        lines.push(
            `| ${name(mode)} | ${valid.length}/${group.length} | ${avg((r) => r.network.hz)} | ${avg((r) => r.network.tickAvgMs)} | ${avg((r) => r.cpuPercent)} | ${avg((r) => r.network.clients[0].fps)} | ${avg((r) => mean(r.network.clients.slice(1).map((c) => c.fps)))} |`
        )
    }
    for (const run of runs) {
        lines.push('', `## ${run.number}. ${name(run.mode)}`, '')
        if (run.errors.length) {
            lines.push(
                'Замер исключён из сравнения.',
                '',
                ...run.errors.map((text) => `- ${text}`)
            )
            continue
        }
        const { network: net } = run
        lines.push(
            `Chromium ${run.browserVersion}. Во всех пяти вкладках ${run.renderers[0]}.`,
            '',
            `Сервер выполнил ${net.ticks} шагов за ${number(net.durationMs / 1000)} с (${net.windows} полных интервалов). Частота ${number(net.hz)} шага/с. Среднее время шага ${number(net.tickAvgMs)} мс, максимум ${number(net.tickMaxMs)} мс.`,
            '',
            `Загрузка CPU компьютера ${number(run.cpuPercent)}%. Процесс сервера использовал ${number(net.serverCpuPercent)}% одного ядра.`,
            ''
        )
        if (!run.devices.length) lines.push('Счётчики NVIDIA недоступны.', '')
        for (const device of run.devices) {
            lines.push(
                `${device.name} · средняя загрузка GPU ${number(device.gpuPercent)}% · пик занятой видеопамяти ${device.peakMiB ?? '—'} МиБ.`,
                ''
            )
        }
        lines.push(
            '| Игрок | FPS | RTT, мс | Интервал снимков, мс | Снимки | Пропуски | В очереди | Отброшено |',
            '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |'
        )
        for (const [i, c] of net.clients.entries()) {
            lines.push(
                `| ${i ? 'Следопыт ' + i : 'Жрец'} | ${number(c.fps)} | ${number(c.rttMs)} | ${number(c.gapMs)} | ${c.snapshots} | ${c.skipped} | ${c.queued} | ${c.dropped} |`
            )
        }
    }
    lines.push(
        '',
        'CPU компьютера и счётчики NVIDIA включают другие процессы. Серверные и браузерные показатели взяты из полных интервалов внутри каждого замера. Загрузка GPU не определяет выбор драйвера. Его проверяем на игровом холсте каждой вкладки.',
        ''
    )
    return lines.join('\n')
}
