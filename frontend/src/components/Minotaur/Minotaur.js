import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { getFrames, SPRITE_PX } from './minotaurSprite';
import './Minotaur.css';

// A small pixel minotaur who lives in the viewport (his box) and does not
// like it. He walks along the bottom of the screen and on top of things on
// the page, jumps between them, drops off edges, bangs on the walls, chases
// the cursor, and lunges at it if you hover on him too long. You can pick
// him up by the horns and drop him anywhere; he dangles, falls, sits there
// dazed for a moment and gets back up.
//
// Everything runs in one requestAnimationFrame loop that writes straight to
// the DOM, so React never re-renders per frame.

const SCALE = 3;
const W = SPRITE_PX * SCALE;
const H = W;
const GRAVITY = 2200;      // px/s²
const WALK_SPEED = 70;     // px/s
const RUN_SPEED = 180;
const HOVER_ATTACK_MS = 1100;
const ATTACK_COOLDOWN_MS = 2500;
const CLICK_MAX_MOVE = 6;      // px of pointer travel before a press counts as a drag
const CLICK_MAX_MS = 250;
const MAX_THROW = 900;         // px/s

const HIDDEN_ROUTES = ['/manage'];

// Things he can stand on. Only their top edge matters, and only when he's
// falling onto it (one-way platforms).
const PERCH_SELECTOR = 'nav, img, svg, button, h1, h2, h3, iframe, video, input, select, .card';
const PERCH_IGNORE = '.minotaur, .rain-overlay, .splash-grain, .splash-logo-wrap, .floating-cart-button';
const MAX_PERCHES = 120;

const FLOOR = 'floor';

const rand = (a, b) => a + Math.random() * (b - a);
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
        if (r.width < 20 || r.height < 12) continue;          // hidden or tiny
        if (r.top < H + 8 || r.top > vh - H) continue;         // no headroom, or off screen
        if (r.height > vh * 0.6 && r.width > vw * 0.9) continue; // page-sized backgrounds
        perches.push({ el, top: r.top, left: r.left, right: r.right });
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
    const hidden = HIDDEN_ROUTES.some(r => pathname.startsWith(r));

    const rootRef = useRef(null);
    const imgRef = useRef(null);
    const bubbleRef = useRef(null);
    const perchesDirty = useRef(true);

    // New page, new furniture.
    useEffect(() => { perchesDirty.current = true; }, [pathname]);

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
            root.style.transform = `translate3d(12px, ${window.innerHeight - H}px, 0)`;
            const onResize = () => {
                root.style.transform = `translate3d(12px, ${window.innerHeight - H}px, 0)`;
            };
            window.addEventListener('resize', onResize);
            return () => window.removeEventListener('resize', onResize);
        }

        const s = {
            x: rand(0, window.innerWidth - W),
            y: -H,
            vx: 0,
            vy: 0,
            dir: 1,
            surface: null,      // FLOOR, a perch element, or null when airborne
            mode: 'fall',
            modeUntil: 0,
            targetX: 0,
            attacking: false,
            nextBlink: 0,
            blinkUntil: 0,
            hoverStart: 0,
            lastAttack: 0,
            bubbleUntil: 0,
            swing: 0,           // dangle angle in degrees while held
            swingVel: 0,
            wasDropped: false,
        };
        const grab = { active: false, id: null, startX: 0, startY: 0, startAt: 0, moved: false, x: 0, y: 0, vx: 0, lastAt: 0 };
        const mouse = { x: -1, y: -1, at: 0 };
        let perches = [];
        let lastPerchScan = 0;
        let last = performance.now();
        let raf = 0;

        const floorY = () => window.innerHeight - H;
        const centerX = () => s.x + W / 2;

        const surfaceBounds = () => {
            if (s.surface === FLOOR || !s.surface) return [W / 2, window.innerWidth - W / 2];
            const r = s.surface.getBoundingClientRect();
            return [r.left, r.right];
        };

        const say = (text, ms = 900) => {
            bubble.textContent = text;
            bubble.classList.add('is-visible');
            s.bubbleUntil = performance.now() + ms;
        };

        const launch = (targetCx, targetFeetY, T) => {
            const dx = targetCx - centerX();
            const dy = (targetFeetY - H) - s.y;
            s.vx = dx / T;
            s.vy = (dy - 0.5 * GRAVITY * T * T) / T;
            s.dir = dx >= 0 ? 1 : -1;
            s.surface = null;
            s.mode = 'jump';
        };

        const jumpToPerch = () => {
            const feet = s.y + H;
            const cx = centerX();
            const options = perches.filter(p => (
                p.el !== s.surface
                && Math.abs((p.left + p.right) / 2 - cx) < 450
                && feet - p.top < 280      // not too high to reach
                && feet - p.top > -500     // not too far down
            ));
            if (!options.length) return false;
            const p = options[Math.floor(Math.random() * options.length)];
            const tx = p.right - p.left > W
                ? rand(p.left + W / 3, p.right - W / 3)
                : (p.left + p.right) / 2;
            launch(tx, p.top, 0.55 + Math.abs(tx - cx) / 1200);
            return true;
        };

        const mouseActive = (now) => mouse.at && now - mouse.at < 3000;

        const decide = (now) => {
            s.attacking = false;
            const onFloor = s.surface === FLOOR;
            const choice = pick([
                ['wander', 30],
                ['jump', 25],
                ['sit', 10],
                ['bonk', onFloor ? 10 : 0],
                ['stomp', 7],
                ['chase', mouseActive(now) ? 18 : 0],
            ]);

            if (choice === 'jump' && jumpToPerch()) return;

            if (choice === 'sit') {
                s.mode = 'sit';
                s.modeUntil = now + rand(2500, 6000);
            } else if (choice === 'bonk') {
                // Walk to the nearest wall of the box and bang on it.
                s.mode = 'toWall';
                s.dir = centerX() < window.innerWidth / 2 ? -1 : 1;
            } else if (choice === 'stomp') {
                s.mode = 'stomp';
                s.modeUntil = now + 1200;
            } else if (choice === 'chase') {
                s.mode = 'chase';
                s.modeUntil = now + rand(3000, 6000);
            } else {
                const [lo, hi] = surfaceBounds();
                // Sometimes walk right off the edge of whatever he's on.
                const overshoot = s.surface !== FLOOR && Math.random() < 0.3 ? 40 : 0;
                s.targetX = Math.random() < 0.5 ? rand(lo - overshoot, lo + (hi - lo) / 2) : rand(lo + (hi - lo) / 2, hi + overshoot);
                if (s.surface === FLOOR) s.targetX = Math.min(Math.max(s.targetX, lo), hi);
                s.mode = 'walk';
            }
        };

        const idle = (now, ms) => {
            s.mode = 'idle';
            s.modeUntil = now + ms;
        };

        const attack = (now) => {
            s.lastAttack = now;
            s.attacking = true;
            say('!', 700);
            launch(mouse.x, mouse.y + H * 0.6, 0.35);
        };

        // Walk along the current surface; returns true once he's left it.
        const walk = (dt, speed, dir) => {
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

        const tick = (now) => {
            const dt = Math.min((now - last) / 1000, 0.05);
            last = now;
            const vw = window.innerWidth;

            if (perchesDirty.current || now - lastPerchScan > 600) {
                perches = collectPerches();
                lastPerchScan = now;
                perchesDirty.current = false;
            }

            if (grab.active) {
                // Hanging by the horns from the pointer, swinging like a pendulum.
                s.x = grab.x - W / 2;
                s.y = grab.y - 4;
                const target = Math.max(-60, Math.min(60, -grab.vx * 0.06));
                s.swingVel += ((target - s.swing) * 90 - s.swingVel * 9) * dt;
                s.swing += s.swingVel * dt;
                grab.vx *= Math.pow(0.02, dt);  // pointer stopped: settle back down
                const flailing = Math.abs(s.swingVel) > 40;
                setFrame(flailing ? (Math.floor(now / 90) % 2 ? 'walkA' : 'walkB') : 'walkB');
                root.dataset.mode = 'held';
                root.style.transform = `translate3d(${s.x}px, ${s.y}px, 0)`;
                img.style.transform = `rotate(${s.swing}deg) scaleX(${s.dir})`;
                raf = requestAnimationFrame(tick);
                return;
            }

            // Stay glued to whatever he's standing on as the page scrolls.
            if (s.surface === FLOOR) {
                s.y = floorY();
            } else if (s.surface) {
                const r = s.surface.getBoundingClientRect();
                const cx = centerX();
                if (!r.width || r.top < H || r.top > window.innerHeight || cx < r.left - 4 || cx > r.right + 4) {
                    s.surface = null;
                    s.vx = 0;
                    s.vy = 0;
                    s.mode = 'fall';
                } else {
                    s.y = r.top - H;
                }
            }

            // Hovered too long: he takes it personally.
            if (s.hoverStart && s.surface && now - s.hoverStart > HOVER_ATTACK_MS
                && now - s.lastAttack > ATTACK_COOLDOWN_MS && mouse.at) {
                attack(now);
            }

            if (s.surface) {
                switch (s.mode) {
                    case 'walk': {
                        const dx = s.targetX - centerX();
                        if (Math.abs(dx) < 3) idle(now, rand(600, 2200));
                        else walk(dt, WALK_SPEED, Math.sign(dx));
                        break;
                    }
                    case 'toWall': {
                        walk(dt, RUN_SPEED * 0.8, s.dir);
                        if (s.x <= 0 || s.x >= vw - W) {
                            s.mode = 'bonk';
                            s.modeUntil = now + rand(1200, 2200);
                            say(Math.random() < 0.5 ? '!!' : '#@!', 1200);
                        }
                        break;
                    }
                    case 'chase': {
                        if (!mouseActive(now) || now > s.modeUntil) { idle(now, 800); break; }
                        const dx = mouse.x - centerX();
                        const above = (s.y + H / 2) - mouse.y;
                        if (Math.abs(dx) < 90 && above > 20 && above < 260 && now - s.lastAttack > ATTACK_COOLDOWN_MS) {
                            attack(now);
                        } else if (Math.abs(dx) > 8) {
                            walk(dt, RUN_SPEED, Math.sign(dx));
                        }
                        break;
                    }
                    case 'fall':
                    case 'jump':
                        // Just landed. If he was dropped, he lies there a moment.
                        if (s.wasDropped) {
                            s.wasDropped = false;
                            s.mode = 'dazed';
                            s.modeUntil = now + rand(900, 1500);
                            if (Math.random() < 0.5) say('#@!', 900);
                        } else {
                            idle(now, rand(300, 1200));
                        }
                        break;
                    default:
                        // idle, sit, bonk, stomp: wait out the timer.
                        if (now > s.modeUntil) decide(now);
                }
            } else {
                // Airborne.
                const prevFeet = s.y + H;
                s.vy += GRAVITY * dt;
                s.x += s.vx * dt;
                s.y += s.vy * dt;

                // The box has a lid.
                if (s.y < 0) { s.y = 0; s.vy = Math.max(s.vy, 0); }

                if (s.attacking && Math.hypot(centerX() - mouse.x, s.y + H / 3 - mouse.y) < 34) {
                    spawnImpact(mouse.x, mouse.y);
                    s.attacking = false;
                }

                if (s.vy > 0) {
                    const feet = s.y + H;
                    const cx = centerX();
                    let landing = null;
                    for (const p of perches) {
                        if (prevFeet <= p.top + 1 && feet >= p.top && cx >= p.left && cx <= p.right
                            && (!landing || p.top < landing.top)) {
                            landing = p;
                        }
                    }
                    if (landing) {
                        if (s.vy > 900) bump(landing.el);
                        s.surface = landing.el;
                        s.y = landing.top - H;
                    } else if (feet >= window.innerHeight) {
                        s.surface = FLOOR;
                        s.y = floorY();
                    }
                    if (s.surface) { s.vx = 0; s.vy = 0; s.attacking = false; }
                }
            }

            // Walls of the box.
            if (s.x < 0) { s.x = 0; if (!s.surface) s.vx = -s.vx * 0.3; }
            if (s.x > vw - W) { s.x = vw - W; if (!s.surface) s.vx = -s.vx * 0.3; }

            if (s.bubbleUntil && now > s.bubbleUntil) {
                bubble.classList.remove('is-visible');
                s.bubbleUntil = 0;
            }

            // Draw.
            if (now > s.nextBlink) {
                s.blinkUntil = now + 130;
                s.nextBlink = now + rand(2200, 5000);
            }
            const blinking = now < s.blinkUntil;
            const moving = s.surface && ['walk', 'toWall', 'chase'].includes(s.mode)
                && !(s.mode === 'chase' && Math.abs(mouse.x - centerX()) <= 8);
            let frame;
            if (!s.surface) frame = s.attacking ? 'walkA' : 'jump';
            else if (moving) {
                const fps = s.mode === 'walk' ? 8 : 14;
                frame = ['walkA', 'idle', 'walkB', 'idle'][Math.floor(now / 1000 * fps) % 4];
            } else if (s.mode === 'sit') frame = blinking ? 'sitBlink' : 'sit';
            else if (s.mode === 'dazed') frame = 'sitBlink';
            else if (s.mode === 'bonk') frame = Math.floor(now / 120) % 2 ? 'walkA' : 'idle';
            else frame = blinking ? 'blink' : 'idle';
            setFrame(frame);

            root.dataset.mode = s.surface ? s.mode : (s.attacking ? 'attack' : 'air');
            root.style.transform = `translate3d(${s.x}px, ${s.y}px, 0)`;
            img.style.transform = `scaleX(${s.dir})`;
            s.swing = 0;
            s.swingVel = 0;

            raf = requestAnimationFrame(tick);
        };

        const onMove = (e) => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.at = performance.now(); };
        const onLeaveWindow = () => { mouse.at = 0; };
        const markDirty = () => { perchesDirty.current = true; };
        const onEnter = () => { s.hoverStart = performance.now(); };
        const onLeave = () => { s.hoverStart = 0; };
        const hop = () => {
            // Placeholder until clicking him opens the chat: a startled hop.
            if (!s.surface) return;
            s.surface = null;
            s.vx = 0;
            s.vy = -650;
            s.mode = 'jump';
            say('?!');
        };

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
                s.surface = null;
                s.mode = 'fall';
                s.vx = Math.max(-MAX_THROW, Math.min(MAX_THROW, grab.vx * 0.5));
                s.vy = 0;
                s.wasDropped = true;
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
            <div className="minotaur-bubble" ref={bubbleRef} />
            <img className="minotaur-sprite" ref={imgRef} alt="" width={W} height={H} draggable="false" />
        </div>,
        document.body,
    );
}
