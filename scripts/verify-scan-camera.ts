import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { createCameraMotion, sampleCameraMotion } from '../src/lib/cad-camera-motion';
import { scanWheelScale, scanZoomAt } from '../src/lib/scan-camera';

const wheel = (deltaY: number, deltaMode = 0, ctrlKey = false) =>
    scanWheelScale({ deltaY, deltaMode, ctrlKey }, 480);
assert.equal(wheel(3, 1), wheel(48));
assert.equal(wheel(.5, 2), wheel(240));
assert.equal(wheel(-3, 0, true), wheel(-18));
assert.ok(wheel(-.01) < 1 && wheel(.01) > 1);
assert.equal(wheel(Number.NaN), 1);
assert.ok(wheel(999999) < 2);

let checks = 0;
for (const aspect of [9 / 16, 16 / 9, 2.4]) {
    const camera = new PerspectiveCamera(38, aspect, .001, 5000);
    const target = new Vector3(3, -5, 1);
    camera.position.set(24, -38, 122);
    camera.up.set(0, 0, 1);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    for (const [x, y] of [[0, 0], [.85, -.72], [-.46, .94]]) {
        const ray = new Vector3(x, y, 0).unproject(camera).sub(camera.position);
        for (const factor of [wheel(120), wheel(-100)]) {
            const distance = camera.position.distanceTo(target) * factor;
            const next = scanZoomAt(camera, target, x, y, distance);
            const motion = createCameraMotion(camera.position, target, next.position, next.target, 120, 0);
            for (const time of [0, 30, 60, 120]) {
                const pose = sampleCameraMotion(motion, time);
                const frame = camera.clone();
                frame.position.copy(pose.position);
                frame.lookAt(pose.target);
                frame.updateMatrixWorld();
                for (const depth of [80, 170]) {
                    const projected = ray.clone().setLength(depth).add(camera.position).project(frame);
                    assert.ok(Math.hypot(projected.x - x, projected.y - y) < 1e-10);
                    checks++;
                }
                assert.equal(pose.done, time === 120);
                if (pose.done) assert.ok(Math.abs(frame.position.distanceTo(pose.target) - distance) < 1e-9);
            }
        }
    }
}
console.log('PASS scan wheel normalization and cursor projection checks', checks);
