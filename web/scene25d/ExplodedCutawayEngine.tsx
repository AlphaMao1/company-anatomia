import React, { useEffect, useMemo, useRef, useState } from 'react';
import { S6UnitCapsule } from '../../src/schema/scene.js';
import { computeS6DrawingNormalizedRect } from '../../src/stage2/s5Anchors.js';
import { ThemeId } from '../lib/colorTokens.js';
import {
  computeExplodedPartTranslationPx,
  ConnectedComponentSliceResult,
  sliceExplodedMasterSheetByAlpha,
} from './connectedComponents.js';
import {
  buildDualSkinPartBitmap,
  DualSkinCachedPartBitmap,
  renderProceduralAssembledSheet,
  renderProceduralExplodedMasterSheet,
} from './proceduralCutawaySheet.js';
import {
  LeaderCalloutItem,
  LeaderLineOverlay,
} from '../components/common/LeaderLineOverlay.js';

export interface ExplodedCutawayEngineProps {
  readonly capsule: S6UnitCapsule;
  readonly theme: ThemeId;
  readonly explodeRatio: number;
  readonly selectedPartId: string | null;
  readonly hoveredPartId: string | null;
  readonly partCostLabelsById: Readonly<Record<string, string>>;
  readonly onHoverPart: (partId: string | null) => void;
  readonly onSelectPart: (partId: string | null) => void;
}

const SHEET_W = 880;
const SHEET_H = 620;

interface ContentBbox {
  readonly minX: number;
  readonly minY: number;
  readonly width: number;
  readonly height: number;
}

interface CachedCapsuleBundle {
  readonly capsuleId: string;
  readonly sliceResult: ConnectedComponentSliceResult;
  readonly partBitmaps: Readonly<Record<string, DualSkinCachedPartBitmap>>;
  /** Pre-cached full-sheet assembled & exploded bitmaps for seamless fallback dual-hotspot rendering (B2) */
  readonly fallbackAssembledSheet: DualSkinCachedPartBitmap | null;
  readonly fallbackExplodedSheet: DualSkinCachedPartBitmap | null;
  /** Tight union bounding box across 0% and 100% poses so artwork fills >= 45-55% of drawing pane (B8) */
  readonly contentBbox: ContentBbox;
}

const capsuleBitmapCache = new Map<string, CachedCapsuleBundle>();

function computeAlphaBbox(rgba: Uint8ClampedArray, w: number, h: number): ContentBbox {
  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  let found = false;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (rgba[(y * w + x) * 4 + 3]! > 8) {
        found = true;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (!found) {
    return { minX: 0, minY: 0, width: w, height: h };
  }
  const pad = 14;
  const x0 = Math.max(0, minX - pad);
  const y0 = Math.max(0, minY - pad);
  const x1 = Math.min(w, maxX + pad);
  const y1 = Math.min(h, maxY + pad);
  return {
    minX: x0,
    minY: y0,
    width: Math.max(32, x1 - x0),
    height: Math.max(32, y1 - y0),
  };
}

/**
 * Computes tight viewport transform fitting `contentBbox` (not empty margins!) cleanly into the
 * shared S6 drawing-pane sub-rectangle right of the left-locked leader lane (B1, B8).
 */
function computeStageFitTransform(
  boxW: number,
  boxH: number,
  contentBbox: ContentBbox,
): {
  readonly fitScale: number;
  readonly originX: number;
  readonly originY: number;
  readonly drawLeft: number;
  readonly drawTop: number;
  readonly drawW: number;
  readonly drawH: number;
} {
  const normRect = computeS6DrawingNormalizedRect(boxW, boxH);
  const drawLeft = normRect.x * boxW;
  const drawTop = normRect.y * boxH;
  const drawW = normRect.w * boxW;
  const drawH = normRect.h * boxH;

  const fitScale = Math.min(drawW / contentBbox.width, drawH / contentBbox.height);
  const scaledW = contentBbox.width * fitScale;
  const scaledH = contentBbox.height * fitScale;
  const originX = drawLeft + (drawW - scaledW) * 0.5 - contentBbox.minX * fitScale;
  const originY = drawTop + (drawH - scaledH) * 0.5 - contentBbox.minY * fitScale;

  return { fitScale, originX, originY, drawLeft, drawTop, drawW, drawH };
}

/**
 * Tier-2 S6 One-Shot Exploded 2.5D Cutaway Engine (A-12, A-20, A-21, B-01, B2, B8):
 * - Runs 8-connected alpha BFS connected-component slicing on the 100%-exploded master sheet;
 * - Caches dual-skin (`studio` & `codex`) `OffscreenCanvas` paper-multiplied `ImageBitmap`s (ZERO CSS `mix-blend-mode`);
 * - Fits the tight union artwork bounding box into the drawing pane (>= 45% fill, museum-grade scale!);
 * - Translates parts smoothly along `-explode_offset_uv * (1 - explodeRatio)` in `depth_sort_order`
 *   for 0%..100% genuine mating overlap with ZERO occlusion holes;
 * - When `detectedComponentCount !== expected_connected_components`, seamlessly degrades to pre-cached
 *   dual-sheet crossfade (`assembled` <-> `exploded`) with interactive numbered hotspots & BOM sync (B2!).
 */
export const ExplodedCutawayEngine: React.FC<ExplodedCutawayEngineProps> = ({
  capsule,
  theme,
  explodeRatio,
  selectedPartId,
  hoveredPartId,
  partCostLabelsById,
  onHoverPart,
  onSelectPart,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({ w: 560, h: 480 });
  const [bundle, setBundle] = useState<CachedCapsuleBundle | null>(
    () => capsuleBitmapCache.get(capsule.capsule_id) ?? null,
  );

  // Build & cache connected-component sliced dual-skin ImageBitmaps (+ dual-sheet fallback bitmaps)
  useEffect(() => {
    let cancelled = false;
    const hit = capsuleBitmapCache.get(capsule.capsule_id);
    if (hit) {
      setBundle(hit);
      return undefined;
    }

    (async () => {
      const { imageData: explodedImg } = renderProceduralExplodedMasterSheet(
        capsule,
        SHEET_W,
        SHEET_H,
      );
      const sliceRes = sliceExplodedMasterSheetByAlpha(
        explodedImg.data,
        SHEET_W,
        SHEET_H,
        capsule.parts,
        capsule.expected_connected_components,
      );

      const partBitmaps: Record<string, DualSkinCachedPartBitmap> = {};
      let fallbackAssembledSheet: DualSkinCachedPartBitmap | null = null;
      let fallbackExplodedSheet: DualSkinCachedPartBitmap | null = null;

      let unionMinX = SHEET_W;
      let unionMinY = SHEET_H;
      let unionMaxX = 0;
      let unionMaxY = 0;

      if (sliceRes.mode === 'sliced_components') {
        await Promise.all(
          Object.values(sliceRes.componentsByPartId).map(async (comp) => {
            const bm = await buildDualSkinPartBitmap(
              comp.partId,
              comp.bboxPx.minX,
              comp.bboxPx.minY,
              comp.bboxPx.width,
              comp.bboxPx.height,
              comp.croppedRgba,
            );
            partBitmaps[comp.partId] = bm;

            // Expand union bbox across BOTH 100% exploded pose and 0% assembled pose
            const partSpec = capsule.parts.find((p) => p.part_id === comp.partId);
            const t0 = partSpec
              ? computeExplodedPartTranslationPx(partSpec, 0, SHEET_W, SHEET_H)
              : { dxPx: 0, dyPx: 0 };
            unionMinX = Math.min(unionMinX, comp.bboxPx.minX, comp.bboxPx.minX + t0.dxPx);
            unionMinY = Math.min(unionMinY, comp.bboxPx.minY, comp.bboxPx.minY + t0.dyPx);
            unionMaxX = Math.max(
              unionMaxX,
              comp.bboxPx.minX + comp.bboxPx.width,
              comp.bboxPx.minX + comp.bboxPx.width + t0.dxPx,
            );
            unionMaxY = Math.max(
              unionMaxY,
              comp.bboxPx.minY + comp.bboxPx.height,
              comp.bboxPx.minY + comp.bboxPx.height + t0.dyPx,
            );
          }),
        );
      } else {
        // Automatic fallback_dual_hotspots mode (B2): render & pre-cache dual-skin assembled + exploded sheets!
        const { imageData: assembledImg } = renderProceduralAssembledSheet(
          capsule,
          SHEET_W,
          SHEET_H,
        );
        const [asmBm, expBm] = await Promise.all([
          buildDualSkinPartBitmap(
            `${capsule.capsule_id}_fallback_assembled`,
            0,
            0,
            SHEET_W,
            SHEET_H,
            assembledImg.data,
          ),
          buildDualSkinPartBitmap(
            `${capsule.capsule_id}_fallback_exploded`,
            0,
            0,
            SHEET_W,
            SHEET_H,
            explodedImg.data,
          ),
        ]);
        fallbackAssembledSheet = asmBm;
        fallbackExplodedSheet = expBm;

        const bExp = computeAlphaBbox(explodedImg.data, SHEET_W, SHEET_H);
        const bAsm = computeAlphaBbox(assembledImg.data, SHEET_W, SHEET_H);
        unionMinX = Math.min(bExp.minX, bAsm.minX);
        unionMinY = Math.min(bExp.minY, bAsm.minY);
        unionMaxX = Math.max(bExp.minX + bExp.width, bAsm.minX + bAsm.width);
        unionMaxY = Math.max(bExp.minY + bExp.height, bAsm.minY + bAsm.height);
      }

      const pad = 16;
      const contentBbox: ContentBbox =
        unionMaxX > unionMinX && unionMaxY > unionMinY
          ? {
              minX: Math.max(0, unionMinX - pad),
              minY: Math.max(0, unionMinY - pad),
              width: Math.min(SHEET_W, unionMaxX - unionMinX + pad * 2),
              height: Math.min(SHEET_H, unionMaxY - unionMinY + pad * 2),
            }
          : { minX: 0, minY: 0, width: SHEET_W, height: SHEET_H };

      const created: CachedCapsuleBundle = {
        capsuleId: capsule.capsule_id,
        sliceResult: sliceRes,
        partBitmaps,
        fallbackAssembledSheet,
        fallbackExplodedSheet,
        contentBbox,
      };
      capsuleBitmapCache.set(capsule.capsule_id, created);
      if (!cancelled) {
        setBundle(created);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [capsule]);

  // Responsive container observer (verifies >= 360px net drawing width at 1280/1440/1920, A-21)
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r && r.width > 0 && r.height > 0) {
        setBoxSize({ w: Math.round(r.width), h: Math.round(r.height) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const activeFocusPartId = hoveredPartId ?? selectedPartId;

  const fit = useMemo(
    () =>
      computeStageFitTransform(
        boxSize.w,
        boxSize.h,
        bundle?.contentBbox ?? { minX: 0, minY: 0, width: SHEET_W, height: SHEET_H },
      ),
    [boxSize.w, boxSize.h, bundle?.contentBbox],
  );

  // Draw depth-sorted pre-cached ImageBitmaps (or dual-sheet fallback crossfade + hotspots) at 60fps
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !bundle) return;
    const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    canvas.width = Math.max(1, Math.round(boxSize.w * dpr));
    canvas.height = Math.max(1, Math.round(boxSize.h * dpr));

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, boxSize.w, boxSize.h);

    const { fitScale, originX, originY, drawLeft, drawTop, drawW, drawH } = fit;
    const rcx = drawLeft + drawW * 0.5;
    const rcy = drawTop + drawH * 0.5;

    // Subtle Vitruvian ring & drafting crosshair in Codex manuscript theme
    if (theme === 'codex') {
      ctx.save();
      ctx.strokeStyle = 'rgba(158, 144, 118, 0.34)';
      ctx.lineWidth = 1;
      const rRing = Math.min(drawW, drawH) * 0.43;
      ctx.beginPath();
      ctx.arc(rcx, rcy, rRing, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Principal explode axis guide line projected through SHEET_W x SHEET_H so it runs dead-center along parts
    ctx.save();
    const rad = (capsule.explode_principal_axis_deg * Math.PI) / 180;
    const rawVx = Math.cos(rad) * SHEET_W;
    const rawVy = -Math.sin(rad) * SHEET_H;
    const vLen = Math.hypot(rawVx, rawVy) || 1;
    const ux = rawVx / vLen;
    const uy = rawVy / vLen;
    const axisSpan = Math.min(drawW, drawH) * 0.47;
    ctx.strokeStyle = theme === 'codex' ? 'rgba(154, 107, 47, 0.32)' : 'rgba(0, 71, 171, 0.2)';
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(rcx - ux * axisSpan, rcy - uy * axisSpan);
    ctx.lineTo(rcx + ux * axisSpan, rcy + uy * axisSpan);
    ctx.stroke();
    ctx.restore();

    if (bundle.sliceResult.mode === 'sliced_components') {
      for (const part of bundle.sliceResult.orderedPartsDepthSorted) {
        const bm = bundle.partBitmaps[part.part_id];
        if (!bm) continue;
        const { dxPx, dyPx } = computeExplodedPartTranslationPx(
          part,
          explodeRatio,
          SHEET_W,
          SHEET_H,
        );
        const drawX = originX + (bm.xPx + dxPx) * fitScale;
        const drawY = originY + (bm.yPx + dyPx) * fitScale;
        const drawWPart = bm.widthPx * fitScale;
        const drawHPart = bm.heightPx * fitScale;

        const isDimmed = activeFocusPartId !== null && activeFocusPartId !== part.part_id;
        ctx.save();
        ctx.globalAlpha = isDimmed ? 0.26 : 1.0;
        const imgSource = theme === 'codex' ? bm.codexSource : bm.studioSource;
        ctx.drawImage(imgSource as CanvasImageSource, drawX, drawY, drawWPart, drawHPart);

        if (activeFocusPartId === part.part_id) {
          ctx.strokeStyle = theme === 'codex' ? '#1D4E68' : '#0047AB';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([4, 3]);
          ctx.strokeRect(drawX - 3, drawY - 3, drawWPart + 6, drawHPart + 6);
        }
        ctx.restore();
      }
    } else {
      // Fallback dual-sheet crossfade + interactive numbered drafting hotspot reticles (B2)
      const asmBm = bundle.fallbackAssembledSheet;
      const expBm = bundle.fallbackExplodedSheet;
      const fullW = SHEET_W * fitScale;
      const fullH = SHEET_H * fitScale;

      if (asmBm && explodeRatio < 0.999) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - explodeRatio);
        const src = theme === 'codex' ? asmBm.codexSource : asmBm.studioSource;
        ctx.drawImage(src as CanvasImageSource, originX, originY, fullW, fullH);
        ctx.restore();
      }
      if (expBm && explodeRatio > 0.001) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, explodeRatio);
        const src = theme === 'codex' ? expBm.codexSource : expBm.studioSource;
        ctx.drawImage(src as CanvasImageSource, originX, originY, fullW, fullH);
        ctx.restore();
      }

      // Draw crisp interactive hotspot targets on top of crossfaded sheets
      capsule.parts.forEach((part, idx) => {
        const curU = part.leader_anchor_uv[0] + part.explode_offset_uv[0] * explodeRatio;
        const curV = part.leader_anchor_uv[1] + part.explode_offset_uv[1] * explodeRatio;
        const hx = originX + curU * SHEET_W * fitScale;
        const hy = originY + curV * SHEET_H * fitScale;
        const isFocus = activeFocusPartId === part.part_id;

        ctx.save();
        ctx.beginPath();
        ctx.arc(hx, hy, isFocus ? 16 : 13, 0, Math.PI * 2);
        ctx.fillStyle = isFocus
          ? theme === 'codex'
            ? '#1D4E68'
            : '#0047AB'
          : theme === 'codex'
            ? 'rgba(251, 249, 244, 0.92)'
            : 'rgba(255, 255, 255, 0.92)';
        ctx.fill();
        ctx.lineWidth = isFocus ? 2 : 1.5;
        ctx.strokeStyle = theme === 'codex' ? '#1D4E68' : '#0047AB';
        ctx.stroke();

        ctx.fillStyle = isFocus ? '#FFFFFF' : theme === 'codex' ? '#1D4E68' : '#0047AB';
        ctx.font = '700 11px ui-monospace, SFMono-Regular, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(idx + 1).padStart(2, '0'), hx, hy);
        ctx.restore();
      });
    }
  }, [bundle, boxSize, fit, theme, explodeRatio, activeFocusPartId, capsule]);

  // Compute safe-side (left) leader-line callout items tracking live part translation!
  const calloutItems = useMemo((): LeaderCalloutItem[] => {
    const { fitScale, originX, originY } = fit;
    return capsule.parts.map((part) => {
      const curSheetU = part.leader_anchor_uv[0] + part.explode_offset_uv[0] * explodeRatio;
      const curSheetV = part.leader_anchor_uv[1] + part.explode_offset_uv[1] * explodeRatio;
      const px = originX + curSheetU * SHEET_W * fitScale;
      const py = originY + curSheetV * SHEET_H * fitScale;

      return {
        id: part.part_id,
        title: part.label,
        metricBadge: partCostLabelsById[part.part_id] ?? '',
        anchorUv: [
          boxSize.w > 0 ? px / boxSize.w : 0.5,
          boxSize.h > 0 ? py / boxSize.h : 0.5,
        ],
        dockSide: 'left',
        active: activeFocusPartId === part.part_id,
        dimmed: activeFocusPartId !== null && activeFocusPartId !== part.part_id,
      };
    });
  }, [capsule.parts, explodeRatio, fit, boxSize, partCostLabelsById, activeFocusPartId]);

  const handleCanvasPointerMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!bundle) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const { fitScale, originX, originY } = fit;

    if (bundle.sliceResult.mode === 'sliced_components') {
      // Reverse depth order hit test (frontmost part wins)
      const rev = [...bundle.sliceResult.orderedPartsDepthSorted].reverse();
      for (const part of rev) {
        const bm = bundle.partBitmaps[part.part_id];
        if (!bm) continue;
        const { dxPx, dyPx } = computeExplodedPartTranslationPx(
          part,
          explodeRatio,
          SHEET_W,
          SHEET_H,
        );
        const x0 = originX + (bm.xPx + dxPx) * fitScale;
        const y0 = originY + (bm.yPx + dyPx) * fitScale;
        const w = bm.widthPx * fitScale;
        const h = bm.heightPx * fitScale;
        if (mx >= x0 && mx <= x0 + w && my >= y0 && my <= y0 + h) {
          onHoverPart(part.part_id);
          return;
        }
      }
      onHoverPart(null);
      return;
    }

    // Fallback dual-hotspot hit test (B2): nearest hotspot within 44px radius wins
    let bestPartId: string | null = null;
    let bestDist = 44;
    for (const part of capsule.parts) {
      const curU = part.leader_anchor_uv[0] + part.explode_offset_uv[0] * explodeRatio;
      const curV = part.leader_anchor_uv[1] + part.explode_offset_uv[1] * explodeRatio;
      const hx = originX + curU * SHEET_W * fitScale;
      const hy = originY + curV * SHEET_H * fitScale;
      const dist = Math.hypot(mx - hx, my - hy);
      if (dist <= bestDist) {
        bestDist = dist;
        bestPartId = part.part_id;
      }
    }
    onHoverPart(bestPartId);
  };

  const isFallbackMode = bundle?.sliceResult.mode === 'fallback_dual_hotspots';

  return (
    <div
      ref={containerRef}
      data-testid="s6-cutaway-canvas-pane"
      style={{
        position: 'relative',
        width: '100%',
        minWidth: 360,
        height: 490,
        backgroundColor: 'var(--surface)',
        backgroundImage: 'var(--paper-dot-bg)',
        backgroundSize: '16px 16px',
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius-card)',
        overflow: 'hidden',
      }}
    >
      {/* Top Diagnostic Mode Ribbon */}
      <div
        data-testid="s6-render-mode-ribbon"
        style={{
          position: 'absolute',
          top: 10,
          right: 12,
          zIndex: 14,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          fontSize: 11,
          color: 'var(--ink-secondary)',
          backgroundColor: 'color-mix(in srgb, var(--surface) 90%, transparent)',
          padding: '2px 8px',
          borderRadius: 'var(--radius-pill)',
          border: '1px solid var(--border)',
        }}
      >
        <span className="tabular-nums-mono">
          {isFallbackMode
            ? `双图热区降级态 (${bundle?.sliceResult.detectedComponentCount ?? 0}/${capsule.expected_connected_components} · 程序化双母图+热区就绪)`
            : `连通域切件 ${bundle?.sliceResult.detectedComponentCount ?? capsule.expected_connected_components}/${capsule.expected_connected_components} · OffscreenCanvas 缓存就绪`}
        </span>
      </div>

      <canvas
        ref={canvasRef}
        data-testid="s6-cutaway-canvas"
        onMouseMove={handleCanvasPointerMove}
        onMouseLeave={() => onHoverPart(null)}
        onClick={() => {
          if (hoveredPartId) {
            onSelectPart(selectedPartId === hoveredPartId ? null : hoveredPartId);
          }
        }}
        style={{
          width: '100%',
          height: '100%',
          display: 'block',
          cursor: hoveredPartId ? 'pointer' : 'default',
        }}
      />

      {/* Safe-side (left) 1px Engineering Leader Lines strictly away from right BOM ledger (A-21) */}
      <LeaderLineOverlay
        items={calloutItems}
        widthPx={boxSize.w}
        heightPx={boxSize.h}
        topSafeInsetPx={44}
        onHoverItem={onHoverPart}
      />
    </div>
  );
};
