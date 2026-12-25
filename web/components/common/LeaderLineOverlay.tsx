import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';

/**
 * Edge-docked collision-free 1px engineering leader-line overlay (A-12, A-21, B-02, MAJ-2, MIN-4):
 * - Keeps callout typography in crisp native DOM with ZERO single-line ellipsis truncation (clean 2-line wrap);
 * - Measures actual rendered card heights via `useLayoutEffect` and feeds them into a variable-height
 *   de-overlap solver so wrapped cards NEVER collide or clip at 1280px / 1440px / 1920px or during turntable drag;
 * - Supports 4-side docking (`left` | `right` | `top` | `bottom`) for S2 and left-only gutter docking for S6;
 * - Routes S6 leader lines around the parts union AABB (staggered top/bottom bypass lanes) whenever a horizontal
 *   ray from the left gutter would otherwise cross an intervening sibling part at 0%..100% explode (`MIN-4`).
 */

export interface LeaderCalloutItem {
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly metricBadge?: string;
  readonly confidenceBadge?: string;
  /** Anchor position in normalized [0,1]×[0,1] container coordinates */
  readonly anchorUv: readonly [number, number];
  readonly dockSide: 'left' | 'right' | 'top' | 'bottom';
  readonly active?: boolean;
  readonly dimmed?: boolean;
  readonly accentColor?: string;
  /** Optional rendered screen-space AABB of the owned part for zero-crossing leader routing (MIN-4) */
  readonly partRectPx?: {
    readonly x0: number;
    readonly y0: number;
    readonly x1: number;
    readonly y1: number;
  };
}

export interface LeaderLineOverlayProps {
  readonly items: readonly LeaderCalloutItem[];
  readonly widthPx: number;
  readonly heightPx: number;
  readonly forceLeftSideOnly?: boolean;
  readonly cardWidthOverridePx?: number;
  readonly topSafeInsetPx?: number;
  readonly bottomSafeInsetPx?: number;
  readonly onHoverItem?: (id: string | null) => void;
  readonly onClickItem?: (id: string) => void;
}

interface PlacedCallout {
  readonly item: LeaderCalloutItem;
  readonly side: 'left' | 'right' | 'top' | 'bottom';
  readonly anchorX: number;
  readonly anchorY: number;
  readonly labelX: number;
  readonly labelY: number;
  readonly cardWidth: number;
  readonly cardHeight: number;
  readonly polyPoints: string;
  readonly stackBadgeBelow: boolean;
}

function estimateTextPx(text: string, fontSizePx: number): number {
  let px = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    px += code > 0x2e80 ? fontSizePx * 1.02 : fontSizePx * 0.6;
  }
  return px;
}

function estimateCardHeight(
  item: LeaderCalloutItem,
  cardWidth: number,
  options: {
    readonly isLeftOnlyPanel: boolean;
    readonly stackBadgeBelow: boolean;
    readonly compact: boolean;
  },
): number {
  const padX = options.compact ? 14 : 16;
  const padY = options.compact ? 8 : 11;
  const innerW = Math.max(88, cardWidth - padX);
  const titleFont = options.compact ? 10 : 11;
  const titleLineH = options.compact ? 12.8 : 14.2;
  const subFont = options.compact ? 9.4 : 10;
  const subLineH = options.compact ? 11.8 : 13;

  const badgeReserve =
    item.metricBadge && !options.stackBadgeBelow
      ? Math.min(innerW * 0.42, estimateTextPx(item.metricBadge, 10) + 14)
      : 0;
  const titleAvailW = Math.max(64, innerW - badgeReserve);
  const titleLines = Math.max(1, Math.min(4, Math.ceil(estimateTextPx(item.title, titleFont) / titleAvailW)));

  let h = padY + titleLines * titleLineH;
  if (item.metricBadge && options.stackBadgeBelow) {
    h += 17;
  }
  if (item.subtitle) {
    const subLines = Math.max(1, Math.min(3, Math.ceil(estimateTextPx(item.subtitle, subFont) / innerW)));
    h += 2 + subLines * subLineH;
  }
  return Math.ceil(Math.max(36, h));
}

function resolveVariableLinearStack(
  desiredStarts: readonly number[],
  spans: readonly number[],
  minPos: number,
  maxPos: number,
  baseGap: number,
): number[] {
  const n = desiredStarts.length;
  if (n === 0) return [];
  const totalSpans = spans.reduce((acc, s) => acc + s, 0);
  const avail = Math.max(1, maxPos - minPos);
  const gap =
    n <= 1
      ? 0
      : totalSpans + baseGap * (n - 1) <= avail
        ? baseGap
        : Math.max(2, Math.floor((avail - totalSpans) / (n - 1)));

  const xs = desiredStarts.map((d, i) =>
    Math.max(minPos, Math.min(maxPos - spans[i]!, d)),
  );

  for (let i = 1; i < n; i++) {
    const minNext = xs[i - 1]! + spans[i - 1]! + gap;
    if (xs[i]! < minNext) {
      xs[i] = minNext;
    }
  }

  if (xs[n - 1]! + spans[n - 1]! > maxPos) {
    xs[n - 1] = Math.max(minPos, maxPos - spans[n - 1]!);
    for (let i = n - 2; i >= 0; i--) {
      const maxPrev = xs[i + 1]! - spans[i]! - gap;
      if (xs[i]! > maxPrev) {
        xs[i] = maxPrev;
      }
    }
  }

  // Clamp top edge if stack overflowed upward and sweep down cleanly
  if (xs[0]! < minPos) {
    xs[0] = minPos;
    for (let i = 1; i < n; i++) {
      const minNext = xs[i - 1]! + spans[i - 1]! + gap;
      if (xs[i]! < minNext) {
        xs[i] = minNext;
      }
    }
  }

  return xs.map((v) => Math.round(v));
}

export const LeaderLineOverlay: React.FC<LeaderLineOverlayProps> = ({
  items,
  widthPx,
  heightPx,
  forceLeftSideOnly = false,
  cardWidthOverridePx,
  topSafeInsetPx = 76,
  bottomSafeInsetPx = 18,
  onHoverItem,
  onClickItem,
}) => {
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const cardElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const [measuredHeights, setMeasuredHeights] = useState<Readonly<Record<string, number>>>({});
  const [liveKpiInsetPx, setLiveKpiInsetPx] = useState<number>(0);

  const isLeftOnlyPanel =
    forceLeftSideOnly ||
    (cardWidthOverridePx !== undefined &&
      items.length > 0 &&
      items.every((it) => it.dockSide === 'left'));

  const leftCount = useMemo(
    () => items.filter((it) => isLeftOnlyPanel || it.dockSide === 'left').length,
    [items, isLeftOnlyPanel],
  );
  const compactS2 = !isLeftOnlyPanel && (leftCount >= 5 || widthPx < 760);

  // Measure actual rendered card heights & sibling KPI buoy height so wrapped cards never overlap or clip!
  useLayoutEffect(() => {
    const nextHeights: Record<string, number> = {};
    let changed = false;
    for (const item of items) {
      const el = cardElsRef.current.get(item.id);
      if (!el) continue;
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > 10) {
        nextHeights[item.id] = h;
        if (Math.abs((measuredHeights[item.id] ?? 0) - h) > 1) {
          changed = true;
        }
      }
    }
    if (changed) {
      setMeasuredHeights(nextHeights);
    }

    if (!isLeftOnlyPanel && overlayRef.current) {
      const hostRect = overlayRef.current.getBoundingClientRect();
      const scrollEl = overlayRef.current.closest('[data-testid="center-stage-scroll"]');
      const kpiRow = scrollEl?.querySelector('.hero-kpis-overlay') as HTMLElement | null;
      if (kpiRow && hostRect.height > 0) {
        const kr = kpiRow.getBoundingClientRect();
        const kpiBottomRel = Math.ceil(kr.bottom - hostRect.top + 8);
        if (kpiBottomRel > 40 && kpiBottomRel < 160 && Math.abs(kpiBottomRel - liveKpiInsetPx) > 1) {
          setLiveKpiInsetPx(kpiBottomRel);
        }
      }
    }
  }, [items, widthPx, heightPx, isLeftOnlyPanel, measuredHeights, liveKpiInsetPx]);

  const placed = useMemo((): PlacedCallout[] => {
    if (widthPx < 200 || heightPx < 160 || items.length === 0) return [];

    const marginX = isLeftOnlyPanel ? (widthPx < 560 ? 6 : 8) : widthPx < 760 ? 8 : 10;

    // Responsive card width sizing:
    // - On S6 (`isLeftOnlyPanel`): stays cleanly outside the SECTION A-A blueprint frame (`marginX + w < drawLeft`)
    //   at 1280/1440/1920 while wrapping full titles across 2-3 lines with zero ellipsis truncation;
    // - On S2 (4-side): reserves central corridor for 3D campus while giving 164..232px width for crisp 2-line wrap.
    let sideCardWidth: number;
    if (isLeftOnlyPanel) {
      if (cardWidthOverridePx !== undefined) {
        sideCardWidth = Math.min(186, Math.max(142, cardWidthOverridePx + 8));
      } else {
        sideCardWidth = Math.min(210, Math.max(144, Math.floor(widthPx * 0.34)));
      }
    } else {
      sideCardWidth =
        cardWidthOverridePx !== undefined
          ? cardWidthOverridePx
          : Math.min(232, Math.max(164, Math.floor(widthPx * 0.235)));
    }

    const centerCorridorMinX = marginX + sideCardWidth + 10;
    const centerCorridorMaxX = widthPx - marginX - sideCardWidth - 10;
    const corridorSpan = Math.max(0, centerCorridorMaxX - centerCorridorMinX);
    const centerCardWidth = Math.min(352, Math.max(196, Math.floor(corridorSpan - 8)));

    const effectiveTopInsetPx = isLeftOnlyPanel
      ? widthPx >= 860
        ? Math.max(topSafeInsetPx, 64)
        : Math.max(topSafeInsetPx, 46)
      : Math.max(topSafeInsetPx, liveKpiInsetPx || 86);
    const effectiveBottomInsetPx = isLeftOnlyPanel
      ? Math.max(bottomSafeInsetPx, 10)
      : Math.min(bottomSafeInsetPx, 12);

    type RawEntry = {
      item: LeaderCalloutItem;
      side: 'left' | 'right' | 'top' | 'bottom';
      anchorX: number;
      anchorY: number;
      cardWidth: number;
      cardHeight: number;
      stackBadgeBelow: boolean;
    };

    const leftBucket: RawEntry[] = [];
    const rightBucket: RawEntry[] = [];
    const topBucket: RawEntry[] = [];
    const bottomBucket: RawEntry[] = [];

    const canFitCenterCards = !isLeftOnlyPanel && corridorSpan >= 200;

    for (const item of items) {
      const ax = Math.max(16, Math.min(widthPx - 16, item.anchorUv[0] * widthPx));
      const ay = Math.max(
        effectiveTopInsetPx + 6,
        Math.min(heightPx - effectiveBottomInsetPx - 6, item.anchorUv[1] * heightPx),
      );

      let resolvedSide: 'left' | 'right' | 'top' | 'bottom';
      if (isLeftOnlyPanel) {
        resolvedSide = 'left';
      } else if (item.dockSide === 'top' && canFitCenterCards) {
        resolvedSide = 'top';
      } else if (item.dockSide === 'bottom' && canFitCenterCards) {
        resolvedSide = 'bottom';
      } else if (item.dockSide === 'left') {
        resolvedSide = 'left';
      } else if (item.dockSide === 'right') {
        resolvedSide = 'right';
      } else {
        resolvedSide = item.anchorUv[0] <= 0.5 ? 'left' : 'right';
      }

      const w =
        resolvedSide === 'top' || resolvedSide === 'bottom' ? centerCardWidth : sideCardWidth;
      const stackBadgeBelow = isLeftOnlyPanel && w < 196 && Boolean(item.metricBadge);
      const h =
        measuredHeights[item.id] ??
        estimateCardHeight(item, w, {
          isLeftOnlyPanel,
          stackBadgeBelow,
          compact: compactS2,
        });

      const entry: RawEntry = {
        item,
        side: resolvedSide,
        anchorX: ax,
        anchorY: ay,
        cardWidth: w,
        cardHeight: h,
        stackBadgeBelow,
      };
      if (resolvedSide === 'left') leftBucket.push(entry);
      else if (resolvedSide === 'right') rightBucket.push(entry);
      else if (resolvedSide === 'top') topBucket.push(entry);
      else bottomBucket.push(entry);
    }

    leftBucket.sort((a, b) => a.anchorY - b.anchorY);
    rightBucket.sort((a, b) => a.anchorY - b.anchorY);
    topBucket.sort((a, b) => a.anchorX - b.anchorX);
    bottomBucket.sort((a, b) => a.anchorX - b.anchorX);

    const minY = effectiveTopInsetPx;
    const maxY = Math.max(minY + 60, heightPx - effectiveBottomInsetPx);

    const leftYs = resolveVariableLinearStack(
      leftBucket.map((e) => e.anchorY - e.cardHeight / 2),
      leftBucket.map((e) => e.cardHeight),
      minY,
      maxY,
      isLeftOnlyPanel ? 8 : compactS2 ? 4 : 6,
    );
    const rightYs = resolveVariableLinearStack(
      rightBucket.map((e) => e.anchorY - e.cardHeight / 2),
      rightBucket.map((e) => e.cardHeight),
      minY,
      maxY,
      6,
    );
    const topXs = resolveVariableLinearStack(
      topBucket.map((e) => e.anchorX - e.cardWidth / 2),
      topBucket.map((e) => e.cardWidth),
      centerCorridorMinX,
      centerCorridorMaxX,
      10,
    );
    const bottomXs = resolveVariableLinearStack(
      bottomBucket.map((e) => e.anchorX - e.cardWidth / 2),
      bottomBucket.map((e) => e.cardWidth),
      centerCorridorMinX,
      centerCorridorMaxX,
      10,
    );

    const leftCardEdgeX = marginX + sideCardWidth;
    const minLeftAnchorX =
      leftBucket.length > 0
        ? Math.min(...leftBucket.map((e) => e.anchorX))
        : leftCardEdgeX + 36;
    const leftEntryRailX = isLeftOnlyPanel
      ? Math.max(leftCardEdgeX + 8, Math.min(minLeftAnchorX - 38, leftCardEdgeX + 26))
      : Math.max(leftCardEdgeX + 10, Math.min(minLeftAnchorX - 8, leftCardEdgeX + 28));

    const rightCardLeftX = widthPx - marginX - sideCardWidth;
    const maxRightAnchorX =
      rightBucket.length > 0
        ? Math.max(...rightBucket.map((e) => e.anchorX))
        : rightCardLeftX - 36;
    const rightEntryRailX = Math.min(
      rightCardLeftX - 10,
      Math.max(maxRightAnchorX + 8, rightCardLeftX - 28),
    );

    const out: PlacedCallout[] = [];

    // S6 parts-union AABB bypass corridors so leader stems NEVER slash across sibling parts at 0%..100% explode (MIN-4)
    const segmentIntersectsRect = (
      ax: number,
      ay: number,
      bx: number,
      by: number,
      r: { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number },
    ): boolean => {
      const rx0 = r.x0 + 4;
      const ry0 = r.y0 + 4;
      const rx1 = r.x1 - 4;
      const ry1 = r.y1 - 4;
      if (rx1 <= rx0 || ry1 <= ry0) return false;
      const dx = bx - ax;
      const dy = by - ay;
      let t0 = 0;
      let t1 = 1;
      const clip = (p: number, q: number): boolean => {
        if (Math.abs(p) < 1e-9) return q >= 0;
        const t = q / p;
        if (p < 0) {
          if (t > t1) return false;
          if (t > t0) t0 = t;
        } else {
          if (t < t0) return false;
          if (t < t1) t1 = t;
        }
        return true;
      };
      if (
        clip(-dx, ax - rx0) &&
        clip(dx, rx1 - ax) &&
        clip(-dy, ay - ry0) &&
        clip(dy, ry1 - ay)
      ) {
        return t1 >= t0 && t0 <= 1 && t1 >= 0;
      }
      return false;
    };

    const partAvoidHalfY = Math.max(32, Math.min(50, Math.round(heightPx * 0.1)));
    const partAvoidPadX = 18;
    const partRects = leftBucket
      .map((e) => e.item.partRectPx)
      .filter((r): r is NonNullable<typeof r> => r !== undefined);
    const allMinY =
      partRects.length > 0
        ? Math.min(...partRects.map((r) => r.y0))
        : leftBucket.length > 0
          ? Math.min(...leftBucket.map((e) => e.anchorY)) - partAvoidHalfY
          : minY;
    const allMaxY =
      partRects.length > 0
        ? Math.max(...partRects.map((r) => r.y1))
        : leftBucket.length > 0
          ? Math.max(...leftBucket.map((e) => e.anchorY)) + partAvoidHalfY
          : maxY;
    const midPartsY = (allMinY + allMaxY) * 0.5;
    const topBypassBaseY = Math.max(topSafeInsetPx + 6, Math.floor(allMinY - 10));
    const bottomBypassBaseY = Math.min(
      heightPx - effectiveBottomInsetPx - 4,
      Math.ceil(allMaxY + 10),
    );
    let topBypassLane = 0;
    let bottomBypassLane = 0;

    leftBucket.forEach((e, idx) => {
      const labelY = leftYs[idx]!;
      const cardMidY = Math.round(labelY + e.cardHeight / 2);
      const stubX = leftCardEdgeX + 6;
      const railX = Math.min(e.anchorX - 4, leftEntryRailX);

      let polyPoints: string;
      if (isLeftOnlyPanel) {
        const directSegs: ReadonlyArray<readonly [number, number, number, number]> =
          railX > stubX + 2
            ? [
                [leftCardEdgeX, cardMidY, stubX, cardMidY],
                [stubX, cardMidY, railX, e.anchorY],
                [railX, e.anchorY, e.anchorX, e.anchorY],
              ]
            : [[leftCardEdgeX, cardMidY, e.anchorX, e.anchorY]];

        const blockedBySibling = leftBucket.some((o) => {
          if (o.item.id === e.item.id) return false;
          if (o.item.partRectPx) {
            return directSegs.some(([x0, y0, x1, y1]) =>
              segmentIntersectsRect(x0, y0, x1, y1, o.item.partRectPx!),
            );
          }
          return (
            o.anchorX > leftEntryRailX - 14 &&
            o.anchorX < e.anchorX - partAvoidPadX &&
            Math.abs(o.anchorY - e.anchorY) < partAvoidHalfY
          );
        });
        if (blockedBySibling && e.anchorX > leftCardEdgeX + 32) {
          if (e.anchorY <= midPartsY + 8) {
            const lane = topBypassLane++;
            const bypassY = Math.max(topSafeInsetPx + 4, Math.round(topBypassBaseY - lane * 7));
            const gutterX = Math.min(
              e.anchorX - 10,
              Math.max(leftCardEdgeX + 8, Math.round(leftEntryRailX - lane * 4)),
            );
            polyPoints = `${leftCardEdgeX},${cardMidY} ${gutterX},${cardMidY} ${gutterX},${bypassY} ${Math.round(e.anchorX)},${bypassY} ${Math.round(e.anchorX)},${Math.round(e.anchorY)}`;
          } else {
            const lane = bottomBypassLane++;
            const bypassY = Math.min(
              heightPx - effectiveBottomInsetPx - 2,
              Math.round(bottomBypassBaseY + lane * 7),
            );
            const gutterX = Math.min(
              e.anchorX - 10,
              Math.max(leftCardEdgeX + 8, Math.round(leftEntryRailX - lane * 4)),
            );
            polyPoints = `${leftCardEdgeX},${cardMidY} ${gutterX},${cardMidY} ${gutterX},${bypassY} ${Math.round(e.anchorX)},${bypassY} ${Math.round(e.anchorX)},${Math.round(e.anchorY)}`;
          }
        } else {
          polyPoints =
            railX > stubX + 2
              ? `${leftCardEdgeX},${cardMidY} ${stubX},${cardMidY} ${Math.round(railX)},${Math.round(e.anchorY)} ${Math.round(e.anchorX)},${Math.round(e.anchorY)}`
              : `${leftCardEdgeX},${cardMidY} ${Math.round(e.anchorX)},${Math.round(e.anchorY)}`;
        }
      } else {
        polyPoints =
          railX > stubX + 2
            ? `${leftCardEdgeX},${cardMidY} ${stubX},${cardMidY} ${Math.round(railX)},${Math.round(e.anchorY)} ${Math.round(e.anchorX)},${Math.round(e.anchorY)}`
            : `${leftCardEdgeX},${cardMidY} ${Math.round(e.anchorX)},${Math.round(e.anchorY)}`;
      }

      out.push({
        item: e.item,
        side: 'left',
        anchorX: e.anchorX,
        anchorY: e.anchorY,
        labelX: marginX,
        labelY,
        cardWidth: e.cardWidth,
        cardHeight: e.cardHeight,
        polyPoints,
        stackBadgeBelow: e.stackBadgeBelow,
      });
    });

    rightBucket.forEach((e, idx) => {
      const labelY = rightYs[idx]!;
      const cardMidY = Math.round(labelY + e.cardHeight / 2);
      const stubX = rightCardLeftX - 6;
      const railX = Math.max(e.anchorX + 4, rightEntryRailX);
      const polyPoints =
        railX < stubX - 2
          ? `${rightCardLeftX},${cardMidY} ${stubX},${cardMidY} ${Math.round(railX)},${Math.round(e.anchorY)} ${Math.round(e.anchorX)},${Math.round(e.anchorY)}`
          : `${rightCardLeftX},${cardMidY} ${Math.round(e.anchorX)},${Math.round(e.anchorY)}`;

      out.push({
        item: e.item,
        side: 'right',
        anchorX: e.anchorX,
        anchorY: e.anchorY,
        labelX: rightCardLeftX,
        labelY,
        cardWidth: e.cardWidth,
        cardHeight: e.cardHeight,
        polyPoints,
        stackBadgeBelow: e.stackBadgeBelow,
      });
    });

    topBucket.forEach((e, idx) => {
      const labelX = topXs[idx]!;
      const labelY = minY;
      const cardBottomY = labelY + e.cardHeight;
      const cardMidX = Math.round(labelX + e.cardWidth / 2);
      const elbowY = Math.min(e.anchorY - 6, cardBottomY + 12);
      const polyPoints =
        e.anchorY > cardBottomY + 8
          ? `${cardMidX},${cardBottomY} ${cardMidX},${Math.round(elbowY)} ${Math.round(e.anchorX)},${Math.round(elbowY)} ${Math.round(e.anchorX)},${Math.round(e.anchorY)}`
          : `${cardMidX},${cardBottomY} ${Math.round(e.anchorX)},${Math.round(e.anchorY)}`;

      out.push({
        item: e.item,
        side: 'top',
        anchorX: e.anchorX,
        anchorY: e.anchorY,
        labelX,
        labelY,
        cardWidth: e.cardWidth,
        cardHeight: e.cardHeight,
        polyPoints,
        stackBadgeBelow: false,
      });
    });

    bottomBucket.forEach((e, idx) => {
      const labelX = bottomXs[idx]!;
      const labelY = Math.max(minY, Math.round(maxY - e.cardHeight));
      const cardTopY = labelY;
      const cardMidX = Math.round(labelX + e.cardWidth / 2);
      const elbowY = Math.max(e.anchorY + 6, cardTopY - 12);
      const polyPoints =
        e.anchorY < cardTopY - 8
          ? `${cardMidX},${cardTopY} ${cardMidX},${Math.round(elbowY)} ${Math.round(e.anchorX)},${Math.round(elbowY)} ${Math.round(e.anchorX)},${Math.round(e.anchorY)}`
          : `${cardMidX},${cardTopY} ${Math.round(e.anchorX)},${Math.round(e.anchorY)}`;

      out.push({
        item: e.item,
        side: 'bottom',
        anchorX: e.anchorX,
        anchorY: e.anchorY,
        labelX,
        labelY,
        cardWidth: e.cardWidth,
        cardHeight: e.cardHeight,
        polyPoints,
        stackBadgeBelow: false,
      });
    });

    return out;
  }, [
    items,
    widthPx,
    heightPx,
    isLeftOnlyPanel,
    cardWidthOverridePx,
    topSafeInsetPx,
    bottomSafeInsetPx,
    measuredHeights,
    liveKpiInsetPx,
    compactS2,
  ]);

  if (placed.length === 0) return null;

  return (
    <div
      ref={overlayRef}
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 9,
      }}
    >
      {/* 1px Crisp Engineering Leader Lines & Architectural Target Reticles */}
      <svg
        width={widthPx}
        height={heightPx}
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
      >
        {placed.map((p) => {
          const stroke = p.item.active
            ? 'var(--prussian)'
            : p.item.accentColor ?? 'var(--ink-muted)';
          const opacity = p.item.dimmed ? 0.22 : p.item.active ? 1 : 0.78;

          return (
            <g key={p.item.id} opacity={opacity}>
              <polyline
                points={p.polyPoints}
                fill="none"
                stroke={stroke}
                strokeWidth={p.item.active ? 1.6 : 1.05}
              />
              <circle
                cx={p.anchorX}
                cy={p.anchorY}
                r={p.item.active ? 5.2 : 4.2}
                fill="var(--surface)"
                fillOpacity={0.85}
                stroke={stroke}
                strokeWidth={1.1}
              />
              <circle cx={p.anchorX} cy={p.anchorY} r={2.0} fill={stroke} />
            </g>
          );
        })}
      </svg>

      {/* Native DOM Razor-Sharp Editorial Callout Cards (Zero Ellipsis Truncation!) */}
      {placed.map((p) => {
        const isCenterCoreCard = p.side === 'top' || p.side === 'bottom';
        const borderStroke = p.item.active
          ? 'var(--prussian)'
          : isCenterCoreCard
            ? 'color-mix(in srgb, var(--prussian) 55%, var(--border))'
            : 'var(--border)';

        return (
          <div
            key={p.item.id}
            ref={(el) => {
              if (el) cardElsRef.current.set(p.item.id, el);
              else cardElsRef.current.delete(p.item.id);
            }}
            className="leader-callout-card"
            data-testid={`leader-callout-${p.item.id}`}
            data-overlay-interactive="true"
            onMouseEnter={() => onHoverItem?.(p.item.id)}
            onMouseLeave={() => onHoverItem?.(null)}
            onClick={() => onClickItem?.(p.item.id)}
            style={{
              position: 'absolute',
              left: p.labelX,
              top: p.labelY,
              width: p.cardWidth,
              boxSizing: 'border-box',
              pointerEvents: onClickItem || onHoverItem ? 'auto' : 'none',
              cursor: onClickItem || onHoverItem ? 'pointer' : 'default',
              padding: compactS2 ? '3px 6px' : '5px 8px',
              backgroundColor: p.item.active
                ? 'var(--prussian-soft)'
                : isCenterCoreCard
                  ? 'color-mix(in srgb, var(--surface) 96%, var(--prussian-soft))'
                  : 'color-mix(in srgb, var(--surface) 94%, transparent)',
              border: `1px solid ${borderStroke}`,
              borderLeft:
                p.item.accentColor && !isLeftOnlyPanel
                  ? `3px solid ${p.item.active ? 'var(--prussian)' : p.item.accentColor}`
                  : `1px solid ${borderStroke}`,
              borderRadius: 'var(--radius-control)',
              opacity: p.item.dimmed ? 0.3 : 1,
              transition:
                'opacity 120ms ease, border-color 120ms ease, background-color 120ms ease',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
              gap: compactS2 ? 1 : 2,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                justifyContent: 'space-between',
                flexDirection: p.stackBadgeBelow ? 'column' : 'row',
                gap: p.stackBadgeBelow ? 3 : 5,
              }}
            >
              <span
                style={{
                  fontSize: compactS2 ? 10 : isLeftOnlyPanel ? 10.5 : 11,
                  lineHeight: compactS2 ? 1.22 : 1.26,
                  fontWeight: 700,
                  color: 'var(--ink)',
                  whiteSpace: 'normal',
                  overflowWrap: 'anywhere',
                  wordBreak: 'break-word',
                  minWidth: 0,
                }}
                title={p.item.title}
              >
                {p.item.title}
              </span>
              {p.item.metricBadge && (
                <span
                  className="tabular-nums-mono"
                  style={{
                    fontSize: compactS2 ? 9.5 : 10,
                    lineHeight: 1.3,
                    fontWeight: 700,
                    color: isCenterCoreCard ? '#FFFFFF' : 'var(--prussian)',
                    backgroundColor: isCenterCoreCard ? 'var(--prussian)' : 'var(--prussian-soft)',
                    padding: '0px 4px',
                    borderRadius: 3,
                    flexShrink: 0,
                    whiteSpace: 'nowrap',
                    alignSelf: p.stackBadgeBelow ? 'flex-start' : 'flex-start',
                  }}
                >
                  {p.item.metricBadge}
                </span>
              )}
            </div>
            {p.item.subtitle && (
              <div
                style={{
                  fontSize: compactS2 ? 9.2 : 10,
                  lineHeight: compactS2 ? 1.2 : 1.24,
                  color: 'var(--ink-secondary)',
                  whiteSpace: 'normal',
                  overflowWrap: 'anywhere',
                  wordBreak: 'break-word',
                }}
                title={p.item.subtitle}
              >
                {p.item.subtitle}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
