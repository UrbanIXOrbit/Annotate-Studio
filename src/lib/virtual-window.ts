/** Pure window math shared by the virtualized lists. */

export interface WindowRange {
  start: number;
  end: number;
  padTop: number;
  padBottom: number;
}

/** Cumulative offsets: `values[i]` is the top of row `i`. */
export function prefixSums(heights: readonly number[]): Float64Array {
  const values = new Float64Array(heights.length + 1);
  for (let index = 0; index < heights.length; index++) {
    values[index + 1] = values[index] + heights[index];
  }
  return values;
}

/** Rows intersecting [top, top + viewport), plus overscan on both sides. */
export function computeWindow(values: Float64Array, top: number, viewport: number, overscan: number): WindowRange {
  const count = values.length - 1;
  if (count <= 0) return { start: 0, end: 0, padTop: 0, padBottom: 0 };

  let low = 0;
  let high = count;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (values[mid + 1] <= top) low = mid + 1;
    else high = mid;
  }
  const first = Math.min(count, low);

  let last = first;
  const bottom = top + viewport;
  while (last < count && values[last] < bottom) last++;

  const start = Math.max(0, first - overscan);
  const end = Math.min(count, last + overscan);
  return {
    start,
    end,
    padTop: values[start],
    padBottom: values[count] - values[end],
  };
}
