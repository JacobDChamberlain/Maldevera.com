import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { useTheme } from '../../context/ThemeContext';
import { getFrames, SPRITE_PX } from './minotaurSprite';
import './Minotaur.css';

// A small pixel minotaur who lives in the viewport (his box) and does not
// like it. Two ways to see him, switched from the FX menu:
//
// - Gravity (default): side view. He walks along the bottom of the screen
//   and on top of things, jumps between them, drops off edges.
// - Bird's-eye: the page is the floor. He walks anywhere on the screen,
//   goes over to things on the page and kicks them, bangs on the walls of
//   the box, chases the cursor and lunges at it.
//
// Either way you can pick him up by the horns and drop him: he dangles,
// falls, sits there dazed for a moment and gets back up. Hover on him too
// long and he goes for the cursor.
//
// Everything runs in one requestAnimationFrame loop that writes straight to
// the DOM, so React never re-renders per frame.

const SCALE = 3;
const W = SPRITE_PX * SCALE;
const H = W;
const GRAVITY = 2200;           // px/s²
const WALK_SPEED = 70;          // px/s
const RUN_SPEED = 180;
const DASH_SPEED = 900;
const CHASE_SPEED = 250;
const HOVER_ATTACK_MS = 600;
const ATTACK_COOLDOWN_MS = 1200;
const AGGRO_RADIUS = 220;       // px: a cursor this close sets him off
const CALM_AFTER_CHASE_MS = 1500;
const CHASE_MS = [5000, 10000];
const CALM_MODES = ['idle', 'walk', 'sit', 'visit', 'stomp', 'chain'];
const CLICK_MAX_MOVE = 6;       // px of pointer travel before a press counts as a drag
const CLICK_MAX_MS = 250;
const MAX_THROW = 900;          // px/s
const HELD_HEIGHT = 28;         // bird's-eye: how far off the ground he is while carried

// Gravity mode jumping.
const JUMP_REACH_X = 500;       // px sideways
const JUMP_REACH_UP = 0.66;     // fraction of the screen height
const JUMP_APEX_PAD = 60;       // px he clears above the higher of start/target

const HIDDEN_ROUTES = ['/manage'];

// Things on the page he cares about: in gravity mode he stands on their top
// edge (one-way platforms); in bird's-eye mode he walks over and kicks them.
const PERCH_SELECTOR = 'nav, img, svg, button, h1, h2, h3, iframe, video, input, select, .card';
const PERCH_IGNORE = '.minotaur, .rain-overlay, .splash-grain, .splash-logo-wrap, .floating-cart-button, .theme-controls';
const MAX_PERCHES = 120;

const FLOOR = 'floor';

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const pick = (weights) => {
    const total = weights.reduce((n, [, w]) => n + w, 0);
    let r = Math.random() * total;
    for (const [value, w] of weights) {
        if ((r -= w) <= 0) return value;
    }
    return weights[weights.length - 1][0];
};

function collectPerches() {
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    const perches = [];
    for (const el of document.querySelectorAll(PERCH_SELECTOR)) {
        if (perches.length >= MAX_PERCHES) break;
        if (el.closest(PERCH_IGNORE)) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 20 || r.height < 12) continue;              // hidden or tiny
        if (r.bottom < 0 || r.top > vh) continue;                  // off screen
        if (r.height > vh * 0.6 && r.width > vw * 0.9) continue;   // page-sized backgrounds
        perches.push({
            el,
            top: r.top,
            left: r.left,
            right: r.right,
            cx: (r.left + r.right) / 2,
            cy: (r.top + r.bottom) / 2,
            // Room above it to stand there without his head leaving the screen.
            standable: r.top >= H + 8 && r.top <= vh - H,
        });
    }
    return perches;
}

function prefersReducedMotion() {
    return typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function spawnImpact(x, y) {
    const star = document.createElement('div');
    star.className = 'minotaur-impact';
    star.style.left = `${x}px`;
    star.style.top = `${y}px`;
    document.body.appendChild(star);
    setTimeout(() => star.remove(), 450);
}

function bump(el) {
    if (!el || el.classList.contains('minotaur-bump')) return;
    if (getComputedStyle(el).position === 'fixed') return;
    el.classList.add('minotaur-bump');
    setTimeout(() => el.classList.remove('minotaur-bump'), 320);
}

export default function Minotaur() {
    const { pathname } = useLocation();
    const { minotaurGravity } = useTheme();
    const hidden = HIDDEN_ROUTES.some(r => pathname.startsWith(r));

    const rootRef = useRef(null);
    const imgRef = useRef(null);
    const bubbleRef = useRef(null);
    const perchesDirty = useRef(true);
    const gravityRef = useRef(minotaurGravity);
    const gravityChanged = useRef(false);

    // New page, new furniture.
    useEffect(() => { perchesDirty.current = true; }, [pathname]);

    // The loop picks this up on its next frame instead of restarting.
    useEffect(() => {
        if (gravityRef.current !== minotaurGravity) {
            gravityRef.current = minotaurGravity;
            gravityChanged.current = true;
        }
    }, [minotaurGravity]);

    useEffect(() => {
        if (hidden) return undefined;
        const root = rootRef.current;
        const img = imgRef.current;
        const bubble = bubbleRef.current;
        const frames = getFrames();

        const setFrame = (name) => {
            if (img.dataset.frame !== name) {
                img.dataset.frame = name;
                img.src = frames[name];
            }
        };

        if (prefersReducedMotion()) {
            // Sits in the corner and does nothing, which he resents.
            setFrame('sit');
            const place = () => {
                root.style.transform = `translate3d(12px, ${window.innerHeight - H}px, 0)`;
            };
            place();
            window.addEventListener('resize', place);
            return () => window.removeEventListener('resize', place);
        }

        const gravityOn = () => gravityRef.current;

        const s = {
            x: rand(0, window.innerWidth - W),
            y: gravityOn() ? -H : rand(H, window.innerHeight - H * 2),
            z: gravityOn() ? 0 : 160,   // bird's-eye: height off the page
            vx: 0,
            vy: 0,
            vz: 0,
            dir: 1,
            surface: null,      // gravity: FLOOR, a perch element, or null when airborne
            mode: 'fall',
            modeUntil: 0,
            tx: 0,              // walk target
            ty: 0,
            targetEl: null,
            attacking: false,
            nextBlink: 0,
            blinkUntil: 0,
            hoverStart: 0,
            lastAttack: 0,
            bubbleUntil: 0,
            swing: 0,           // dangle angle in degrees while held
            swingVel: 0,
            wasDropped: false,
            floorSince: 0,      // gravity: when he last landed on the bottom of the screen
            restlessAfter: 0,
            calmUntil: 0,       // no aggro until then, so a chase can end
        };
        const grab = { active: false, id: null, startX: 0, startY: 0, startAt: 0, moved: false, x: 0, y: 0, vx: 0, lastAt: 0 };
        const mouse = { x: -1, y: -1, at: 0 };
        let perches = [];
        let lastPerchScan = 0;
        let last = performance.now();
        let raf = 0;

        const vw = () => window.innerWidth;
        const vh = () => window.innerHeight;
        const floorY = () => vh() - H;
        const centerX = () => s.x + W / 2;
        const centerY = () => s.y + H / 2;
        const mouseActive = (now) => mouse.at && now - mouse.at < 3000;

        const say = (text, ms = 900) => {
            bubble.textContent = text;
            bubble.classList.add('is-visible');
            s.bubbleUntil = performance.now() + ms;
        };

        // A cursor that comes near him gets chased, whatever he was doing.
        const maybeAggro = (now) => {
            if (!mouseActive(now) || !CALM_MODES.includes(s.mode) || now < s.calmUntil) return;
            if (Math.hypot(mouse.x - centerX(), mouse.y - centerY()) < AGGRO_RADIUS) {
                s.mode = 'chase';
                s.modeUntil = now + rand(...CHASE_MS);
                if (Math.random() < 0.5) say('!', 600);
            }
        };

        const endChase = (now) => {
            s.calmUntil = now + CALM_AFTER_CHASE_MS;
            idle(now, 800);
        };

        const idle = (now, ms) => {
            s.mode = 'idle';
            s.modeUntil = now + ms;
        };

        const landDazed = (now) => {
            s.wasDropped = false;
            s.mode = 'dazed';
            s.modeUntil = now + rand(900, 1500);
            if (Math.random() < 0.5) say('#@!', 900);
        };

        const checkAttackHit = () => {
            if (s.attacking && Math.hypot(centerX() - mouse.x, (s.y - s.z) + H / 3 - mouse.y) < 34) {
                spawnImpact(mouse.x, mouse.y);
                s.attacking = false;
            }
        };

        // ---------------------------------------------------------------
        // Gravity mode
        // ---------------------------------------------------------------

        const surfaceBounds = () => {
            if (s.surface === FLOOR || !s.surface) return [W / 2, vw() - W / 2];
            const r = s.surface.getBoundingClientRect();
            return [r.left, r.right];
        };

        // Fly in a fixed time (used for lunges).
        const launchTimed = (targetCx, targetFeetY, T) => {
            const dx = targetCx - centerX();
            const dy = (targetFeetY - H) - s.y;
            s.vx = dx / T;
            s.vy = (dy - 0.5 * GRAVITY * T * T) / T;
            s.dir = dx >= 0 ? 1 : -1;
            s.surface = null;
            s.mode = 'jump';
        };

        // Jump in an arc that peaks above the target and comes down onto it,
        // so the one-way landing check catches it.
        const launchArc = (targetCx, targetFeetY) => {
            const dx = targetCx - centerX();
            const dy = (targetFeetY - H) - s.y;          // negative = up
            const apex = Math.max(0, -dy) + JUMP_APEX_PAD; // height above the start
            const tUp = Math.sqrt(2 * apex / GRAVITY);
            const tDown = Math.sqrt(2 * (apex + dy) / GRAVITY);
            const T = tUp + tDown;
            s.vx = dx / T;
            s.vy = -Math.sqrt(2 * GRAVITY * apex);
            s.dir = dx >= 0 ? 1 : -1;
            s.surface = null;
            s.mode = 'jump';
        };

        const jumpToPerch = (preferNear) => {
            const feet = s.y + H;
            const cx = centerX();
            const maxUp = vh() * JUMP_REACH_UP;
            let options = perches.filter(p => (
                p.standable
                && p.el !== s.surface
                && Math.abs(p.cx - cx) < JUMP_REACH_X
                && feet - p.top < maxUp
                && feet - p.top > -vh()
            ));
            if (!options.length) return false;
            if (preferNear) {
                // Hop to one of the closest things: chains across the page.
                options = options
                    .sort((a, b) => Math.hypot(a.cx - cx, a.top - feet) - Math.hypot(b.cx - cx, b.top - feet))
                    .slice(0, 3);
            }
            const p = options[Math.floor(Math.random() * options.length)];
            const tx = p.right - p.left > W ? rand(p.left + W / 3, p.right - W / 3) : p.cx;
            launchArc(tx, p.top);
            return true;
        };

        const attackGravity = (now) => {
            s.lastAttack = now;
            s.attacking = true;
            say('!', 700);
            launchTimed(mouse.x, mouse.y + H * 0.6, 0.35);
        };

        const decideGravity = (now) => {
            s.attacking = false;
            const onFloor = s.surface === FLOOR;
            const restless = onFloor && now - s.floorSince > s.restlessAfter;
            const choice = pick([
                ['wander', restless ? 5 : 30],
                ['jump', restless ? 80 : onFloor ? 25 : 45],
                ['sit', 10],
                ['bonk', onFloor ? 10 : 0],
                ['stomp', 7],
                ['chase', mouseActive(now) ? 40 : 0],
            ]);

            if (choice === 'jump' && jumpToPerch(!onFloor)) return;

            if (choice === 'sit') {
                s.mode = 'sit';
                s.modeUntil = now + rand(2500, 6000);
            } else if (choice === 'bonk') {
                s.mode = 'toWall';
                s.dir = centerX() < vw() / 2 ? -1 : 1;
            } else if (choice === 'stomp') {
                s.mode = 'stomp';
                s.modeUntil = now + 1200;
            } else if (choice === 'chase') {
                s.mode = 'chase';
                s.modeUntil = now + rand(...CHASE_MS);
            } else {
                const [lo, hi] = surfaceBounds();
                // Sometimes walk right off the edge of whatever he's on.
                const overshoot = !onFloor && Math.random() < 0.3 ? 40 : 0;
                s.tx = Math.random() < 0.5 ? rand(lo - overshoot, (lo + hi) / 2) : rand((lo + hi) / 2, hi + overshoot);
                if (onFloor) s.tx = clamp(s.tx, lo, hi);
                s.mode = 'walk';
            }
        };

        // Walk along the current surface; returns true once he's left it.
        const walkAlong = (dt, speed, dir) => {
            s.dir = dir;
            s.x += dir * speed * dt;
            const [lo, hi] = surfaceBounds();
            const cx = centerX();
            if (s.surface !== FLOOR && (cx < lo || cx > hi)) {
                s.surface = null;
                s.vx = dir * speed;
                s.vy = 0;
                s.mode = 'fall';
                return true;
            }
            return false;
        };

        const landOn = (surface, now) => {
            s.surface = surface;
            if (surface === FLOOR) {
                s.floorSince = now;
                s.restlessAfter = rand(4000, 9000);
            }
        };

        const tickGravity = (now, dt) => {
            // Stay glued to whatever he's standing on as the page scrolls.
            if (s.surface === FLOOR) {
                s.y = floorY();
            } else if (s.surface) {
                const r = s.surface.getBoundingClientRect();
                const cx = centerX();
                if (!r.width || r.top < H || r.top > vh() || cx < r.left - 4 || cx > r.right + 4) {
                    s.surface = null;
                    s.vx = 0;
                    s.vy = 0;
                    s.mode = 'fall';
                } else {
                    s.y = r.top - H;
                }
            }

            if (s.hoverStart && s.surface && now - s.hoverStart > HOVER_ATTACK_MS
                && now - s.lastAttack > ATTACK_COOLDOWN_MS && mouse.at) {
                attackGravity(now);
            }

            if (s.surface) {
                maybeAggro(now);
                switch (s.mode) {
                    case 'walk': {
                        const dx = s.tx - centerX();
                        if (Math.abs(dx) < 3) idle(now, rand(600, 2200));
                        else walkAlong(dt, WALK_SPEED, Math.sign(dx));
                        break;
                    }
                    case 'toWall':
                        walkAlong(dt, RUN_SPEED * 0.8, s.dir);
                        if (s.x <= 0 || s.x >= vw() - W) {
                            s.mode = 'bonk';
                            s.modeUntil = now + rand(1200, 2200);
                            say(Math.random() < 0.5 ? '!!' : '#@!', 1200);
                        }
                        break;
                    case 'chase': {
                        if (!mouseActive(now) || now > s.modeUntil) { endChase(now); break; }
                        const dx = mouse.x - centerX();
                        const above = centerY() - mouse.y;
                        if (Math.abs(dx) < 150 && above > -40 && above < vh() * 0.5
                            && now - s.lastAttack > ATTACK_COOLDOWN_MS) {
                            attackGravity(now);
                        } else if (Math.abs(dx) > 8) {
                            walkAlong(dt, CHASE_SPEED, Math.sign(dx));
                        }
                        break;
                    }
                    case 'fall':
                    case 'jump':
                    case 'held':
                        // Just landed.
                        if (s.wasDropped) landDazed(now);
                        else if (s.surface !== FLOOR && Math.random() < 0.5) {
                            // Keep going: hop on to the next thing nearby.
                            idle(now, rand(150, 500));
                            s.mode = 'chain';
                        } else idle(now, rand(300, 1200));
                        break;
                    case 'chain':
                        if (now > s.modeUntil && !jumpToPerch(true)) idle(now, 600);
                        break;
                    default:
                        // idle, sit, bonk, stomp, dazed: wait out the timer.
                        if (now > s.modeUntil) decideGravity(now);
                }
            } else {
                // Airborne.
                const prevFeet = s.y + H;
                s.vy += GRAVITY * dt;
                s.x += s.vx * dt;
                s.y += s.vy * dt;

                // The box has a lid.
                if (s.y < 0) { s.y = 0; s.vy = Math.max(s.vy, 0); }

                checkAttackHit();

                if (s.vy > 0) {
                    const feet = s.y + H;
                    const cx = centerX();
                    let landing = null;
                    for (const p of perches) {
                        if (p.standable && prevFeet <= p.top + 1 && feet >= p.top && cx >= p.left && cx <= p.right
                            && (!landing || p.top < landing.top)) {
                            landing = p;
                        }
                    }
                    if (landing) {
                        if (s.vy > 900) bump(landing.el);
                        landOn(landing.el, now);
                        s.y = landing.top - H;
                    } else if (feet >= vh()) {
                        landOn(FLOOR, now);
                        s.y = floorY();
                    }
                    if (s.surface) { s.vx = 0; s.vy = 0; s.attacking = false; }
                }
            }

            // Walls of the box.
            if (s.x < 0) { s.x = 0; if (!s.surface) s.vx = -s.vx * 0.3; }
            if (s.x > vw() - W) { s.x = vw() - W; if (!s.surface) s.vx = -s.vx * 0.3; }
        };

        // ---------------------------------------------------------------
        // Bird's-eye mode
        // ---------------------------------------------------------------

        // Step toward (tx, ty); returns true on arrival.
        const moveToward = (dt, speed) => {
            const dx = s.tx - s.x;
            const dy = s.ty - s.y;
            const dist = Math.hypot(dx, dy);
            const step = speed * dt;
            if (Math.abs(dx) > 2) s.dir = dx > 0 ? 1 : -1;
            if (dist <= Math.max(step, 2)) {
                s.x = s.tx;
                s.y = s.ty;
                return true;
            }
            s.x += dx / dist * step;
            s.y += dy / dist * step;
            return false;
        };

        const setTarget = (x, y) => {
            s.tx = clamp(x, 0, vw() - W);
            s.ty = clamp(y, 0, vh() - H);
        };

        const attackTop = (now) => {
            s.lastAttack = now;
            s.attacking = true;
            s.mode = 'dash';
            s.vz = 260;
            say('!', 700);
            setTarget(mouse.x - W / 2, mouse.y - H / 3);
        };

        const decideTop = (now) => {
            s.attacking = false;
            s.targetEl = null;
            const targets = perches.filter(p => p.cy > 0 && p.cy < vh());
            const choice = pick([
                ['wander', 30],
                ['visit', targets.length ? 30 : 0],
                ['sit', 10],
                ['bonk', 10],
                ['stomp', 7],
                ['chase', mouseActive(now) ? 40 : 0],
            ]);

            if (choice === 'visit') {
                // Walk over to something on the page and mess with it.
                const near = targets
                    .sort((a, b) => Math.hypot(a.cx - centerX(), a.cy - centerY()) - Math.hypot(b.cx - centerX(), b.cy - centerY()))
                    .slice(0, 6);
                const p = near[Math.floor(Math.random() * near.length)];
                s.targetEl = p.el;
                setTarget(p.cx - W / 2 + rand(-10, 10), p.cy - H + rand(-6, 6));
                s.mode = 'visit';
            } else if (choice === 'sit') {
                s.mode = 'sit';
                s.modeUntil = now + rand(2500, 6000);
            } else if (choice === 'bonk') {
                // Head for the nearest wall of the box.
                const walls = [
                    // [distance, target x, target y]
                    [s.x, 0, s.y],                       // left
                    [vw() - W - s.x, vw() - W, s.y],     // right
                    [s.y, s.x, 0],                       // top
                    [vh() - H - s.y, s.x, vh() - H],     // bottom
                ];
                const [, wx, wy] = walls.sort((p, q) => p[0] - q[0])[0];
                setTarget(wx, wy);
                s.mode = 'toWall';
            } else if (choice === 'stomp') {
                s.mode = 'stomp';
                s.modeUntil = now + 1200;
            } else if (choice === 'chase') {
                s.mode = 'chase';
                s.modeUntil = now + rand(...CHASE_MS);
            } else {
                // Mostly short strolls, sometimes across the screen.
                const reach = Math.random() < 0.3 ? 900 : 260;
                setTarget(s.x + rand(-reach, reach), s.y + rand(-reach, reach) * 0.6);
                s.mode = 'walk';
            }
        };

        const tickTop = (now, dt) => {
            // Height off the page: hops, lunges, being dropped.
            if (s.z > 0 || s.vz) {
                s.vz -= GRAVITY * dt;
                s.z += s.vz * dt;
                s.x += s.vx * dt;
                s.vx *= Math.pow(0.05, dt);
                if (s.z <= 0) {
                    s.z = 0;
                    s.vz = 0;
                    s.vx = 0;
                    if (s.wasDropped) landDazed(now);
                }
            }

            if (s.hoverStart && s.z === 0 && now - s.hoverStart > HOVER_ATTACK_MS
                && now - s.lastAttack > ATTACK_COOLDOWN_MS && mouse.at) {
                attackTop(now);
            }

            checkAttackHit();
            if (s.z === 0) maybeAggro(now);

            switch (s.mode) {
                case 'walk':
                    if (moveToward(dt, WALK_SPEED)) idle(now, rand(600, 2200));
                    break;
                case 'visit':
                    if (moveToward(dt, WALK_SPEED * 1.3)) {
                        bump(s.targetEl);
                        if (Math.random() < 0.3) say(pick([['?', 2], ['hm', 1], ['...', 1]]), 800);
                        if (Math.random() < 0.4) { s.mode = 'sit'; s.modeUntil = now + rand(1500, 4000); }
                        else idle(now, rand(500, 1500));
                    }
                    break;
                case 'toWall':
                    if (moveToward(dt, RUN_SPEED * 0.8)) {
                        s.mode = 'bonk';
                        s.modeUntil = now + rand(1200, 2200);
                        say(Math.random() < 0.5 ? '!!' : '#@!', 1200);
                    }
                    break;
                case 'chase': {
                    if (!mouseActive(now) || now > s.modeUntil) { endChase(now); break; }
                    const dist = Math.hypot(mouse.x - centerX(), mouse.y - centerY());
                    if (dist < 140 && now - s.lastAttack > ATTACK_COOLDOWN_MS) attackTop(now);
                    else if (dist > 20) {
                        setTarget(mouse.x - W / 2, mouse.y - H / 2);
                        moveToward(dt, CHASE_SPEED);
                    }
                    break;
                }
                case 'dash':
                    if (moveToward(dt, DASH_SPEED)) { s.attacking = false; idle(now, rand(400, 900)); }
                    break;
                case 'fall':
                case 'held':
                    if (s.z === 0 && !s.wasDropped && s.mode !== 'dazed') idle(now, rand(300, 900));
                    break;
                default:
                    // idle, sit, bonk, stomp, dazed: wait out the timer.
                    if (now > s.modeUntil && s.z === 0) decideTop(now);
            }

            // Keep him in the box if the window shrank.
            s.x = clamp(s.x, 0, vw() - W);
            s.y = clamp(s.y, 0, vh() - H);
        };

        // ---------------------------------------------------------------
        // Shared loop
        // ---------------------------------------------------------------

        const switchMode = () => {
            gravityChanged.current = false;
            s.attacking = false;
            s.surface = null;
            s.vx = 0;
            s.vy = 0;
            s.vz = 0;
            if (gravityOn()) {
                // The floor tilts: whatever height he had becomes a fall.
                s.y -= s.z;
                s.z = 0;
                s.mode = 'fall';
            } else {
                s.z = 0;
                idle(performance.now(), 600);
                say('?', 700);
            }
        };

        const tick = (now) => {
            const dt = Math.min((now - last) / 1000, 0.05);
            last = now;

            if (perchesDirty.current || now - lastPerchScan > 600) {
                perches = collectPerches();
                lastPerchScan = now;
                perchesDirty.current = false;
            }

            if (gravityChanged.current && !grab.active) switchMode();

            if (grab.active) {
                // Hanging by the horns from the pointer, swinging like a pendulum.
                s.x = grab.x - W / 2;
                if (gravityOn()) {
                    s.y = grab.y - 4;
                    s.z = 0;
                } else {
                    s.z = HELD_HEIGHT;
                    s.y = grab.y - 4 + s.z;
                }
                const target = clamp(-grab.vx * 0.06, -60, 60);
                s.swingVel += ((target - s.swing) * 90 - s.swingVel * 9) * dt;
                s.swing += s.swingVel * dt;
                grab.vx *= Math.pow(0.02, dt);  // pointer stopped: settle back down
                const flailing = Math.abs(s.swingVel) > 40;
                setFrame(flailing ? (Math.floor(now / 90) % 2 ? 'walkA' : 'walkB') : 'walkB');
                root.dataset.mode = 'held';
            } else {
                if (gravityOn()) tickGravity(now, dt);
                else tickTop(now, dt);
                s.swing = 0;
                s.swingVel = 0;

                // Pick a frame.
                if (now > s.nextBlink) {
                    s.blinkUntil = now + 130;
                    s.nextBlink = now + rand(2200, 5000);
                }
                const blinking = now < s.blinkUntil;
                const airborne = gravityOn() ? !s.surface : s.z > 0;
                const moving = ['walk', 'visit', 'toWall', 'chase', 'dash'].includes(s.mode)
                    && !(s.mode === 'chase' && Math.hypot(mouse.x - centerX(), gravityOn() ? 0 : mouse.y - centerY()) <= 20);
                let frame;
                if (airborne) frame = s.attacking ? 'walkA' : 'jump';
                else if (moving) {
                    const fps = s.mode === 'walk' || s.mode === 'visit' ? 8 : 14;
                    frame = ['walkA', 'idle', 'walkB', 'idle'][Math.floor(now / 1000 * fps) % 4];
                } else if (s.mode === 'sit') frame = blinking ? 'sitBlink' : 'sit';
                else if (s.mode === 'dazed') frame = 'sitBlink';
                else if (s.mode === 'bonk') frame = Math.floor(now / 120) % 2 ? 'walkA' : 'idle';
                else frame = blinking ? 'blink' : 'idle';
                setFrame(frame);

                root.dataset.mode = s.attacking ? 'attack' : (airborne ? 'air' : s.mode);
            }

            if (s.bubbleUntil && now > s.bubbleUntil) {
                bubble.classList.remove('is-visible');
                s.bubbleUntil = 0;
            }

            root.dataset.gravity = gravityOn() ? 'on' : 'off';
            root.style.transform = `translate3d(${s.x}px, ${s.y}px, 0)`;
            img.style.transform = `translateY(${-s.z}px) rotate(${s.swing}deg) scaleX(${s.dir})`;
            bubble.style.translate = `0 ${-s.z}px`;

            raf = requestAnimationFrame(tick);
        };

        // ---------------------------------------------------------------
        // Input
        // ---------------------------------------------------------------

        const hop = () => {
            // Placeholder until clicking him opens the chat: a startled hop.
            if (gravityOn()) {
                if (!s.surface) return;
                s.surface = null;
                s.vx = 0;
                s.vy = -650;
                s.mode = 'jump';
            } else {
                if (s.z > 0) return;
                s.vz = 420;
            }
            say('?!');
        };

        const onMove = (e) => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.at = performance.now(); };
        const onLeaveWindow = () => { mouse.at = 0; };
        const markDirty = () => { perchesDirty.current = true; };
        const onEnter = () => { s.hoverStart = performance.now(); };
        const onLeave = () => { s.hoverStart = 0; };

        const onPointerDown = (e) => {
            if (e.button !== undefined && e.button !== 0) return;
            e.preventDefault();
            root.setPointerCapture(e.pointerId);
            const now = performance.now();
            Object.assign(grab, {
                id: e.pointerId, startX: e.clientX, startY: e.clientY, startAt: now,
                moved: false, x: e.clientX, y: e.clientY, vx: 0, lastAt: now,
            });
        };
        const onPointerMove = (e) => {
            if (grab.id !== e.pointerId) return;
            const now = performance.now();
            if (!grab.active && Math.hypot(e.clientX - grab.startX, e.clientY - grab.startY) > CLICK_MAX_MOVE) {
                grab.active = true;
                grab.moved = true;
                s.hoverStart = 0;
                s.attacking = false;
                s.surface = null;
                s.mode = 'held';
                bubble.classList.remove('is-visible');
                s.bubbleUntil = 0;
            }
            if (grab.active) {
                const dtMs = Math.max(now - grab.lastAt, 1);
                const instVx = (e.clientX - grab.x) / dtMs * 1000;
                grab.vx = grab.vx * 0.6 + instVx * 0.4;
                if (Math.abs(instVx) > 30) s.dir = instVx > 0 ? 1 : -1;
            }
            grab.x = e.clientX;
            grab.y = e.clientY;
            grab.lastAt = now;
        };
        const onPointerUp = (e) => {
            if (grab.id !== e.pointerId) return;
            const wasActive = grab.active;
            const quick = performance.now() - grab.startAt < CLICK_MAX_MS;
            grab.active = false;
            grab.id = null;
            if (root.hasPointerCapture(e.pointerId)) root.releasePointerCapture(e.pointerId);
            if (wasActive) {
                // Let go: he keeps a bit of the throw and falls.
                s.vx = clamp(grab.vx * 0.5, -MAX_THROW, MAX_THROW);
                s.vy = 0;
                s.vz = 0;
                s.wasDropped = true;
                s.mode = 'fall';
                if (gravityOn()) s.surface = null;
                last = performance.now();
            } else if (quick && !grab.moved && e.type === 'pointerup') {
                hop();
            }
        };

        window.addEventListener('pointermove', onMove, { passive: true });
        document.documentElement.addEventListener('pointerleave', onLeaveWindow);
        window.addEventListener('scroll', markDirty, { passive: true });
        window.addEventListener('resize', markDirty);
        root.addEventListener('pointerenter', onEnter);
        root.addEventListener('pointerleave', onLeave);
        root.addEventListener('pointerdown', onPointerDown);
        root.addEventListener('pointermove', onPointerMove);
        root.addEventListener('pointerup', onPointerUp);
        root.addEventListener('pointercancel', onPointerUp);
        raf = requestAnimationFrame(tick);

        return () => {
            cancelAnimationFrame(raf);
            window.removeEventListener('pointermove', onMove);
            document.documentElement.removeEventListener('pointerleave', onLeaveWindow);
            window.removeEventListener('scroll', markDirty);
            window.removeEventListener('resize', markDirty);
            root.removeEventListener('pointerenter', onEnter);
            root.removeEventListener('pointerleave', onLeave);
            root.removeEventListener('pointerdown', onPointerDown);
            root.removeEventListener('pointermove', onPointerMove);
            root.removeEventListener('pointerup', onPointerUp);
            root.removeEventListener('pointercancel', onPointerUp);
        };
    }, [hidden]);

    if (hidden) return null;

    // Portaled to <body> so page and theme styles (e.g. the lovecraftian
    // theme's `.App > *` position rule) can't knock him out of position: fixed.
    return createPortal(
        <div className="minotaur" ref={rootRef} aria-hidden="true">
            <div className="minotaur-shadow" />
            <div className="minotaur-bubble" ref={bubbleRef} />
            <img className="minotaur-sprite" ref={imgRef} alt="" width={W} height={H} draggable="false" />
        </div>,
        document.body,
    );
}
