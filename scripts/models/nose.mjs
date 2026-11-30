// In plan, a broad circular bow meets each corner circle on a common tangent.
// At 15 degrees the existing bumper widths put the start of each corner about
// 90 mm behind the centre. The other end of the circle is tangent to the flank.
export function noseOutline(halfWidth, radius) {
  const angle = Math.PI / 12;
  const cornerX = halfWidth - radius;
  const joinX = cornerX + radius * Math.sin(angle);
  const bowRadius = joinX / Math.sin(angle);
  const joinDepth = joinX * Math.tan(angle / 2);
  function depth(u) {
    const x = Math.min(1, Math.abs(u)) * halfWidth;
    if (x <= joinX) return bowRadius - Math.sqrt(bowRadius ** 2 - x ** 2);
    return joinDepth + radius * Math.cos(angle) - Math.sqrt(Math.max(0, radius ** 2 - (x - cornerX) ** 2));
  }
  return { depth, joinU: joinX / halfWidth };
}

// In side view, fit a circle tangent to the actual hood at startZ and to
// the raked bumper below it. Both panels sample this same arc at their seam.
export function hoodRoundover(startZ, startY, slope, faceZ, faceY, rake) {
  const hoodAngle = Math.atan(-slope);
  const faceAngle = Math.atan2(1, rake);
  const sinHood = Math.sin(hoodAngle), cosHood = Math.cos(hoodAngle);
  const cosFace = Math.cos(faceAngle);
  const radius = (faceZ - startZ + (faceY - startY) * rake) /
    (Math.sin(faceAngle) - sinHood + (cosFace - cosHood) * rake);
  const endY = startY + radius * (cosFace - cosHood);
  return y => {
    if (y <= endY) return faceZ + (faceY - y) * rake;
    const cos = Math.min(1, cosHood + (y - startY) / radius);
    return startZ + radius * (Math.sqrt(1 - cos * cos) - sinHood);
  };
}
