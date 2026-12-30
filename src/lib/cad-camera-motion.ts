import * as THREE from 'three';
export function createCameraMotion(position:THREE.Vector3,target:THREE.Vector3,toPosition:THREE.Vector3,toTarget:THREE.Vector3,duration:number,start:number){const from=position.clone().sub(target),to=toPosition.clone().sub(toTarget);return {fromTarget:target.clone(),toTarget:toTarget.clone(),direction:from.clone().normalize(),rotation:new THREE.Quaternion().setFromUnitVectors(from.clone().normalize(),to.clone().normalize()),fromRadius:Math.max(.01,from.length()),toRadius:Math.max(.01,to.length()),duration,start};}
export function sampleCameraMotion(motion:ReturnType<typeof createCameraMotion>,time:number){const t=motion.duration<=0?1:Math.min(1,Math.max(0,(time-motion.start)/motion.duration)),ease=1-Math.pow(1-t,3),target=motion.fromTarget.clone().lerp(motion.toTarget,ease),rotation=new THREE.Quaternion().slerp(motion.rotation,ease),direction=motion.direction.clone().applyQuaternion(rotation);return {position:target.clone().add(direction.multiplyScalar(THREE.MathUtils.lerp(motion.fromRadius,motion.toRadius,ease))),target,done:t===1};}

/** A homothety about the surface hit preserves the hit's screen coordinates. */
export function zoomAtSurface(position: THREE.Vector3, target: THREE.Vector3, hit: THREE.Vector3, delta: number, baseDistance?: number) {
  const current = Math.max(0.001, position.distanceTo(target));
  const distance = THREE.MathUtils.clamp((baseDistance ?? current) * Math.exp(THREE.MathUtils.clamp(delta,-320,320)*.00155), 2, 600);
  const scale = distance/current;
  const scalePoint = (v: THREE.Vector3) => v.clone().sub(hit).multiplyScalar(scale).add(hit);
  return { position: scalePoint(position), target: scalePoint(target) };
}

/** Translate the orbit centre by the rotation of its offset from the picked point.
 * Setting target directly to the hit would recenter it at the start of a drag. */
export function orbitAnchorOffset(target: THREE.Vector3, hit: THREE.Vector3, previous: THREE.Quaternion, now: THREE.Quaternion) {
  const rotation = now.clone().multiply(previous.clone().invert());
  const v = hit.clone().sub(target);
  return v.clone().sub(v.applyQuaternion(rotation));
}
