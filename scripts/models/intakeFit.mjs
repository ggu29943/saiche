// Contours in front view: [signed width fraction, height in metres]. At a
// common column, compare the highest point below to the lowest point above.
// The minimum gap between straight segments occurs at an endpoint of one.
function heightsAt(contour, x) {
  const heights = [];
  for (let i = 1; i < contour.length; i++) {
    const a = contour[i-1], b = contour[i];
    if (x < Math.min(a[0],b[0]) || x > Math.max(a[0],b[0])) continue;
    if (a[0] === b[0]) heights.push(a[1],b[1]);
    else heights.push(a[1] + (b[1]-a[1])*(x-a[0])/(b[0]-a[0]));
  }
  return heights;
}

function facingEdges(lower, upper) {
  const columns = new Set([...lower,...upper].map(([x])=>x));
  const pairs = [];
  for (const x of columns) {
    const low = heightsAt(lower,x), high = heightsAt(upper,x);
    if (low.length && high.length) pairs.push([Math.max(...low),Math.min(...high)]);
  }
  if (!pairs.length) throw new Error('Intake contours do not overlap in front view');
  return pairs;
}

// A prescribed scale grows from the original lower edge. If a splitter is
// supplied, seat the enlarged opening above it. With a grille above as well,
// solve for the largest height that leaves both specified clearances.
export function fitIntake(rim, { scale, splitter, bottomGap, grille, topGap }) {
  const bottom = Math.min(...rim.map(([,y])=>y));
  let shift = 0;
  if (splitter) {
    const floor = facingEdges(splitter,rim);
    // Allow one tenth of a millimetre for separate mesh quantization.
    const clearance = bottomGap + .0001;
    if (grille) {
      const ceiling = facingEdges(rim,grille);
      scale = Infinity;
      for (const [lip, low] of floor) for (const [high, upper] of ceiling) {
        if (high > low) scale = Math.min(scale,(upper-topGap-.0001-lip-clearance)/(high-low));
      }
    }
    shift = Math.max(...floor.map(([lip,low])=>lip+clearance-(bottom+scale*(low-bottom))));
  }
  if (!(scale >= 1 && Number.isFinite(scale))) throw new Error('Insufficient room to enlarge the intake');
  return y => bottom + (y-bottom)*scale + shift;
}
