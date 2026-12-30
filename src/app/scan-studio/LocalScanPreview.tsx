"use client";
import { useTranslation } from "@/lib/i18n";
import { scanStudioText } from "@/lib/i18n/scan-studio";
import UiNode from "@/lib/i18n/UiNode";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { PLYLoader } from "three/examples/jsm/loaders/PLYLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { mountViewportAxes } from "@/lib/viewport-axes";
import { frameScanCamera, scanWheelScale, scanZoomAt } from "@/lib/scan-camera";
import { createCameraMotion, sampleCameraMotion } from "@/lib/cad-camera-motion";
import { experienceDuration } from "@/lib/experience-preferences";
import { prepareScanSurface, scanPreviewDirection } from "@/lib/cad-scan-surface";
import { analyzeMeshGeometry, type MeshIntakeStatus, type MeshTopologyMode } from "@/lib/mesh-quality";

export type ScanDirection = 'iso' | 'top' | 'bottom' | 'front' | 'left' | 'right';
const scanDirections: Record<ScanDirection, [number, number, number]> = {
    iso: [.65, -.7, 1], top: [0, -1e-6, 1], bottom: [0, -1e-6, -1],
    front: [0, -1, 0], left: [-1, 0, 0], right: [1, 0, 0],
};

export type LocalScanStats = {
    meshPoints: number;
    triangleCount: number;
    widthMm: number;
    heightMm: number;
    depthMm: number;
    invalidVertexCount: number;
    degenerateTriangleCount: number;
    boundaryEdgeCount: number | null;
    nonManifoldEdgeCount: number | null;
    topologyMode: MeshTopologyMode;
    unitHint: "plausible-mm" | "suspicious-small" | "suspicious-large";
    intakeStatus: MeshIntakeStatus;
    warnings: string[];
};

export default function LocalScanPreview({ file, onStats, frame, wireframe }: {
    file: File;
    onStats: (stats: LocalScanStats | null, error?: string) => void;
    frame: { view: ScanDirection };
    wireframe: boolean;
}) {
    const { locale } = useTranslation();
    const { webglFailed, parseFailed } = scanStudioText(locale);
    const hostRef = useRef<HTMLDivElement>(null);
    const fitRef = useRef<((view: ScanDirection, animate?: boolean) => void) | null>(null);
    const viewRef = useRef<ScanDirection>('iso');
    const renderRef = useRef<(() => void) | null>(null);
    const materialRef = useRef<THREE.MeshStandardMaterial | null>(null);
    const wireframeRef = useRef(false);

    useEffect(() => {
        const host = hostRef.current;
        if (!host) return;
        let renderer: THREE.WebGLRenderer;
        try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); }
        catch { onStats(null, webglFailed); return; }
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(38, 1, .01, 3000);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        host.appendChild(renderer.domElement);
        const axes = mountViewportAxes(host);
        camera.up.set(0, 0, 1);
        const controls = new OrbitControls(camera, renderer.domElement);
        // Animate changes of view separately so dragging always has immediate control.
        controls.enableDamping = false;
        controls.screenSpacePanning = true;
        scene.add(new THREE.HemisphereLight(0xffffff, 0x9f96a5, 2.1));
        const key = new THREE.DirectionalLight(0xffffff, 2.3);
        key.position.set(4, 6, 5);
        scene.add(key);
        const fill = new THREE.DirectionalLight(0xf0edff, 1.1);
        fill.position.set(-5, 2, -3);
        scene.add(fill);
        let geometry: THREE.BufferGeometry | null = null;
        let material: THREE.MeshStandardMaterial | null = null;
        let renderFrame = 0;
        let active = true;
        let manualView = false;
        let motion: { path: ReturnType<typeof createCameraMotion>; zoom: boolean } | null = null;
        let surface: THREE.Mesh | null = null;
        const onInput = () => { manualView = true; motion = null; };
        controls.addEventListener("start", onInput);

        function move(position: THREE.Vector3, target: THREE.Vector3, duration: number, zoom = false) {
            motion = duration ? { path: createCameraMotion(camera.position, controls.target, position, target, duration, performance.now()), zoom } : null;
            if (!motion) {
                camera.position.copy(position);
                controls.target.copy(target);
                controls.update();
            }
            requestRender();
        }
        function pointer(event: MouseEvent) {
            const rect = renderer.domElement.getBoundingClientRect();
            if (!rect.width || !rect.height) return null;
            return new THREE.Vector2(2 * (event.clientX - rect.left) / rect.width - 1,
                1 - 2 * (event.clientY - rect.top) / rect.height);
        }
        function wheel(event: WheelEvent) {
            if (!surface) return;
            // Intercept only wheel input. OrbitControls retains pinch, drag and pan.
            event.preventDefault();
            event.stopImmediatePropagation();
            const point = pointer(event);
            const scale = scanWheelScale(event, renderer.domElement.clientHeight);
            if (!point || scale === 1) return;
            manualView = true;
            const radius = motion?.zoom ? motion.path.toRadius : controls.getDistance();
            const distance = THREE.MathUtils.clamp(radius * scale, controls.minDistance, controls.maxDistance);
            const next = scanZoomAt(camera, controls.target, point.x, point.y, distance);
            move(next.position, next.target, Math.min(120, experienceDuration("camera")), true);
        }
        function focusSurface(event: MouseEvent) {
            if (!surface || event.button !== 0) return;
            const point = pointer(event);
            if (!point) return;
            const ray = new THREE.Raycaster();
            ray.setFromCamera(point, camera);
            const hit = ray.intersectObject(surface, false)[0];
            if (!hit) return;
            onInput();
            const position = camera.position.clone().sub(controls.target).add(hit.point);
            move(position, hit.point, experienceDuration("camera"));
        }
        renderer.domElement.addEventListener("wheel", wheel, { capture: true, passive: false });
        renderer.domElement.addEventListener("dblclick", focusSurface);

        function resize() {
            const width = host!.clientWidth || 1;
            const height = host!.clientHeight || 1;
            renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75, Math.sqrt(5_500_000 / (width * height))));
            renderer.setSize(width, height, false);
            const changed = camera.aspect !== width / height;
            camera.aspect = width / height;
            camera.updateProjectionMatrix();
            if (changed && !manualView) fitRef.current?.(viewRef.current);
            requestRender();
        }
        resize();
        const observer = new ResizeObserver(resize);
        observer.observe(host);

        async function load() {
            try {
                const buffer = await file.arrayBuffer();
                if (!active) return;
                geometry = file.name.toLowerCase().endsWith(".ply") ? new PLYLoader().parse(buffer) : new STLLoader().parse(buffer);
                const position = geometry.getAttribute("position");
                if (!position || position.count < 3) throw new Error("SCAN_GEOMETRY_MISSING");
                const quality = analyzeMeshGeometry(geometry);
                if (quality.invalidVertexCount > 0) throw new Error("SCAN_GEOMETRY_INVALID");
                geometry.computeBoundingBox();
                const size = geometry.boundingBox!.getSize(new THREE.Vector3());
                if (!Number.isFinite(size.x + size.y + size.z)) throw new Error("SCAN_GEOMETRY_INVALID");
                onStats({
                    meshPoints: position.count,
                    triangleCount: Math.floor((geometry.index?.count ?? position.count) / 3),
                    widthMm: size.x,
                    heightMm: size.y,
                    depthMm: size.z,
                    invalidVertexCount: quality.invalidVertexCount,
                    degenerateTriangleCount: quality.degenerateTriangleCount,
                    boundaryEdgeCount: quality.boundaryEdgeCount,
                    nonManifoldEdgeCount: quality.nonManifoldEdgeCount,
                    topologyMode: quality.topologyMode,
                    unitHint: quality.unitHint,
                    intakeStatus: quality.intakeStatus,
                    warnings: quality.warnings,
                });
                if (quality.intakeStatus === "reject") return;
                prepareScanSurface(geometry);
                geometry.center();
                geometry.computeBoundingSphere();
                const vertexColors = geometry.hasAttribute("color");
                material = new THREE.MeshStandardMaterial({ color: vertexColors ? 0xffffff : 0xd8d1c5,
                    roughness: .82, side: THREE.DoubleSide, vertexColors, wireframe: wireframeRef.current });
                materialRef.current = material;
                const mesh = new THREE.Mesh(geometry, material);
                scene.add(mesh);
                surface = mesh;
                const preview = scanPreviewDirection(geometry);
                fitRef.current = (view, animate = false) => {
                    manualView = false;
                    const direction = view === "iso" && preview ? preview : new THREE.Vector3(...scanDirections[view]);
                    const pose = camera.clone(), target = new THREE.Vector3();
                    if (!frameScanCamera(pose, target, direction, [mesh])) return;
                    controls.minDistance = Math.max(.01, pose.near * 4);
                    controls.maxDistance = pose.far * .45;
                    camera.near = pose.near;
                    camera.far = pose.far;
                    camera.updateProjectionMatrix();
                    move(pose.position, target, animate ? experienceDuration("camera") : 0);
                };
                fitRef.current(viewRef.current);
            } catch {
                if (active) onStats(null, parseFailed);
            }
        }
        void load();
        function render(time: number) {
            renderFrame = 0;
            if (!active || document.hidden) return;
            if (motion) {
                const sample = sampleCameraMotion(motion.path, time);
                camera.position.copy(sample.position);
                controls.target.copy(sample.target);
                if (sample.done) motion = null;
                else requestRender();
            }
            controls.update();
            renderer.render(scene, camera);
            axes.update(camera);
            renderer.domElement.dataset.renderedFaces = String(renderer.info.render.triangles);
            renderer.domElement.dataset.view = viewRef.current;
            renderer.domElement.dataset.wireframe = String(wireframeRef.current);
        }
        function requestRender() {
            if (active && !document.hidden && renderFrame === 0) renderFrame = requestAnimationFrame(render);
        }
        function visibility() {
            cancelAnimationFrame(renderFrame);
            renderFrame = 0;
            requestRender();
        }
        controls.addEventListener("change", requestRender);
        document.addEventListener("visibilitychange", visibility);
        renderRef.current = requestRender;
        return () => {
            active = false;
            document.removeEventListener("visibilitychange", visibility);
            cancelAnimationFrame(renderFrame);
            observer.disconnect();
            renderer.domElement.removeEventListener("wheel", wheel, true);
            renderer.domElement.removeEventListener("dblclick", focusSurface);
            controls.removeEventListener("change", requestRender);
            controls.removeEventListener("start", onInput);
            controls.dispose();
            geometry?.dispose();
            material?.dispose();
            materialRef.current = null;
            fitRef.current = null;
            renderRef.current = null;
            axes.dispose();
            renderer.dispose();
            renderer.forceContextLoss();
            renderer.domElement.remove();
        };
    }, [file, onStats, parseFailed, webglFailed]);
    useEffect(() => {
        viewRef.current = frame.view;
        fitRef.current?.(frame.view, true);
    }, [frame]);
    useEffect(() => {
        wireframeRef.current = wireframe;
        if (materialRef.current) materialRef.current.wireframe = wireframe;
        renderRef.current?.();
    }, [wireframe]);
    return <UiNode as="div" ref={hostRef} className="scan-canvas"/>;
}
