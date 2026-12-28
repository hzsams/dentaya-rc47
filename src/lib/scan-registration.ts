import * as THREE from "three";
import { buildCadMeshBvh, createSurfaceDistanceQuery } from "./cad-mesh-bvh";
import { scanSurfaceRecord } from "./cad-scan-surface";

export type RegistrationResult = {
  matrix: THREE.Matrix4;
  rms: number;
  pairCount: number;
};

export function scanSurfaceQuery(reference: THREE.BufferGeometry) {
  if (!reference.hasAttribute("normal")) reference.computeVertexNormals();
  const record = scanSurfaceRecord(reference);
  if (!record.triangleCount) throw Error("Tarama yüzeyi hazır değil.");
  return createSurfaceDistanceQuery(buildCadMeshBvh(record, { split: "midpoint", leafSize: 16 }));
}

// ICP estimates a rigid preview from a bounded set of moving points. Every
// match searches the complete reference surface. Report the residual of the
// returned transform, including a final pass after the last adjustment.
export function rigidRegisterGeometry(
  reference: THREE.BufferGeometry,
  moving: THREE.BufferGeometry,
  iterations = 5,
  project = scanSurfaceQuery(reference),
): RegistrationResult {
  const movingPoints = sampleGeometry(moving, 3500);
  const bounds = new THREE.Box3().setFromBufferAttribute(reference.getAttribute("position") as THREE.BufferAttribute);
  const maxDistance = Math.max(bounds.getSize(new THREE.Vector3()).length() * 0.12, 2);
  let matrix = new THREE.Matrix4();
  const current = new THREE.Vector3();
  const count = Number.isFinite(iterations) ? Math.max(0, Math.floor(iterations)) : 5;
  for (let pass = 0; ; pass++) {
    const source: THREE.Vector3[] = [];
    const target: THREE.Vector3[] = [];
    let squared = 0;
    for (const original of movingPoints) {
      const nearest = new THREE.Vector3();
      const distance = project(current.copy(original).applyMatrix4(matrix), nearest, maxDistance);
      if (!Number.isFinite(distance)) continue;
      source.push(original);
      target.push(nearest);
      squared += distance * distance;
    }
    if (source.length < 10) return { matrix: new THREE.Matrix4(), rms: Infinity, pairCount: 0 };
    const rms = Math.sqrt(squared / source.length);
    if (pass === count || rms < 1e-7) return { matrix, rms, pairCount: source.length };
    matrix = solveRigidHorn(source, target);
  }
}

// Unsigned distances are measured from every query vertex to actual triangles.
// A failed projection cannot stand in for a measured zero.
export function nearestDistanceField(
  reference: THREE.BufferGeometry,
  query: THREE.BufferGeometry,
  project = scanSurfaceQuery(reference),
  transform?: THREE.Matrix4,
) {
  const positions = query.getAttribute("position");
  const distances = new Float32Array(positions.count);
  const point = new THREE.Vector3();
  for (let i = 0; i < positions.count; i++) {
    point.fromBufferAttribute(positions, i);
    if (transform) point.applyMatrix4(transform);
    distances[i] = project(point);
    if (!Number.isFinite(distances[i])) throw Error("Tarama yüzeyi hazır değil.");
  }
  return distances;
}

function sampleGeometry(
  geometry: THREE.BufferGeometry,
  maxPoints: number
) {
  const position =
    geometry.getAttribute(
      "position"
    ) as THREE.BufferAttribute;

  const step =
    Math.max(
      1,
      Math.ceil(
        position.count /
          maxPoints
      )
    );

  const points:
    THREE.Vector3[] = [];

  for (
    let i = 0;
    i < position.count;
    i += step
  ) {
    points.push(
      new THREE.Vector3(
        position.getX(i),
        position.getY(i),
        position.getZ(i)
      )
    );
  }

  return points;
}

function solveRigidHorn(
  source:
    THREE.Vector3[],
  target:
    THREE.Vector3[]
) {
  const sourceCenter =
    centroid(source);

  const targetCenter =
    centroid(target);

  let sxx = 0;
  let sxy = 0;
  let sxz = 0;
  let syx = 0;
  let syy = 0;
  let syz = 0;
  let szx = 0;
  let szy = 0;
  let szz = 0;

  for (
    let i = 0;
    i < source.length;
    i++
  ) {
    const a =
      source[i]
        .clone()
        .sub(
          sourceCenter
        );

    const b =
      target[i]
        .clone()
        .sub(
          targetCenter
        );

    sxx += a.x * b.x;
    sxy += a.x * b.y;
    sxz += a.x * b.z;

    syx += a.y * b.x;
    syy += a.y * b.y;
    syz += a.y * b.z;

    szx += a.z * b.x;
    szy += a.z * b.y;
    szz += a.z * b.z;
  }

  const trace =
    sxx +
    syy +
    szz;

  const n = [
    [
      trace,
      syz - szy,
      szx - sxz,
      sxy - syx,
    ],
    [
      syz - szy,
      sxx - syy - szz,
      sxy + syx,
      szx + sxz,
    ],
    [
      szx - sxz,
      sxy + syx,
      -sxx + syy - szz,
      syz + szy,
    ],
    [
      sxy - syx,
      szx + sxz,
      syz + szy,
      -sxx - syy + szz,
    ],
  ];

  let q = [
    1,
    0,
    0,
    0,
  ];

  for (
    let iteration = 0;
    iteration < 24;
    iteration++
  ) {
    const next = [
      n[0][0] * q[0] +
        n[0][1] * q[1] +
        n[0][2] * q[2] +
        n[0][3] * q[3],

      n[1][0] * q[0] +
        n[1][1] * q[1] +
        n[1][2] * q[2] +
        n[1][3] * q[3],

      n[2][0] * q[0] +
        n[2][1] * q[1] +
        n[2][2] * q[2] +
        n[2][3] * q[3],

      n[3][0] * q[0] +
        n[3][1] * q[1] +
        n[3][2] * q[2] +
        n[3][3] * q[3],
    ];

    const norm =
      Math.hypot(
        ...next
      ) || 1;

    q =
      next.map(
        (value) =>
          value /
          norm
      );
  }

  const quaternion =
    new THREE.Quaternion(
      q[1],
      q[2],
      q[3],
      q[0]
    ).normalize();

  const rotation =
    new THREE.Matrix4().makeRotationFromQuaternion(
      quaternion
    );

  const rotatedCenter =
    sourceCenter
      .clone()
      .applyMatrix4(
        rotation
      );

  const translation =
    targetCenter
      .clone()
      .sub(
        rotatedCenter
      );

  const transform =
    rotation.clone();

  transform.setPosition(
    translation
  );

  return transform;
}

function centroid(
  points:
    THREE.Vector3[]
) {
  const center =
    new THREE.Vector3();

  for (
    const point of points
  ) {
    center.add(
      point
    );
  }

  return center.divideScalar(
    Math.max(
      points.length,
      1
    )
  );
}
