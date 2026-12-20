// Shared scene / camera constants so hand mapping matches the rendered viewport 1:1.
export const CAMERA_Z = 14;
export const CAMERA_FOV = 50;
export const TAN_HALF_FOV = Math.tan((CAMERA_FOV * Math.PI) / 360);

/** Half-height of the visible frustum at world depth `z` (camera looks down -Z from CAMERA_Z). */
export function halfHeightAt(z: number): number {
  return (CAMERA_Z - z) * TAN_HALF_FOV;
}

export function viewportAspect(): number {
  return window.innerWidth / Math.max(window.innerHeight, 1);
}

/** Maps normalized screen coords (0..1, y down) to world XY on the z = 0 plane. */
export function screenToWorld(nx: number, ny: number, out: { x: number; y: number }) {
  const hh = halfHeightAt(0);
  const hw = hh * viewportAspect();
  out.x = (nx - 0.5) * 2 * hw;
  out.y = (0.5 - ny) * 2 * hh;
  return out;
}
