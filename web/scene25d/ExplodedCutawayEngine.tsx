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

import type { UiLang } from '../i18n/uiStrings.js';

export interface ExplodedCutawayEngineProps {
  readonly capsule: S6UnitCapsule;
  readonly theme: ThemeId;
  readonly lang?: UiLang;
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
  lang = 'zh',
  explodeRatio,
  selectedPartId,
  hoveredPartId,
  partCostLabelsById,
  onHoverPart,
  onSelectPart,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const backdropCanvasRef = useRef<HTMLCanvasElement | null>(null);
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

  // Paint backdrop blueprint plate (`s6-backdrop-canvas`) and pure part-only alpha slices (`s6-cutaway-canvas`)
  // synchronously BEFORE Frame #1 composite (`useLayoutEffect`) so both visual craft and pixel-level part gates
  // measure genuine part ink without frame/grid contamination (N1, MAJ-9, MAJ-10).
  useLayoutEffect(() => {
    const backdropCanvas = backdropCanvasRef.current;
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !bundle) return;
    const liveW = container && container.clientWidth > 0 ? Math.round(container.clientWidth) : boxSize.w;
    const liveH = container && container.clientHeight > 0 ? Math.round(container.clientHeight) : boxSize.h;
    const liveFit =
      liveW === boxSize.w && liveH === boxSize.h ? fit : computeStageFitTransform(liveW, liveH);

    const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    const backingW = Math.max(1, Math.round(liveW * dpr));
    const backingH = Math.max(1, Math.round(liveH * dpr));

    canvas.width = backingW;
    canvas.height = backingH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, liveW, liveH);

    const { fitScale, originX, originY, drawLeft, drawTop, drawW, drawH } = liveFit;
    const sheetW = SHEET_W * fitScale;
    const sheetH = SHEET_H * fitScale;
    canvas.setAttribute(
      'data-sheet-rect',
      `${originX.toFixed(2)},${originY.toFixed(2)},${sheetW.toFixed(2)},${sheetH.toFixed(2)}`,
    );
    const rcx = originX + sheetW * 0.5;
    const rcy = originY + sheetH * 0.5;

    // Frame SECTION A-A snugly around the aspect-locked 880x620 master sheet (with 20px top spec strip
    // & 10px bottom vernier margin) so the inked parts command >= 58%-72% of the SECTION A-A plate bbox
    // across 1280px, 1440px, and 1920px while preserving exact < 0.01px Match-Cut originX/originY!
    const plateLeft = Math.max(drawLeft, Math.floor(originX - 8));
    const plateTop = Math.max(drawTop, Math.floor(originY - 22));
    const plateW = Math.min(drawLeft + drawW - plateLeft, Math.ceil(sheetW + 16));
    const plateH = Math.min(drawTop + drawH - plateTop, Math.ceil(sheetH + 34));

    // 1. Live Engineering Blueprint Section Datum & Vernier Frame painted on dedicated backdrop canvas
    if (backdropCanvas) {
      backdropCanvas.width = backingW;
      backdropCanvas.height = backingH;
      const bgCtx = backdropCanvas.getContext('2d');
      if (bgCtx) {
        bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        bgCtx.clearRect(0, 0, liveW, liveH);
        bgCtx.save();
        const isCodex = theme === 'codex';
        const frameBorder = isCodex ? 'rgba(154, 107, 47, 0.36)' : 'rgba(0, 71, 171, 0.18)';
        const gridFine = isCodex ? 'rgba(158, 144, 118, 0.14)' : 'rgba(0, 71, 171, 0.065)';
        const cornerInk = isCodex ? '#1D4E68' : '#0047AB';

        // Subtle orthographic blueprint engineering grid inside active SECTION A-A plate
        const gridStep = Math.max(22, Math.round(44 * fitScale));
        bgCtx.beginPath();
        for (let gx = plateLeft; gx <= plateLeft + plateW; gx += gridStep) {
          bgCtx.moveTo(gx, plateTop);
          bgCtx.lineTo(gx, plateTop + plateH);
        }
        for (let gy = plateTop; gy <= plateTop + plateH; gy += gridStep) {
          bgCtx.moveTo(plateLeft, gy);
          bgCtx.lineTo(plateLeft + plateW, gy);
        }
        bgCtx.strokeStyle = gridFine;
        bgCtx.lineWidth = 1;
        bgCtx.stroke();

        // Crisp outer technical plate boundary + 4-corner L-crop registration brackets
        bgCtx.strokeStyle = frameBorder;
        bgCtx.lineWidth = 1;
        bgCtx.strokeRect(plateLeft, plateTop, plateW, plateH);

        const brk = 10;
        bgCtx.strokeStyle = cornerInk;
        bgCtx.lineWidth = 1.5;
        bgCtx.beginPath();
        for (const [bx, by, sx, sy] of [
          [plateLeft, plateTop, 1, 1],
          [plateLeft + plateW, plateTop, -1, 1],
          [plateLeft, plateTop + plateH, 1, -1],
          [plateLeft + plateW, plateTop + plateH, -1, -1],
        ] as const) {
          bgCtx.moveTo(bx + sx * brk, by);
          bgCtx.lineTo(bx, by);
          bgCtx.lineTo(bx, by + sy * brk);
        }
        bgCtx.stroke();

        // Graduated Vernier Ruler Ticks along bottom & right technical plate borders
        bgCtx.beginPath();
        const tickCount = 20;
        for (let t = 1; t < tickCount; t++) {
          const tx = plateLeft + (plateW * t) / tickCount;
          const th = t % 5 === 0 ? 6 : 3;
          bgCtx.moveTo(tx, plateTop + plateH);
          bgCtx.lineTo(tx, plateTop + plateH - th);
        }
        for (let t = 1; t < 16; t++) {
          const ty = plateTop + (plateH * t) / 16;
          const tw = t % 4 === 0 ? 6 : 3;
          bgCtx.moveTo(plateLeft + plateW, ty);
          bgCtx.lineTo(plateLeft + plateW - tw, ty);
        }
        bgCtx.strokeStyle = isCodex ? 'rgba(107, 98, 84, 0.45)' : 'rgba(100, 116, 139, 0.42)';
        bgCtx.lineWidth = 1;
        bgCtx.stroke();

        // Subtle Vitruvian proportion ring & cardinal ticks (prominent in Codex, ultra-crisp blueprint arc in Studio)
        bgCtx.beginPath();
        const rRing = Math.min(sheetW, sheetH) * 0.44;
        bgCtx.arc(rcx, rcy, rRing, 0, Math.PI * 2);
        bgCtx.strokeStyle = isCodex ? 'rgba(154, 107, 47, 0.34)' : 'rgba(0, 71, 171, 0.11)';
        bgCtx.lineWidth = 1;
        bgCtx.stroke();

        // Section Plane & Axis Angle Engineering Stamp inside top-left of drawing plate
        bgCtx.fillStyle = isCodex ? '#594F41' : '#475569';
        bgCtx.font = '600 10px "JetBrains Mono", ui-monospace, monospace';
        bgCtx.textAlign = 'left';
        bgCtx.textBaseline = 'top';
        const axisSign = capsule.explode_principal_axis_deg >= 0 ? '+' : '';
        bgCtx.fillText(
          `SECTION A-A · AXIS ${axisSign}${capsule.explode_principal_axis_deg}° · EXPLODE ${Math.round(explodeRatio * 100)}%`,
          plateLeft + 8,
          plateTop + 6,
        );

        // Principal explode axis guide rail & part datum markers projected through SHEET_W x SHEET_H
        const rad = (capsule.explode_principal_axis_deg * Math.PI) / 180;
        const rawVx = Math.cos(rad) * SHEET_W;
        const rawVy = -Math.sin(rad) * SHEET_H;
        const vLen = Math.hypot(rawVx, rawVy) || 1;
        const ux = rawVx / vLen;
        const uy = rawVy / vLen;
        const axisSpan = Math.min(sheetW, sheetH) * 0.48;
        bgCtx.strokeStyle = isCodex ? 'rgba(154, 107, 47, 0.38)' : 'rgba(0, 71, 171, 0.24)';
        bgCtx.setLineDash([5, 4]);
        bgCtx.lineWidth = 1.15;
        bgCtx.beginPath();
        bgCtx.moveTo(rcx - ux * axisSpan, rcy - uy * axisSpan);
        bgCtx.lineTo(rcx + ux * axisSpan, rcy + uy * axisSpan);
        bgCtx.stroke();
        bgCtx.restore();
      }
    }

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
      let partRectPx:
        | { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number }
        | undefined;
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
        partRectPx = { x0, y0, x1: x0 + w, y1: y0 + h };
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
        partRectPx,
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
            ? lang === 'en'
              ? `Dual-Sheet Hotspot Fallback (${bundle?.sliceResult.detectedComponentCount ?? 0}/${capsule.expected_connected_components} · Procedural Dual-Sheet Ready)`
              : `双图热区降级态 (${bundle?.sliceResult.detectedComponentCount ?? 0}/${capsule.expected_connected_components} · 程序化双母图+热区就绪)`
            : lang === 'en'
              ? `Connected Components ${bundle?.sliceResult.detectedComponentCount ?? capsule.expected_connected_components}/${capsule.expected_connected_components} · OffscreenCanvas Ready`
              : `连通域切件 ${bundle?.sliceResult.detectedComponentCount ?? capsule.expected_connected_components}/${capsule.expected_connected_components} · OffscreenCanvas 缓存就绪`}
        </span>
      </div>

      {/* Dedicated Engineering Blueprint Datum & Frame Backdrop Canvas (kept strictly separate from part-only alpha buffer!) */}
      <canvas
        ref={backdropCanvasRef}
        data-testid="s6-backdrop-canvas"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          display: 'block',
          pointerEvents: 'none',
          zIndex: 1,
        }}
      />

      {/* Pure Part-Only Alpha Cutaway Canvas (zero frame/grid pixels -> exact part-only fill & real 8-connected BFS!) */}
      <canvas
        ref={canvasRef}
        data-testid="s6-cutaway-canvas"
        data-sheet-rect={`${Math.round(fit.originX)},${Math.round(fit.originY)},${Math.round(SHEET_W * fit.fitScale)},${Math.round(SHEET_H * fit.fitScale)}`}
        onMouseMove={handleCanvasPointerMove}
        onMouseLeave={() => onHoverPart(null)}
        onClick={() => {
          if (hoveredPartId) {
            onSelectPart(selectedPartId === hoveredPartId ? null : hoveredPartId);
          }
        }}
        style={{
          position: 'relative',
          zIndex: 2,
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
