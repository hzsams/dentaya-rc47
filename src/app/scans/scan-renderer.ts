import { mountViewportAxes } from "@/lib/viewport-axes";
import type * as THREE from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

/** Render while orbiting or damping. An idle viewer should submit no draws. */
export function mountScanRenderer(container: HTMLElement, renderer: THREE.WebGLRenderer,
    controls: OrbitControls, scene: THREE.Scene, camera: THREE.PerspectiveCamera, refreshTheme: () => void) {
    let pending = 0, disposed = false;
    const axes = mountViewportAxes(container);
    Object.assign(renderer.domElement.style, { display: "block", width: "100%", height: "100%" });
    function request() {
        if (!disposed && !pending && !document.hidden) pending = requestAnimationFrame(draw);
    }
    function draw() {
        pending = 0;
        if (disposed || document.hidden) return;
        controls.update();
        renderer.render(scene, camera);
        axes.update(camera);
        const triangles = String(renderer.info.render.triangles);
        if (renderer.domElement.dataset.renderedFaces !== triangles) renderer.domElement.dataset.renderedFaces = triangles;
        if (controls.autoRotate) request();
    }
    function visibility() {
        if (document.hidden) {
            cancelAnimationFrame(pending);
            pending = 0;
        } else request();
    }
    function resize() {
        const width = Math.max(1, container.clientWidth), height = Math.max(1, container.clientHeight);
        const density = Math.min(window.devicePixelRatio || 1, 1.75, Math.sqrt(5_500_000 / (width * height)));
        if (renderer.getPixelRatio() !== density) renderer.setPixelRatio(density);
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        request();
    }
    function theme() {
        refreshTheme();
        request();
    }
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    controls.addEventListener("change", request);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("dentaya-theme-change", theme);
    resize();
    return {
        request,
        fit(direction: THREE.Vector3, radius: number, halfSpacing = 0) {
            const vertical = camera.getEffectiveFOV() * Math.PI / 360;
            const horizontal = Math.atan(Math.tan(vertical) * camera.aspect);
            const distance = 1.04 * Math.max(radius / Math.sin(vertical),
                (radius + halfSpacing * Math.cos(horizontal)) / Math.sin(horizontal));
            controls.target.set(0, 0, 0);
            camera.position.copy(direction).normalize().multiplyScalar(distance);
            camera.far = Math.max(camera.far, distance + 4 * radius);
            camera.updateProjectionMatrix();
            controls.update();
            request();
        },
        dispose() {
            disposed = true;
            cancelAnimationFrame(pending);
            axes.dispose();
            observer.disconnect();
            controls.removeEventListener("change", request);
            document.removeEventListener("visibilitychange", visibility);
            window.removeEventListener("dentaya-theme-change", theme);
        },
    };
}
