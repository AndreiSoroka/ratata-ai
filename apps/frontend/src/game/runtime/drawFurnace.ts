import type { WorldObjectSnapshot } from '@my-game-ratata/contracts'

type FurnaceStatus = NonNullable<WorldObjectSnapshot['furnace']>['status']

export function drawFurnace(ctx: CanvasRenderingContext2D, status: FurnaceStatus): void {
    const rect = (color: string, x: number, y: number, w: number, h: number) => {
        ctx.fillStyle = color
        ctx.fillRect(x, y, w, h)
    }
    rect('#26241f', 2, 12, 28, 18)
    rect('#26241f', 6, 8, 20, 8)
    rect('#26241f', 12, 2, 9, 12)
    rect('#5e5145', 14, 3, 6, 8)
    rect('#8d7963', 13, 2, 8, 3)
    rect('#91816b', 8, 9, 16, 4)
    rect('#756651', 5, 13, 22, 13)
    rect('#9c886d', 5, 13, 6, 4)
    rect('#9c886d', 21, 13, 6, 4)
    rect('#5b4d3e', 4, 17, 6, 2)
    rect('#5b4d3e', 22, 17, 6, 2)
    rect('#a79174', 6, 19, 3, 4)
    rect('#88755e', 24, 19, 3, 4)
    rect('#3c2921', 11, 14, 10, 4)
    rect('#211a18', 9, 17, 14, 9)
    rect('#594b3c', 3, 26, 26, 3)
    rect('#a68e70', 3, 26, 26, 1)
    if (status === 'working') {
        rect('#a53622', 10, 21, 12, 5)
        rect('#e66a2c', 12, 19, 8, 6)
        rect('#e66a2c', 16, 17, 3, 5)
        rect('#ffae46', 13, 22, 6, 4)
        rect('#ffe594', 15, 23, 3, 2)
    } else if (status === 'ready') {
        rect('#764633', 11, 24, 10, 2)
        rect('#c9b9a6', 13, 23, 6, 2)
    }
}
