import castle from './assets/castle.png'
import town from './assets/castleWide.png'
import compass from './assets/compass.png'
import diamond from './assets/elementDiamond.png'
import flag from './assets/flag.png'
import house from './assets/house.png'
import cottage from './assets/houseChimney.png'
import houses from './assets/houses.png'
import lake from './assets/lake.png'
import mine from './assets/mine.png'
import rocks from './assets/rocksA.png'
import ruins from './assets/runis.png'
import bricks from './assets/textureBricks.png'
import tower from './assets/tower.png'
import pine from './assets/treePine.png'
import trees from './assets/treePines.png'
import grove from './assets/treePinesSmall.png'
import spire from './assets/treePineTall.png'

// The pack uses a common baseline, leaving different amounts of transparent
// padding. Centre the actual ink when placing a symbol on a map.
function symbol(src: string, left: number, top: number, width: number, height: number) {
    return { src, left, top, width, height }
}

export const kenneyCartographySymbols = {
    castle: symbol(castle, 6, 6, 52, 55),
    compass: symbol(compass, 3, 3, 58, 58),
    diamond: symbol(diamond, 3, 3, 58, 58),
    flag: symbol(flag, 26, 7, 35, 54),
    house: symbol(house, 11, 23, 42, 38),
    houses: symbol(houses, 2, 14, 59, 47),
    lake: symbol(lake, 12, 8, 105, 49),
    mine: symbol(mine, 3, 22, 58, 39),
    ruins: symbol(ruins, 6, 7, 52, 55),
    tower: symbol(tower, 15, 15, 35, 46),
    trees: symbol(trees, 3, 3, 58, 58),
    town: symbol(town, 27, 3, 75, 58),
    cottage: symbol(cottage, 7, 23, 47, 38),
    rocks: symbol(rocks, 3, 7, 58, 54),
    bricks: symbol(bricks, 3, 7, 58, 50),
    pine: symbol(pine, 23, 15, 23, 46),
    grove: symbol(grove, 7, 3, 50, 58),
    spire: symbol(spire, 19, 31, 23, 94),
}
