import * as THREE from "three";
import { nearestDistanceField, rigidRegisterGeometry, scanSurfaceQuery } from "./scan-registration";

export type ScanComparisonInput = {
    reference: Float32Array;
    indices: Uint16Array | Uint32Array | null;
    query: Float32Array;
};

export function compareScans(input: ScanComparisonInput) {
    const oldGeometry = new THREE.BufferGeometry();
    oldGeometry.setAttribute("position", new THREE.BufferAttribute(input.reference, 3));
    if (input.indices) oldGeometry.setIndex(new THREE.BufferAttribute(input.indices, 1));
    const newGeometry = new THREE.BufferGeometry();
    newGeometry.setAttribute("position", new THREE.BufferAttribute(input.query, 3));
    const project = scanSurfaceQuery(oldGeometry);
    const { matrix, rms, pairCount } = rigidRegisterGeometry(oldGeometry, newGeometry, 6, project);
    if (!Number.isFinite(rms) || pairCount < 10) return null;

    const distances = nearestDistanceField(oldGeometry, newGeometry, project, matrix);
    const count = distances.length;
    let sum = 0, squares = 0;
    for (const value of distances) {
        sum += value;
        squares += value * value;
    }
    const sorted = distances.slice().sort();
    const p95 = sorted[Math.max(0, Math.ceil(count * .95) - 1)];
    const scale = Math.max(p95, .0001);
    const colors = new Float32Array(count * 3);
    const low = new THREE.Color(0x4a83ff), mid = new THREE.Color(0x6de2cf), high = new THREE.Color(0xff667a);
    const color = new THREE.Color();
    for (let i = 0; i < count; i++) {
        const weight = Math.min(1, distances[i] / scale);
        if (weight <= .5) color.lerpColors(low, mid, weight * 2);
        else color.lerpColors(mid, high, weight * 2 - 1);
        color.toArray(colors, i * 3);
    }
    return {
        transform: matrix.toArray(),
        colors,
        stats: {
            mean: sum / count, rms: Math.sqrt(squares / count), p95, max: sorted[count - 1],
            scale, vertexCount: count, registrationRms: rms, registrationPairs: pairCount,
        },
    };
}

export type ScanComparison = ReturnType<typeof compareScans>;
