import { PerspectiveCamera, type Camera, type PlaneGeometry } from 'three';

interface Gap { left: number; right: number }
interface Row { z: number; gaps: Gap[] }

// 规格未指定：海岸的海在 -Z 侧。从内陆向海扫描实际地形网格，找到一块
// 不含水、另外三面都高于 36 米的区域。只用它证明海被挡住，不能证明就照画。
// 36 米只限制可剔除的镜头高度，不改变海岸、雾或相机的可见距离。
export function seaOcclusion(terrain: PlaneGeometry, level: number) {
  const p = terrain.getAttribute('position');
  const { widthSegments: nx, heightSegments: nz } = terrain.parameters;
  const stride = nx + 1, ridge = level + 36;
  const rows: Row[] = [];
  const neverCull = () => false;
  dryRows: for (let j = nz; j >= 0; j--) {
    const start = j * stride;
    if (p.getY(start) <= ridge || p.getY(start + nx) <= ridge) break;
    const gaps: Gap[] = [];
    for (let i = 1; i < nx; i++) {
      if (p.getY(start + i) <= level + 1) break dryRows;
      if (p.getY(start + i) > ridge) continue;
      // A grid edge can block a ray only when both endpoints clear the eye.
      const left = p.getX(start + i - 1), right = p.getX(start + i + 1);
      const last = gaps[gaps.length - 1];
      if (last && last.right >= left) last.right = right;
      else gaps.push({ left, right });
    }
    if (j === nz && gaps.length) return neverCull;
    rows.push({ z: p.getZ(start), gaps });
  }

  if (rows.length < 2) return neverCull;
  rows.reverse();
  const minX = p.getX(0), maxX = p.getX(nx), minZ = p.getZ(0), maxZ = rows[rows.length - 1].z;
  const sx = nx / (maxX - minX), sz = nz / (maxZ - minZ);

  // A straight line to the sea has one constant dx / -dz. Intersect its
  // possible slopes through successive gaps, in every viewing direction.
  function hasSightline(x: number, z: number, index: number, lo: number, hi: number): boolean {
    const row = rows[index];
    if (!row || row.z >= z - 1) return true;
    const d = z - row.z;
    for (const gap of row.gaps) {
      const l = Math.max(lo, (gap.left - x) / d), r = Math.min(hi, (gap.right - x) / d);
      if (l <= r && hasSightline(x, z, index + 1, l, r)) return true;
    }
    return false;
  }

  return (camera: Camera) => {
    if (!(camera instanceof PerspectiveCamera) || camera.parent) return false;
    const e = camera.projectionMatrix.elements, { x, y, z } = camera.position;
    // Keep the complete near plane above dry land, even with a rolled camera.
    if (camera.near * Math.hypot(1, (1 + Math.abs(e[8])) / e[0], (1 + Math.abs(e[9])) / e[5]) >= 1
      || y >= ridge - 1 || x <= minX + 1 || x >= maxX - 1 || z <= rows[0].z + 1 || z >= maxZ - 1) return false;
    const lastX = Math.ceil((x + 1 - minX) * sx), lastZ = Math.ceil((z + 1 - minZ) * sz);
    for (let j = Math.floor((z - 1 - minZ) * sz); j <= lastZ; j++) {
      for (let i = Math.floor((x - 1 - minX) * sx); i <= lastX; i++) {
        if (p.getY(j * stride + i) >= y - 1) return false;
      }
    }
    return !hasSightline(x, z, 0, -Infinity, Infinity);
  };
}
