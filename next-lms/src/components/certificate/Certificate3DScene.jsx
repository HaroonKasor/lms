'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import {
    CanvasTexture,
    LinearFilter,
    MathUtils,
    SRGBColorSpace,
    TextureLoader,
} from 'three';
import { drawCertificateBack } from './drawCertificateBack';
import {
    MAX_TILT_DEG,
    REST_ROTATION_X_DEG,
    REST_ROTATION_Y_DEG,
    TEXTURE_HEIGHT,
    TEXTURE_WIDTH,
    clampTilt,
} from './certificate3dHelpers';

const CARD_WIDTH = 3;
const CARD_HEIGHT = (CARD_WIDTH * TEXTURE_HEIGHT) / TEXTURE_WIDTH;
const CARD_DEPTH = CARD_WIDTH * 0.02;
const DRAG_DEG_PER_PX = 0.4;
const CLICK_MOVE_PX = 6;
const DAMPING = 6;
const rad = MathUtils.degToRad;

function useBackTexture({ verifyUrl, code, issuedAt }) {
    const [texture, setTexture] = useState(null);

    useEffect(() => {
        let cancelled = false;
        let created = null;
        const canvas = document.createElement('canvas');
        drawCertificateBack(canvas, { verifyUrl, code, issuedAt })
            .then(() => {
                if (cancelled) return;
                created = new CanvasTexture(canvas);
                created.colorSpace = SRGBColorSpace;
                created.minFilter = LinearFilter;
                created.anisotropy = 8;
                setTexture(created);
            })
            .catch(() => {});
        return () => {
            cancelled = true;
            created?.dispose();
        };
    }, [verifyUrl, code, issuedAt]);

    return texture;
}

function useFrontTexture(src) {
    const [texture, setTexture] = useState(null);

    useEffect(() => {
        let cancelled = false;
        let loaded = null;
        new TextureLoader().load(src, (tex) => {
            if (cancelled) {
                tex.dispose();
                return;
            }
            tex.colorSpace = SRGBColorSpace;
            tex.anisotropy = 8;
            loaded = tex;
            setTexture(tex);
        });
        return () => {
            cancelled = true;
            loaded?.dispose();
        };
    }, [src]);

    return texture;
}

function useContactShadowTexture() {
    return useMemo(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 128;
        const ctx = canvas.getContext('2d');
        ctx.save();
        ctx.scale(1, 0.5);
        const gradient = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
        gradient.addColorStop(0, 'rgba(15, 23, 42, 0.3)');
        gradient.addColorStop(0.6, 'rgba(15, 23, 42, 0.12)');
        gradient.addColorStop(1, 'rgba(15, 23, 42, 0)');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, 256, 256);
        ctx.restore();
        const texture = new CanvasTexture(canvas);
        texture.colorSpace = SRGBColorSpace;
        return texture;
    }, []);
}

function Card({ frontSrc, back, flipped, onFlip, onReady }) {
    const group = useRef(null);
    const flippedRef = useRef(flipped);
    const input = useRef({
        pointerX: 0,
        pointerY: 0,
        dragging: false,
        startX: 0,
        startY: 0,
        moved: 0,
        dragY: 0,
        dragX: 0,
        tiltX: 0,
        tiltY: 0,
        flip: 0,
        dragYTarget: 0,
        dragXTarget: 0,
    });
    const front = useFrontTexture(frontSrc);
    const shadow = useContactShadowTexture();
    const gl = useThree((state) => state.gl);

    useEffect(() => {
        flippedRef.current = flipped;
    }, [flipped]);

    useEffect(() => {
        if (front && back) onReady?.();
    }, [front, back, onReady]);

    useEffect(() => {
        const el = gl.domElement;
        const s = input.current;

        const onMove = (event) => {
            const rect = el.getBoundingClientRect();
            s.pointerX = ((event.clientX - rect.left) / rect.width) * 2 - 1;
            s.pointerY = ((event.clientY - rect.top) / rect.height) * 2 - 1;
            if (s.dragging) {
                const dx = event.clientX - s.startX;
                const dy = event.clientY - s.startY;
                s.moved = Math.max(s.moved, Math.hypot(dx, dy));
                s.dragYTarget = dx * DRAG_DEG_PER_PX;
                s.dragXTarget = dy * DRAG_DEG_PER_PX;
            }
        };
        const onDown = (event) => {
            s.dragging = true;
            s.startX = event.clientX;
            s.startY = event.clientY;
            s.moved = 0;
            el.setPointerCapture?.(event.pointerId);
        };
        const onUp = () => {
            if (!s.dragging) return;
            const wasClick = s.moved < CLICK_MOVE_PX;
            s.dragging = false;
            s.dragYTarget = 0;
            s.dragXTarget = 0;
            if (wasClick) onFlip?.();
        };
        const onLeave = () => {
            if (s.dragging) return;
            s.pointerX = 0;
            s.pointerY = 0;
        };
        const onCancel = () => {
            s.dragging = false;
            s.dragYTarget = 0;
            s.dragXTarget = 0;
        };

        el.addEventListener('pointermove', onMove);
        el.addEventListener('pointerdown', onDown);
        el.addEventListener('pointerup', onUp);
        el.addEventListener('pointerleave', onLeave);
        el.addEventListener('pointercancel', onCancel);
        return () => {
            el.removeEventListener('pointermove', onMove);
            el.removeEventListener('pointerdown', onDown);
            el.removeEventListener('pointerup', onUp);
            el.removeEventListener('pointerleave', onLeave);
            el.removeEventListener('pointercancel', onCancel);
        };
    }, [gl, onFlip]);

    useFrame((_, delta) => {
        const g = group.current;
        if (!g) return;
        const s = input.current;
        s.tiltY = MathUtils.damp(s.tiltY, clampTilt(s.pointerX * MAX_TILT_DEG), DAMPING, delta);
        s.tiltX = MathUtils.damp(s.tiltX, clampTilt(s.pointerY * MAX_TILT_DEG), DAMPING, delta);
        s.dragY = MathUtils.damp(s.dragY, s.dragYTarget, DAMPING, delta);
        s.dragX = MathUtils.damp(s.dragX, s.dragXTarget, DAMPING, delta);
        s.flip = MathUtils.damp(s.flip, flippedRef.current ? Math.PI : 0, 5, delta);
        g.rotation.y = rad(REST_ROTATION_Y_DEG + s.tiltY + s.dragY) + s.flip;
        g.rotation.x = rad(REST_ROTATION_X_DEG - s.tiltX + s.dragX);
    });

    // Mount the materials only once both maps exist so they compile with USE_MAP.
    if (!front || !back) return null;

    return (
        <>
            <group ref={group}>
                <mesh>
                    <boxGeometry args={[CARD_WIDTH, CARD_HEIGHT, CARD_DEPTH]} />
                    {/* +x, -x, +y, -y edges */}
                    <meshStandardMaterial attach="material-0" color="#d5dde8" roughness={0.5} />
                    <meshStandardMaterial attach="material-1" color="#d5dde8" roughness={0.5} />
                    <meshStandardMaterial attach="material-2" color="#e3e9f1" roughness={0.5} />
                    <meshStandardMaterial attach="material-3" color="#c3cdda" roughness={0.5} />
                    {/* +z front, -z back */}
                    <meshBasicMaterial attach="material-4" map={front} toneMapped={false} />
                    <meshBasicMaterial attach="material-5" map={back} toneMapped={false} />
                </mesh>
            </group>
            <mesh position={[0, -CARD_HEIGHT / 2 - 0.3, -0.1]} rotation={[-Math.PI / 2, 0, 0]}>
                <planeGeometry args={[CARD_WIDTH * 1.15, CARD_WIDTH * 0.5]} />
                <meshBasicMaterial map={shadow} transparent depthWrite={false} toneMapped={false} />
            </mesh>
        </>
    );
}

export default function Certificate3DScene({
    frontSrc,
    verifyUrl,
    code,
    issuedAt,
    flipped,
    onFlip,
    onReady,
}) {
    const back = useBackTexture({ verifyUrl, code, issuedAt });

    return (
        <Canvas
            flat
            dpr={[1, 2]}
            camera={{ position: [0, 0.2, 5.8], fov: 30 }}
            gl={{ alpha: true, antialias: true }}
            style={{ touchAction: 'pan-y', cursor: 'grab' }}
        >
            <ambientLight intensity={1.1} />
            <directionalLight position={[3, 4, 5]} intensity={1.4} />
            <Card frontSrc={frontSrc} back={back} flipped={flipped} onFlip={onFlip} onReady={onReady} />
        </Canvas>
    );
}
