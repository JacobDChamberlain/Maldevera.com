// Placeholder 16x16 pixel-art minotaur, drawn in code so the movement can be
// built before the real art exists. Swap these frames (or replace FRAMES with
// spritesheet images) when the final sprite is ready.
//
// Faces right; Minotaur.js mirrors it to face left.

export const SPRITE_PX = 16;

const PALETTE = {
    k: '#1a0f0a', // outline
    b: '#7a4a2a', // fur
    d: '#5a3420', // fur shadow
    h: '#e8dcc0', // horns
    e: '#ff2a2a', // eye
    n: '#c08a6a', // snout
    l: '#3a0f14', // loincloth
    s: '#2a2a2a', // hooves
};

// Head, torso and arms: rows 0-12.
const TOP = [
    '....h......h....',
    '....hh....hh....',
    '.....hkkkkh.....',
    '....kbbbbbbk....',
    '....kbbbbebkk...',
    '....kbbbbbbnnk..',
    '.....kbbbbnnnk..',
    '....kkdbbbkkk...',
    '...kbbdbbbbbk...',
    '..kbbbdbbbbbbk..',
    '..kbkbdbbbbkbk..',
    '..kk.kllllk.kk..',
    '.....kllllk.....',
];

const TOP_BLINK = TOP.map((row, i) => (i === 4 ? row.replace('e', 'k') : row));

// Legs: rows 13-15.
const LEGS = {
    stand: [
        '.....kbk.kbk....',
        '.....kbk.kbk....',
        '....kssk.kssk...',
    ],
    stride: [
        '....kbk...kbk...',
        '...kbk.....kbk..',
        '..kssk.....kssk.',
    ],
    pass: [
        '......kbbk......',
        '......kbbk......',
        '.....kssssk.....',
    ],
    tuck: [
        '.....kbbbbk.....',
        '.....kssssk.....',
        '................',
    ],
};

const EMPTY = '................';

const GRIDS = {
    idle: [...TOP, ...LEGS.stand],
    blink: [...TOP_BLINK, ...LEGS.stand],
    walkA: [...TOP, ...LEGS.stride],
    walkB: [...TOP, ...LEGS.pass],
    jump: [...TOP, ...LEGS.tuck],
    // Sitting: the body drops two rows and the legs stick out forward.
    sit: [EMPTY, EMPTY, ...TOP, '.....kbbbbbbssk.'],
    sitBlink: [EMPTY, EMPTY, ...TOP_BLINK, '.....kbbbbbbssk.'],
};

function render(grid) {
    const canvas = document.createElement('canvas');
    canvas.width = SPRITE_PX;
    canvas.height = SPRITE_PX;
    const ctx = canvas.getContext('2d');
    grid.forEach((row, y) => {
        for (let x = 0; x < SPRITE_PX; x++) {
            const color = PALETTE[row[x]];
            if (!color) continue;
            ctx.fillStyle = color;
            ctx.fillRect(x, y, 1, 1);
        }
    });
    return canvas.toDataURL();
}

let cache = null;

// Data URLs for each frame, rendered once on first use.
export function getFrames() {
    if (!cache) {
        cache = {};
        for (const [name, grid] of Object.entries(GRIDS)) cache[name] = render(grid);
    }
    return cache;
}
