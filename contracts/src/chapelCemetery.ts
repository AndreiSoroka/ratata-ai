import type { PlotBlueprint, PlotPiece, PlotPieceKind } from './construction'

export const cemeteryGateX = 2

/** The authored map adds its own spawn anchors. Only regular pieces are editable. */
function cemeteryPlan(): PlotBlueprint {
    const width = 10
    const height = 11
    const pieces: PlotPiece[] = []
    const add = (kind: PlotPieceKind, x: number, y: number) => {
        pieces.push({
            id: `cemetery-${kind}-${String(x)}-${String(y)}`,
            kind,
            x,
            y,
        })
    }
    for (let x = 0; x < width; x++) {
        add('fence', x, 0)
        if (x !== cemeteryGateX && x !== cemeteryGateX + 1) {
            add('fence', x, height - 1)
        }
    }
    for (let y = 1; y < height - 1; y++) {
        add('fence', 0, y)
        add('fence', width - 1, y)
    }
    for (const y of [1, 5]) {
        for (const x of [1, 4, 7]) {
            add('headstone', x, y)
        }
    }
    for (let y = 1; y < height; y++) {
        for (let x = 1; x < width - 1; x++) {
            if (
                x === cemeteryGateX ||
                x === cemeteryGateX + 1 ||
                [3, 4, 7, 8].includes(y)
            ) {
                add('path', x, y)
            }
        }
    }
    return { version: 1, name: 'Кладбище часовни', width, height, pieces }
}

export const chapelCemetery = cemeteryPlan()
