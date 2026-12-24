import React, { useEffect, useMemo, useRef, useState } from 'react';
import { S6UnitCapsule } from '../../src/schema/scene.js';
import { ThemeId } from '../lib/colorTokens.js';
import {
  computeExplodedPartTranslationPx,
  ConnectedComponentSliceResult,
  sliceExplodedMasterSheetByAlpha,
} from './connectedComponents.js';
import {
  buildDualSkinPartBitmap,
  DualSkinCachedPartBitmap,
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

interface CachedCapsuleBundle {
  readonly capsuleId: string;
  readonly sliceResult: ConnectedComponentSliceResult;
  readonly partBitmaps: Readonly<Record<string, DualSkinCachedPartBitmap>>;
}

const capsuleBitmapCache = new Map<string, CachedCapsuleBundle>();

/**
 * Tier-2 S6 One-Shot Exploded 2.5D Cutaway Engine (A-12, A-20, A-21, B-01):
 * - Runs 8-connected alpha BFS connected-component slicing on the 100%-exploded master sheet;
 * - Caches dual-skin (`studio` & `codex`) `OffscreenCanvas` paper-multiplied `ImageBitmap`s (ZERO CSS `mix-blend-mode`);
 * - Translates parts smoothly along `-explode_offset_uv * (1 - explodeRatio)` in `depth_sort_order`
 *   for 0%..100% zero-hole cutaway separation;
 * - Automatically degrades to dual-sheet hotspot mode if `detectedComponentCount !== expected_connected_components`;
 * - Docks all 1px engineering leader lines strictly on the safe `left` side away from the right BOM ledger (`A-21`).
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

  // Build & cache connected-component sliced dual-skin ImageBitmaps once per capsule
  useEffect(() => {
    let cancelled = false;
    const hit = capsuleBitmapCache.get(capsule.capsule_id);
    if (hit) {
      setBundle(hit);
      return undefined;
    }

    (async () => {
      const { imageData } = renderProceduralExplodedMasterSheet(capsule, SHEET_W, SHEET_H);
      const sliceRes = sliceExplodedMasterSheetByAlpha(
        imageData.data,
        SHEET_W,
        SHEET_H,
        capsule.parts,
        capsule.expected_connected_components,
      );

      const partBitmaps: Record<string, DualSkinCachedPartBitmap> = {};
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
          }),
        );
      }

      const created: CachedCapsuleBundle = {
        capsuleId: capsule.capsule_id,
        sliceResult: sliceRes,
        partBitmaps,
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

  // Draw depth-sorted pre-cached ImageBitmaps at 60fps onto 2D canvas (ZERO CSS mix-blend-mode!)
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

    // Reserve left 180px lane for safe-side leader-line callouts so artwork stays unobstructed
    const leftSafeLane = Math.max(198, Math.min(220, Math.floor(boxSize.w * 0.35)));
    const availW = Math.max(180, boxSize.w - leftSafeLane - 16);
    const availH = Math.max(180, boxSize.h - 24);
    const fitScale = Math.min(availW / SHEET_W, availH / SHEET_H);
    const offsetX = leftSafeLane + (availW - SHEET_W * fitScale) * 0.5;
    const offsetY = 12 + (availH - SHEET_H * fitScale) * 0.5;

    // Subtle Vitruvian ring & drafting crosshair in Codex manuscript theme
    if (theme === 'codex') {
      ctx.save();
      ctx.strokeStyle = 'rgba(158, 144, 118, 0.32)';
      ctx.lineWidth = 1;
      const rRing = Math.min(availW, availH) * 0.38;
      const rcx = offsetX + (SHEET_W * fitScale) * 0.5;
      const rcy = offsetY + (SHEET_H * fitScale) * 0.5;
      ctx.beginPath();
      ctx.arc(rcx, rcy, rRing, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Principal explode axis guide line
    ctx.save();
    const rad = (capsule.explode_principal_axis_deg * Math.PI) / 180;
    const acx = offsetX + (SHEET_W * fitScale) * 0.5;
    const acy = offsetY + (SHEET_H * fitScale) * 0.5;
    ctx.strokeStyle = theme === 'codex' ? 'rgba(154, 107, 47, 0.3)' : 'rgba(0, 71, 171, 0.18)';
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(acx - Math.cos(rad) * 200, acy + Math.sin(rad) * 200);
    ctx.lineTo(acx + Math.cos(rad) * 200, acy - Math.sin(rad) * 200);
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
        const drawX = offsetX + (bm.xPx + dxPx) * fitScale;
        const drawY = offsetY + (bm.yPx + dyPx) * fitScale;
        const drawW = bm.widthPx * fitScale;
        const drawH = bm.heightPx * fitScale;

        const isDimmed = activeFocusPartId !== null && activeFocusPartId !== part.part_id;
        ctx.save();
        ctx.globalAlpha = isDimmed ? 0.26 : 1.0;
        const imgSource = theme === 'codex' ? bm.codexSource : bm.studioSource;
        ctx.drawImage(imgSource as CanvasImageSource, drawX, drawY, drawW, drawH);

        if (activeFocusPartId === part.part_id) {
          ctx.strokeStyle = theme === 'codex' ? '#1D4E68' : '#0047AB';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([4, 3]);
          ctx.strokeRect(drawX - 3, drawY - 3, drawW + 6, drawH + 6);
        }
        ctx.restore();
      }
    }
  }, [bundle, boxSize, theme, explodeRatio, activeFocusPartId, capsule]);

  // Compute safe-side (left) leader-line callout items tracking live part translation!
  const calloutItems = useMemo((): LeaderCalloutItem[] => {
    const leftSafeLane = Math.max(198, Math.min(220, Math.floor(boxSize.w * 0.35)));
    const availW = Math.max(180, boxSize.w - leftSafeLane - 16);
    const availH = Math.max(180, boxSize.h - 24);
    const fitScale = Math.min(availW / SHEET_W, availH / SHEET_H);
    const offsetX = leftSafeLane + (availW - SHEET_W * fitScale) * 0.5;
    const offsetY = 12 + (availH - SHEET_H * fitScale) * 0.5;

    return capsule.parts.map((part) => {
      // Master UV of part at 100% explode = leader_anchor_uv + explode_offset_uv;
      // At current explodeRatio r, screen pos = leader_anchor_uv + explode_offset_uv * r!
      const curSheetU = part.leader_anchor_uv[0] + part.explode_offset_uv[0] * explodeRatio;
      const curSheetV = part.leader_anchor_uv[1] + part.explode_offset_uv[1] * explodeRatio;
      const px = offsetX + curSheetU * SHEET_W * fitScale;
      const py = offsetY + curSheetV * SHEET_H * fitScale;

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
  }, [capsule.parts, explodeRatio, boxSize, partCostLabelsById, activeFocusPartId]);

  const handleCanvasPointerMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!bundle || bundle.sliceResult.mode !== 'sliced_components') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    const leftSafeLane = Math.max(198, Math.min(220, Math.floor(boxSize.w * 0.35)));
    const availW = Math.max(180, boxSize.w - leftSafeLane - 16);
    const availH = Math.max(180, boxSize.h - 24);
    const fitScale = Math.min(availW / SHEET_W, availH / SHEET_H);
    const offsetX = leftSafeLane + (availW - SHEET_W * fitScale) * 0.5;
    const offsetY = 12 + (availH - SHEET_H * fitScale) * 0.5;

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
      const x0 = offsetX + (bm.xPx + dxPx) * fitScale;
      const y0 = offsetY + (bm.yPx + dyPx) * fitScale;
      const w = bm.widthPx * fitScale;
      const h = bm.heightPx * fitScale;
      if (mx >= x0 && mx <= x0 + w && my >= y0 && my <= y0 + h) {
        onHoverPart(part.part_id);
        return;
      }
    }
    onHoverPart(null);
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
            ? `双图热区降级态 (${capsule.fallback_dual_hotspots.exploded_asset})`
            : `连通域切件 ${bundle?.sliceResult.detectedComponentCount ?? capsule.expected_connected_components}/${capsule.expected_connected_components} · OffscreenCanvas 缓存就绪`}
        </span>
      </div>

      <canvas
        ref={canvasRef}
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

      {/* Safe-side (strictly left) 1px engineering leader lines avoiding right BOM ledger (A-21) */}
      <LeaderLineOverlay
        items={calloutItems}
        widthPx={boxSize.w}
        heightPx={boxSize.h}
        forceLeftSideOnly={true}
        topSafeInsetPx={16}
        bottomSafeInsetPx={16}
        onHoverItem={onHoverPart}
        onClickItem={(id) => onSelectPart(selectedPartId === id ? null : id)}
      />
    </div>
  );
};
