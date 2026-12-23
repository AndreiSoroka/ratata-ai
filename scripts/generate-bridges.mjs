import fs from 'node:fs'
import path from 'node:path'

export const bridgeTileset = {
    firstgid: 3328,
    source: 'tilesets/Novogorod/bridges.json',
}

const tile = 16
const columns = 6
const entry = 0
const pier = 3
const exit = 5
const boards = [1, 2, 4]

// Each section is one tile long and three tiles across. Both orientations
// share the same atlas, with upright posts and the light coming from above.
function sectionOrigin(section, horizontal) {
    return horizontal
        ? { x: section % 3, y: Math.floor(section / 3) * 3 }
        : { x: 3, y: section }
}

function sectionAt(offset, length) {
    if (offset === 0) return entry
    if (offset === length - 1) return exit
    const posts =
        length < 7
            ? [Math.floor(length / 2)]
            : [Math.floor(length / 3), Math.floor((2 * length) / 3)]
    if (posts.includes(offset)) return pier
    return boards[offset % boards.length]
}

export function bridgeTiles({ width, height, at }, spans) {
    const cells = Array(width * height).fill(0)
    for (const span of spans) {
        const { x, y, horizontal } = span
        const length = horizontal ? span.width : span.height
        const breadth = horizontal ? span.height : span.width
        if (
            breadth !== 3 ||
            length < 2 ||
            x < 0 ||
            y < 0 ||
            x + span.width > width ||
            y + span.height > height
        )
            throw new Error('Invalid bridge span')
        for (let offset = 0; offset < length; offset++) {
            const origin = sectionOrigin(sectionAt(offset, length), horizontal)
            for (let lane = 0; lane < breadth; lane++) {
                const cell = horizontal
                    ? at(x + offset, y + lane)
                    : at(x + lane, y + offset)
                const index =
                    origin.y * columns +
                    origin.x +
                    (horizontal ? lane * columns : lane)
                cells[cell] = bridgeTileset.firstgid + index
            }
        }
    }
    return cells
}

const ink = '#21110d'
const bark = '#503625'
const wood = '#755338'
const oak = '#9d7658'
const pine = '#b68659'
const light = '#dba66c'
const straw = '#f2cb89'
const iron = '#414b66'
const rivet = '#b8c0bc'

// Staggered joints, worn plank edges and split grain run along the road.
function deck(rect, section) {
    rect(0, 5, 16, 38, bark)
    const planks = [oak, pine, '#a97a50', pine, '#af8058', oak]
    for (const [i, color] of planks.entries()) {
        const y = 6 + i * 6
        const grain = (section * 7 + i * 3) % 10
        rect(0, y, 16, 5, color)
        rect(0, y, 16, 1, i === 0 || i === 5 ? wood : light)
        rect(grain, y + 3, 5, 1, oak)
        rect(12 - grain, y + 1, 3, 1, i % 2 ? light : pine)
        if ((i + section) % 4 === 1) {
            const x = 4 + (grain % 8)
            rect(x, y, 1, 5, bark)
            rect(x + 1, y + 1, 1, 4, wood)
            rect(x - 2, y + 2, 1, 1, ink)
            rect(x + 3, y + 2, 1, 1, ink)
        } else if ((section * 3 + i) % 7 === 0) {
            rect(grain, y + 3, 6, 1, wood)
            rect(grain + 2, y + 2, 2, 1, bark)
            rect(grain + 2, y + 4, 3, 1, light)
        }
    }
}

function rails(rect, section) {
    for (const y of [2, 40]) {
        rect(0, y, 16, 6, ink)
        rect(0, y + 1, 16, 1, light)
        rect(0, y + 2, 16, 1, oak)
        rect(0, y + 3, 16, 1, wood)
        rect(0, y + 4, 16, 1, bark)
        rect((section * 3 + y) % 12, y + 2, 4, 1, wood)
    }
    rect(0, 8, 16, 2, '#21110d66')
    rect(0, 46, 16, 2, '#181c3280')
}

// End grain and a forged band around each upright.
const postColors = {
    '#': ink,
    b: bark,
    w: wood,
    o: oak,
    l: light,
    s: straw,
    i: iron,
    r: rivet,
}
const post = [
    '..#####..',
    '.#ssllw#.',
    '#slowwlw#',
    '#llwslww#',
    '#olllowb#',
    '#woowwbb#',
    '#bwwwbbb#',
    '#iriirib#',
    '.#wbwbb#.',
    '..#####..',
]

function upright() {
    const pixels = new Map()
    for (const [y, row] of post.entries()) {
        for (const [x, key] of [...row].entries()) {
            if (key === '.') continue
            pixels.set(key, (pixels.get(key) ?? '') + `M${x} ${y}h1v1h-1z`)
        }
    }
    return [
        '<g id="post">',
        '    <path fill="#21110d88" d="M1 3h9v7H1z"/>',
        ...[...pixels].map(
            ([key, path]) => `    <path fill="${postColors[key]}" d="${path}"/>`
        ),
        '</g>',
    ]
}

function timber(section) {
    const paths = [`<g id="timber${section}">`]
    function rect(x, y, w, h, color) {
        paths.push(
            `    <path fill="${color}" d="M${x} ${y}h${w}v${h}h-${w}z"/>`
        )
    }
    deck(rect, section)
    rails(rect, section)
    if (section === entry || section === exit)
        rect(section === entry ? 0 : tile - 1, 8, 1, 32, bark)
    return [...paths, '</g>']
}

function drawSection(section, horizontal) {
    const { x, y } = sectionOrigin(section, horizontal)
    const transform = horizontal ? '' : ' transform="matrix(0 1 1 0 0 0)"'
    const paths = [
        `<g transform="translate(${x * tile} ${y * tile})">`,
        `    <use href="#timber${section}"${transform}/>`,
    ]
    if (section === entry || section === pier || section === exit) {
        const along = section === entry ? 0 : section === exit ? 6 : 3
        for (const side of [0, 38]) {
            const dx = horizontal ? along : side
            const dy = horizontal ? side : along
            paths.push(`    <use href="#post" x="${dx}" y="${dy}"/>`)
        }
    }
    return [...paths, '</g>']
}

function bridgeSvg(size) {
    const sections = Array.from({ length: columns }, (_, i) => i)
    return [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">`,
        '<defs>',
        ...upright(),
        ...sections.flatMap(timber),
        '</defs>',
        ...sections.flatMap((i) => drawSection(i, true)),
        ...sections.flatMap((i) => drawSection(i, false)),
        '</svg>',
        '',
    ].join('\n')
}

export function writeBridgeTileset(mapRoot) {
    const size = tile * columns
    const tileset = {
        columns,
        image: '../../assets/Novogorod/bridges.svg',
        imageheight: size,
        imagewidth: size,
        margin: 0,
        name: 'bridges',
        spacing: 0,
        tilecount: columns * columns,
        tiledversion: '1.11.2',
        tileheight: tile,
        tilewidth: tile,
        type: 'tileset',
        version: '1.10',
    }
    const jsonFile = path.join(mapRoot, bridgeTileset.source)
    const imageFile = path.resolve(path.dirname(jsonFile), tileset.image)
    fs.mkdirSync(path.dirname(jsonFile), { recursive: true })
    fs.mkdirSync(path.dirname(imageFile), { recursive: true })
    fs.writeFileSync(jsonFile, JSON.stringify(tileset, null, 4) + '\n')
    fs.writeFileSync(imageFile, bridgeSvg(size))
}
