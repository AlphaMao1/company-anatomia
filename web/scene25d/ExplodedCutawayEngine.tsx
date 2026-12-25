import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { S6UnitCapsule } from '../../src/schema/scene.js';
import {
  S6_CANVAS_PANE_HEIGHT_PX,
  S6_MASTER_SHEET_H,
  S6_MASTER_SHEET_W,
  computeS6MasterSheetFitInPane,
} from '../../src/stage2/s5Anchors.js';
import { ThemeId } from '../lib/colorTokens.js';
import { computeExplodedPartTranslationPx } from './connectedComponents.js';
import {
  CachedCapsuleBundle,
  getOrCreateCapsuleBundleSync,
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

const SHEET_W = S6_MASTER_SHEET_W;
const SHEET_H = S6_MASTER_SHEET_H;

/**
 * Exact uniform aspect-preserving (880:620) transform shared identically with the 3D Match-Cut
 * solver (`computeS6TargetRectIn3DCanvas` in `src/stage2/s5Anchors.ts`), guaranteeing < 1px
 * screen-pixel alignment between the 3D end-frame and S6 2.5D first-frame at 1280/1440/1920px (B1).
 */
function computeStageFitTransform(boxW: number, boxH: number): {
  readonly fitScale: number;
  readonly originX: number;
  readonly originY: number;
  readonly drawLeft: number;
  readonly drawTop: number;
  readonly drawW: number;
  readonly drawH: number;
  readonly cardWidthPx: number;
} {
  const f = computeS6MasterSheetFitInPane(boxW, boxH);
  return {
    fitScale: f.fitScale,
    originX: f.sheetLeft,
    originY: f.sheetTop,
    drawLeft: f.drawLeft,
    drawTop: f.drawTop,
    drawW: f.drawW,
    drawH: f.drawH,
    cardWidthPx: f.cardWidthPx,
  };
}

/**
 * Tier-2 S6 One-Shot Exploded 2.5D Cutaway Engine (A-12, A-20, A-21, B-01, B2, B8, N1):
 * - Synchronously resolves cached dual-skin OffscreenCanvas / ImageBitmap bundles so Frame #1
 *   is NEVER blank and sizes/paints inside `useLayoutEffect` before browser composite!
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
  const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({
    w: 645,
    h: S6_CANVAS_PANE_HEIGHT_PX - 2,
  });

  // Synchronously obtain (or build & cache) dual-skin OffscreenCanvas bundle -> ZERO blank Frame #1 (N1)
  const bundle: CachedCapsuleBundle = useMemo(
    () => getOrCreateCapsuleBundleSync(capsule),
    [capsule],
  );

  // Measure actual inner container synchronously BEFORE first browser paint (`useLayoutEffect`, N1)
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;
    const syncSize = () => {
      const w = Math.round(el.clientWidth);
      const h = Math.round(el.clientHeight);
      if (w > 0 && h > 0) {
        setBoxSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    };
    syncSize();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r && r.width > 0 && r.height > 0) {
        const w = Math.round(r.width);
        const h = Math.round(r.height);
        setBoxSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const activeFocusPartId = hoveredPartId ?? selectedPartId;

  const fit = useMemo(
    () => computeStageFitTransform(boxSize.w, boxSize.h),
    [boxSize.w, boxSize.h],
  );

  // Paint depth-sorted cached OffscreenCanvas / ImageBitmaps synchronously BEFORE Frame #1 composite (`useLayoutEffect`)
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !bundle) return;
    const liveW = container && container.clientWidth > 0 ? Math.round(container.clientWidth) : boxSize.w;
    const liveH = container && container.clientHeight > 0 ? Math.round(container.clientHeight) : boxSize.h;
    const liveFit =
      liveW === boxSize.w && liveH === boxSize.h ? fit : computeStageFitTransform(liveW, liveH);

    const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    canvas.width = Math.max(1, Math.round(liveW * dpr));
    canvas.height = Math.max(1, Math.round(liveH * dpr));

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, liveW, liveH);

    const { fitScale, originX, originY, drawLeft, drawTop, drawW, drawH } = liveFit;
    const sheetW = SHEET_W * fitScale;
    const sheetH = SHEET_H * fitScale;
    const rcx = originX + sheetW * 0.5;
    const rcy = originY + sheetH * 0.5;

    // Frame SECTION A-A snugly around the aspect-locked 880x620 master sheet (with 20px top spec strip
    // & 10px bottom vernier margin) so the inked parts command >= 58%-72% of the SECTION A-A plate bbox
    // across 1280px, 1440px, and 1920px while preserving exact < 0.01px Match-Cut originX/originY!
    const plateLeft = Math.max(drawLeft, Math.floor(originX - 8));
    const plateTop = Math.max(drawTop, Math.floor(originY - 22));
    const plateW = Math.min(drawLeft + drawW - plateLeft, Math.ceil(sheetW + 16));
    const plateH = Math.min(drawTop + drawH - plateTop, Math.ceil(sheetH + 34));

    // 1. Live Engineering Blueprint Section Datum & Vernier Frame (painted outside alpha-sliced RGBA buffer!)
    ctx.save();
    const isCodex = theme === 'codex';
    const frameBorder = isCodex ? 'rgba(154, 107, 47, 0.36)' : 'rgba(0, 71, 171, 0.18)';
    const gridFine = isCodex ? 'rgba(158, 144, 118, 0.14)' : 'rgba(0, 71, 171, 0.065)';
    const cornerInk = isCodex ? '#1D4E68' : '#0047AB';

    // Subtle orthographic blueprint engineering grid inside active SECTION A-A plate
    const gridStep = Math.max(22, Math.round(44 * fitScale));
    ctx.beginPath();
    for (let gx = plateLeft; gx <= plateLeft + plateW; gx += gridStep) {
      ctx.moveTo(gx, plateTop);
      ctx.lineTo(gx, plateTop + plateH);
    }
    for (let gy = plateTop; gy <= plateTop + plateH; gy += gridStep) {
      ctx.moveTo(plateLeft, gy);
      ctx.lineTo(plateLeft + plateW, gy);
    }
    ctx.strokeStyle = gridFine;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Crisp outer technical plate boundary + 4-corner L-crop registration brackets
    ctx.strokeStyle = frameBorder;
    ctx.lineWidth = 1;
    ctx.strokeRect(plateLeft, plateTop, plateW, plateH);

    const brk = 10;
    ctx.strokeStyle = cornerInk;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (const [bx, by, sx, sy] of [
      [plateLeft, plateTop, 1, 1],
      [plateLeft + plateW, plateTop, -1, 1],
      [plateLeft, plateTop + plateH, 1, -1],
      [plateLeft + plateW, plateTop + plateH, -1, -1],
    ] as const) {
      ctx.moveTo(bx + sx * brk, by);
      ctx.lineTo(bx, by);
      ctx.lineTo(bx, by + sy * brk);
    }
    ctx.stroke();

    // Graduated Vernier Ruler Ticks along bottom & right technical plate borders
    ctx.beginPath();
    const tickCount = 20;
    for (let t = 1; t < tickCount; t++) {
      const tx = plateLeft + (plateW * t) / tickCount;
      const th = t % 5 === 0 ? 6 : 3;
      ctx.moveTo(tx, plateTop + plateH);
      ctx.lineTo(tx, plateTop + plateH - th);
    }
    for (let t = 1; t < 16; t++) {
      const ty = plateTop + (plateH * t) / 16;
      const tw = t % 4 === 0 ? 6 : 3;
      ctx.moveTo(plateLeft + plateW, ty);
      ctx.lineTo(plateLeft + plateW - tw, ty);
    }
    ctx.strokeStyle = isCodex ? 'rgba(107, 98, 84, 0.45)' : 'rgba(100, 116, 139, 0.42)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Subtle Vitruvian proportion ring & cardinal ticks (prominent in Codex, ultra-crisp blueprint arc in Studio)
    ctx.beginPath();
    const rRing = Math.min(sheetW, sheetH) * 0.44;
    ctx.arc(rcx, rcy, rRing, 0, Math.PI * 2);
    ctx.strokeStyle = isCodex ? 'rgba(154, 107, 47, 0.34)' : 'rgba(0, 71, 171, 0.11)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Section Plane & Axis Angle Engineering Stamp inside top-left of drawing plate
    ctx.fillStyle = isCodex ? '#594F41' : '#475569';
    ctx.font = '600 10px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const axisSign = capsule.explode_principal_axis_deg >= 0 ? '+' : '';
    ctx.fillText(
      `SECTION A-A · AXIS ${axisSign}${capsule.explode_principal_axis_deg}° · EXPLODE ${Math.round(explodeRatio * 100)}%`,
      plateLeft + 8,
      plateTop + 6,
    );
    ctx.restore();

    // Principal explode axis guide rail & part datum markers projected through SHEET_W x SHEET_H
    ctx.save();
    const rad = (capsule.explode_principal_axis_deg * Math.PI) / 180;
    const rawVx = Math.cos(rad) * SHEET_W;
    const rawVy = -Math.sin(rad) * SHEET_H;
    const vLen = Math.hypot(rawVx, rawVy) || 1;
    const ux = rawVx / vLen;
    const uy = rawVy / vLen;
    const axisSpan = Math.min(sheetW, sheetH) * 0.48;
    ctx.strokeStyle = isCodex ? 'rgba(154, 107, 47, 0.38)' : 'rgba(0, 71, 171, 0.24)';
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.15;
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

  // Compute safe-side (left) leader-line callout items anchored cleanly to each part's exposed
  // left/upper-left silhouette edge so 100%-exploded leaders route cleanly around sibling parts (MIN-4!)
  const calloutItems = useMemo((): LeaderCalloutItem[] => {
    const { fitScale, originX, originY } = fit;
    return capsule.parts.map((part) => {
      let px: number;
      let py: number;
      const bm =
        bundle.sliceResult.mode === 'sliced_components'
          ? bundle.partBitmaps[part.part_id]
          : undefined;
      if (bm) {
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
        // Bias upper-right exploded parts to their upper-left exposed silhouette rim so left-rail
        // horizontal leader lines travel through clean paper ABOVE lower-left sibling parts!
        const xFrac = part.explode_offset_uv[0] > 0.02 ? 0.24 : 0.16;
        const yFrac =
          part.explode_offset_uv[0] > 0.02
            ? part.explode_offset_uv[1] < 0
              ? 0.2
              : 0.78
            : part.explode_offset_uv[0] < -0.02
              ? part.explode_offset_uv[1] > 0
                ? 0.62
                : 0.34
              : 0.48;
        px = x0 + w * xFrac;
        py = y0 + h * yFrac;
      } else {
        const curSheetU = part.leader_anchor_uv[0] + part.explode_offset_uv[0] * explodeRatio;
        const curSheetV = part.leader_anchor_uv[1] + part.explode_offset_uv[1] * explodeRatio;
        px = originX + curSheetU * SHEET_W * fitScale;
        py = originY + curSheetV * SHEET_H * fitScale;
      }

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
  }, [capsule.parts, explodeRatio, fit, boxSize, partCostLabelsById, activeFocusPartId, bundle]);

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
        height: S6_CANVAS_PANE_HEIGHT_PX,
        boxSizing: 'border-box',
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
        cardWidthOverridePx={fit.cardWidthPx}
        topSafeInsetPx={44}
        onHoverItem={onHoverPart}
      />
    </div>
  );
};
