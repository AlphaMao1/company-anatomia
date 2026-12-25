import { ExplodedPartSpec } from '../schema/scene.js';

/**
 * Pure TypeScript 8-Connected Alpha Component Slicer & Auto-Fallback Verifier (A-12, A-20):
 * - Extracts connected components from a 100%-exploded master sheet RGBA buffer via queue-based BFS;
 * - Claims each connected component for its corresponding `ExplodedPartSpec` by nearest distance to
 *   the 100%-exploded part anchor (`leader_anchor_uv + explode_offset_uv`), making slicing immune to
 *   5-15px stylized contour drift;
 * - Automatically degrades to `fallback_dual_hotspots` mode whenever detected component count !==
 *   `expected_connected_components` (e.g. touching silhouettes or insufficient gap).
 */

export interface ExtractedPartComponent {
  readonly partId: string;
  readonly componentIndex: number;
  readonly pixelCount: number;
  readonly bboxPx: {
    readonly minX: number;
    readonly minY: number;
    readonly maxX: number;
    readonly maxY: number;
    readonly width: number;
    readonly height: number;
  };
  readonly centroidUv: readonly [number, number];
  /** Cropped RGBA sub-image of size (bboxPx.width × bboxPx.height × 4) containing ONLY this component's pixels */
  readonly croppedRgba: Uint8ClampedArray;
}

export type ConnectedComponentSliceResult =
  | {
      readonly mode: 'sliced_components';
      readonly detectedComponentCount: number;
      readonly expectedComponentCount: number;
      readonly componentsByPartId: Readonly<Record<string, ExtractedPartComponent>>;
      readonly orderedPartsDepthSorted: readonly ExplodedPartSpec[];
    }
  | {
      readonly mode: 'fallback_dual_hotspots';
      readonly detectedComponentCount: number;
      readonly expectedComponentCount: number;
      readonly reason: string;
    };

export interface ConnectedComponentSliceOptions {
  readonly alphaThreshold?: number;
  readonly minComponentPixels?: number;
}

interface RawBlob {
  readonly index: number;
  readonly pixelCount: number;
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly centroidX: number;
  readonly centroidY: number;
}

export function sliceExplodedMasterSheetByAlpha(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  parts: readonly ExplodedPartSpec[],
  expectedConnectedComponents: number,
  options?: ConnectedComponentSliceOptions,
): ConnectedComponentSliceResult {
  const alphaThreshold = options?.alphaThreshold ?? 18;
  const minComponentPixels =
    options?.minComponentPixels ?? Math.max(24, Math.floor(width * height * 0.00025));

  const totalPixels = width * height;
  if (rgba.length !== totalPixels * 4 || width <= 0 || height <= 0) {
    return {
      mode: 'fallback_dual_hotspots',
      detectedComponentCount: 0,
      expectedComponentCount: expectedConnectedComponents,
      reason: 'invalid_master_sheet_dimensions',
    };
  }

  const labels = new Int32Array(totalPixels);
  const queue = new Int32Array(totalPixels);
  const rawBlobs: RawBlob[] = [];
  let nextLabel = 1;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      const idx = rowOffset + x;
      if (labels[idx] !== 0) continue;
      if (rgba[idx * 4 + 3]! <= alphaThreshold) {
        labels[idx] = -1;
        continue;
      }

      const currentLabel = nextLabel++;
      labels[idx] = currentLabel;
      let head = 0;
      let tail = 0;
      queue[tail++] = idx;

      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let sumX = 0;
      let sumY = 0;
      let count = 0;

      while (head < tail) {
        const cur = queue[head++]!;
        const cy = Math.floor(cur / width);
        const cx = cur - cy * width;
        count++;
        sumX += cx;
        sumY += cy;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        // 8-neighborhood connectivity prevents diagonal 1px ink lines from splitting into fragments
        for (let dy = -1; dy <= 1; dy++) {
          const ny = cy + dy;
          if (ny < 0 || ny >= height) continue;
          const nRow = ny * width;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = cx + dx;
            if (nx < 0 || nx >= width) continue;
            const nIdx = nRow + nx;
            if (labels[nIdx] !== 0) continue;
            if (rgba[nIdx * 4 + 3]! > alphaThreshold) {
              labels[nIdx] = currentLabel;
              queue[tail++] = nIdx;
            } else {
              labels[nIdx] = -1;
            }
          }
        }
      }

      if (count >= minComponentPixels) {
        rawBlobs.push({
          index: currentLabel,
          pixelCount: count,
          minX,
          minY,
          maxX,
          maxY,
          centroidX: sumX / count,
          centroidY: sumY / count,
        });
      }
    }
  }

  if (
    rawBlobs.length !== expectedConnectedComponents ||
    rawBlobs.length !== parts.length
  ) {
    return {
      mode: 'fallback_dual_hotspots',
      detectedComponentCount: rawBlobs.length,
      expectedComponentCount: expectedConnectedComponents,
      reason: `connected_components_mismatch (detected=${rawBlobs.length}, expected=${expectedConnectedComponents})`,
    };
  }

  // Optimal 1-to-1 assignment (exact permutation min-distance search for K <= 8 parts, greedy fallback for >8)
  const targetUvs = parts.map((p): readonly [number, number] => [
    Math.min(0.98, Math.max(0.02, p.leader_anchor_uv[0] + p.explode_offset_uv[0])),
    Math.min(0.98, Math.max(0.02, p.leader_anchor_uv[1] + p.explode_offset_uv[1])),
  ]);
  const blobUvs = rawBlobs.map((b): readonly [number, number] => [
    (b.centroidX + 0.5) / width,
    (b.centroidY + 0.5) / height,
  ]);

  const assignment = matchPartsToBlobsMinDistance(targetUvs, blobUvs);
  const componentsByPartId: Record<string, ExtractedPartComponent> = {};

  for (let pIdx = 0; pIdx < parts.length; pIdx++) {
    const part = parts[pIdx]!;
    const blobIdx = assignment[pIdx]!;
    const blob = rawBlobs[blobIdx]!;
    const bw = blob.maxX - blob.minX + 1;
    const bh = blob.maxY - blob.minY + 1;
    const cropped = new Uint8ClampedArray(bw * bh * 4);

    for (let sy = blob.minY; sy <= blob.maxY; sy++) {
      const srcRow = sy * width;
      const dstRow = (sy - blob.minY) * bw;
      for (let sx = blob.minX; sx <= blob.maxX; sx++) {
        const srcIdx = srcRow + sx;
        if (labels[srcIdx] === blob.index) {
          const s4 = srcIdx * 4;
          const d4 = (dstRow + (sx - blob.minX)) * 4;
          cropped[d4] = rgba[s4]!;
          cropped[d4 + 1] = rgba[s4 + 1]!;
          cropped[d4 + 2] = rgba[s4 + 2]!;
          cropped[d4 + 3] = rgba[s4 + 3]!;
        }
      }
    }

    componentsByPartId[part.part_id] = {
      partId: part.part_id,
      componentIndex: blob.index,
      pixelCount: blob.pixelCount,
      bboxPx: {
        minX: blob.minX,
        minY: blob.minY,
        maxX: blob.maxX,
        maxY: blob.maxY,
        width: bw,
        height: bh,
      },
      centroidUv: blobUvs[blobIdx]!,
      croppedRgba: cropped,
    };
  }

  const orderedPartsDepthSorted = [...parts].sort(
    (a, b) => a.depth_sort_order - b.depth_sort_order,
  );

  return {
    mode: 'sliced_components',
    detectedComponentCount: rawBlobs.length,
    expectedComponentCount: expectedConnectedComponents,
    componentsByPartId,
    orderedPartsDepthSorted,
  };
}

function matchPartsToBlobsMinDistance(
  partTargetUvs: ReadonlyArray<readonly [number, number]>,
  blobUvs: ReadonlyArray<readonly [number, number]>,
): number[] {
  const k = partTargetUvs.length;
  const distSq = (p: readonly [number, number], b: readonly [number, number]) => {
    const dx = p[0] - b[0];
    const dy = p[1] - b[1];
    return dx * dx + dy * dy;
  };

  if (k <= 8) {
    let bestCost = Infinity;
    let bestPerm: number[] = Array.from({ length: k }, (_, i) => i);
    const used = new Uint8Array(k);
    const cur = new Array<number>(k).fill(0);

    function search(depth: number, costSoFar: number): void {
      if (costSoFar >= bestCost) return;
      if (depth === k) {
        bestCost = costSoFar;
        bestPerm = [...cur];
        return;
      }
      for (let j = 0; j < k; j++) {
        if (used[j]) continue;
        used[j] = 1;
        cur[depth] = j;
        search(depth + 1, costSoFar + distSq(partTargetUvs[depth]!, blobUvs[j]!));
        used[j] = 0;
      }
    }

    search(0, 0);
    return bestPerm;
  }

  // Greedy fallback for k > 8
  const used = new Set<number>();
  return partTargetUvs.map((pt) => {
    let bestJ = 0;
    let bestD = Infinity;
    for (let j = 0; j < k; j++) {
      if (used.has(j)) continue;
      const d = distSq(pt, blobUvs[j]!);
      if (d < bestD) {
        bestD = d;
        bestJ = j;
      }
    }
    used.add(bestJ);
    return bestJ;
  });
}

/**
 * Computes the screen pixel translation offset (dxPx, dyPx) to apply to a part extracted from
 * the 100%-exploded master sheet when rendered at `explodeRatio` in [0, 1].
 * - At explodeRatio = 1.0 (100% exploded): offset = (0, 0) (exact master sheet position, zero overlap)
 * - At explodeRatio = 0.0 (assembled): translates back by (-explode_offset_uv * sheetSize) so foreground
 *   parts smoothly cover background joints with ZERO occlusion holes!
 */
export function computeExplodedPartTranslationPx(
  part: ExplodedPartSpec,
  explodeRatio: number,
  sheetWidthPx: number,
  sheetHeightPx: number,
): { readonly dxPx: number; readonly dyPx: number } {
  const r = Math.max(0, Math.min(1, explodeRatio));
  const collapseFactor = 1 - r;
  return {
    dxPx: -part.explode_offset_uv[0] * sheetWidthPx * collapseFactor,
    dyPx: -part.explode_offset_uv[1] * sheetHeightPx * collapseFactor,
  };
}
