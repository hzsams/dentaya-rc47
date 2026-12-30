import { Matrix4, Vector3, type Mesh, type PerspectiveCamera } from 'three';

/** Convert wheel lines/pages and high-resolution trackpad deltas to the same scale. */
export function scanWheelScale(event: Pick<WheelEvent, 'deltaMode' | 'deltaY' | 'ctrlKey'>, height: number) {
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : event.ctrlKey ? 6 : 1;
    const pixels = event.deltaY * unit;
    if (!Number.isFinite(pixels)) return 1;
    return Math.exp(Math.max(-.65, Math.min(.65, .0018 * pixels)));
}

/** Translate along the pointer ray without turning the camera. All surface
 * points on that ray stay under the cursor, even at different depths.
 * This needs no mesh traversal on a wheel event. x and y are NDC.
 */
export function scanZoomAt(camera: PerspectiveCamera, target: Vector3, x: number, y: number, distance: number) {
    const current = camera.position.distanceTo(target);
    const extent = Math.tan(camera.getEffectiveFOV() * Math.PI / 360);
    const lateral = new Vector3(x * camera.aspect * extent, y * extent, 0)
        .applyQuaternion(camera.quaternion).multiplyScalar(current - distance);
    const next = target.clone().add(lateral);
    return {
        position: camera.position.clone().sub(target).setLength(distance).add(next),
        target: next,
    };
}

/**
 * Fit the actual positioned scan vertices to a symmetric perspective frustum.
 * For a point in camera axes, |x - cx| <= kx * (distance - z) bounds cx
 * from each side. Intersect those intervals in x and y in one pass. A sphere
 * fit wastes most of the viewport on shallow arches and offset pairs.
 *
 * No mesh positions, indices, markers or registration transforms are edited.
 */
export function frameScanCamera(camera: PerspectiveCamera, target: Vector3, direction: Vector3,
    meshes: readonly Mesh[], fill = .86) {
    if (!Number.isFinite(fill) || fill <= 0 || fill >= 1 || !direction.lengthSq()) return false;
    const ky = Math.tan(camera.getEffectiveFOV() * Math.PI / 360) * fill;
    const kx = ky * camera.aspect;
    if (!(kx > 0 && ky > 0 && Number.isFinite(kx))) return false;
    const rotation = new Matrix4().lookAt(direction, new Vector3(), camera.up);
    const inverse = rotation.clone().transpose();
    let left = Infinity, bottom = Infinity, back = Infinity;
    let right = -Infinity, top = -Infinity, front = -Infinity;
    for (const mesh of meshes) {
        if (!mesh.visible) continue;
        const points = mesh.geometry.getAttribute('position');
        if (!points || !points.count) continue;
        mesh.updateWorldMatrix(true, false);
        const m = new Matrix4().multiplyMatrices(inverse, mesh.matrixWorld).elements;
        for (let i = 0; i < points.count; i++) {
            const px = points.getX(i), py = points.getY(i), pz = points.getZ(i);
            const x = m[0] * px + m[4] * py + m[8] * pz + m[12];
            const y = m[1] * px + m[5] * py + m[9] * pz + m[13];
            const z = m[2] * px + m[6] * py + m[10] * pz + m[14];
            left = Math.min(left, x - kx * z);
            right = Math.max(right, x + kx * z);
            bottom = Math.min(bottom, y - ky * z);
            top = Math.max(top, y + ky * z);
            back = Math.min(back, z);
            front = Math.max(front, z);
        }
    }
    if (!Number.isFinite(front + back + left + right + bottom + top)) return false;
    const mid = (front + back) * .5;
    const depth = Math.max((right - left) / (2 * kx), (top - bottom) / (2 * ky),
        front + Math.max(.05, .05 * (front - back)));
    const x = (left + right) * .5, y = (bottom + top) * .5;
    target.set(x, y, mid).applyMatrix4(rotation);
    camera.position.set(x, y, depth).applyMatrix4(rotation);
    camera.near = Math.max(.00001, (depth - front) / 2500);
    camera.far = Math.max(100, (depth - back) * 100);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    return true;
}
