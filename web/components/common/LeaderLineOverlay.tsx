import React, { useMemo } from 'react';

/**
 * Edge-docked collision-free 1px engineering leader-line overlay (A-12, A-21, B-02):
 * - Keeps callout typography in crisp native DOM (immune to WebGL DPR downscaling);
 * - Supports 4-side docking (`left` | `right` | `top` | `bottom`) when `forceLeftSideOnly` is false:
 *   * `left` & `right` rails sort monotonically by `anchorY` and transition diagonals strictly inside
 *     the outer gutter corridor before entering the 3D scene horizontally -> MATHEMATICALLY ZERO LINE CROSSINGS!
 *   * `top` & `bottom` center-corridor slots honor midstream core entity `leader_line_dock_side: "top" | "bottom"`
 *     (e.g. SpaceX Core, Mixue Da咖 6 Bases, Shangdao 31+9 Cold Chain) without polluting upstream/downstream columns!
 * - Preserves `forceLeftSideOnly` 100% identically for S6 so leader lines strictly dock away from the right-hand BOM ledger!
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
}

function resolveLinearStack(
  desiredStarts: readonly number[],
  minPos: number,
  maxPos: number,
  itemSpan: number,
  gap: number,
): number[] {
  if (desiredStarts.length === 0) return [];
  const step = itemSpan + gap;
  const xs = desiredStarts.map((d) => Math.max(minPos, Math.min(maxPos - itemSpan, d)));

  for (let i = 1; i < xs.length; i++) {
    if (xs[i]! < xs[i - 1]! + step) {
      xs[i] = xs[i - 1]! + step;
    }
  }
  if (xs[xs.length - 1]! > maxPos - itemSpan) {
    xs[xs.length - 1] = maxPos - itemSpan;
    for (let i = xs.length - 2; i >= 0; i--) {
      if (xs[i]! > xs[i + 1]! - step) {
        xs[i] = Math.max(minPos, xs[i + 1]! - step);
      }
    }
  }
  return xs;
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
  const placed = useMemo((): PlacedCallout[] => {
    if (widthPx < 200 || heightPx < 160 || items.length === 0) return [];

    const sideCardWidth =
      cardWidthOverridePx !== undefined
        ? cardWidthOverridePx
        : forceLeftSideOnly
          ? Math.min(188, Math.max(138, Math.floor(widthPx * 0.34)))
          : Math.min(198, Math.max(148, Math.floor(widthPx * 0.218)));
    const centerCardWidth = Math.min(244, Math.max(176, Math.floor(widthPx * 0.27)));
    const cardHeight = 44;
    const marginX = 10;
    // Ensure S2 4-side callouts clear the 4-column top KPI buoy row (even when 2-line KPIs wrap to ~106px)
    const effectiveTopInsetPx = forceLeftSideOnly
      ? topSafeInsetPx
      : Math.max(topSafeInsetPx, 114);

    type RawEntry = {
      item: LeaderCalloutItem;
      side: 'left' | 'right' | 'top' | 'bottom';
      anchorX: number;
      anchorY: number;
    };

    const leftBucket: RawEntry[] = [];
    const rightBucket: RawEntry[] = [];
    const topBucket: RawEntry[] = [];
    const bottomBucket: RawEntry[] = [];

    const centerCorridorMinX = marginX + sideCardWidth + 14;
    const centerCorridorMaxX = widthPx - marginX - sideCardWidth - 14;
    const canFitCenterCards =
      !forceLeftSideOnly && centerCorridorMaxX - centerCorridorMinX >= centerCardWidth;

    for (const item of items) {
      const ax = Math.max(16, Math.min(widthPx - 16, item.anchorUv[0] * widthPx));
      const ay = Math.max(
        effectiveTopInsetPx + 6,
        Math.min(heightPx - bottomSafeInsetPx - 6, item.anchorUv[1] * heightPx),
      );

      let resolvedSide: 'left' | 'right' | 'top' | 'bottom';
      if (forceLeftSideOnly) {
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

      const entry: RawEntry = { item, side: resolvedSide, anchorX: ax, anchorY: ay };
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
    const maxY = Math.max(minY + cardHeight + 10, heightPx - bottomSafeInsetPx);

    const leftYs = resolveLinearStack(
      leftBucket.map((e) => e.anchorY - cardHeight / 2),
      minY,
      maxY,
      cardHeight,
      5,
    );
    const rightYs = resolveLinearStack(
      rightBucket.map((e) => e.anchorY - cardHeight / 2),
      minY,
      maxY,
      cardHeight,
      6,
    );
    const topXs = resolveLinearStack(
      topBucket.map((e) => e.anchorX - centerCardWidth / 2),
      centerCorridorMinX,
      centerCorridorMaxX,
      centerCardWidth,
      10,
    );
    const bottomXs = resolveLinearStack(
      bottomBucket.map((e) => e.anchorX - centerCardWidth / 2),
      centerCorridorMinX,
      centerCorridorMaxX,
      centerCardWidth,
      10,
    );

    // Compute strict zero-crossing gutter entry rails for left & right stacks!
    const leftCardEdgeX = marginX + sideCardWidth;
    const minLeftAnchorX =
      leftBucket.length > 0
        ? Math.min(...leftBucket.map((e) => e.anchorX))
        : leftCardEdgeX + 36;
    const leftEntryRailX = Math.max(
      leftCardEdgeX + 12,
      Math.min(minLeftAnchorX - 8, leftCardEdgeX + 34),
    );

    const rightCardLeftX = widthPx - marginX - sideCardWidth;
    const maxRightAnchorX =
      rightBucket.length > 0
        ? Math.max(...rightBucket.map((e) => e.anchorX))
        : rightCardLeftX - 36;
    const rightEntryRailX = Math.min(
      rightCardLeftX - 12,
      Math.max(maxRightAnchorX + 8, rightCardLeftX - 34),
    );

    const out: PlacedCallout[] = [];

    leftBucket.forEach((e, idx) => {
      const labelY = leftYs[idx]!;
      const cardMidY = labelY + cardHeight / 2;
      const stubX = leftCardEdgeX + 6;
      const railX = Math.min(e.anchorX - 4, leftEntryRailX);
      const polyPoints =
        railX > stubX + 2
          ? `${leftCardEdgeX},${cardMidY} ${stubX},${cardMidY} ${railX},${e.anchorY} ${e.anchorX},${e.anchorY}`
          : `${leftCardEdgeX},${cardMidY} ${e.anchorX},${e.anchorY}`;

      out.push({
        item: e.item,
        side: 'left',
        anchorX: e.anchorX,
        anchorY: e.anchorY,
        labelX: marginX,
        labelY,
        cardWidth: sideCardWidth,
        cardHeight,
        polyPoints,
      });
    });

    rightBucket.forEach((e, idx) => {
      const labelY = rightYs[idx]!;
      const cardMidY = labelY + cardHeight / 2;
      const stubX = rightCardLeftX - 6;
      const railX = Math.max(e.anchorX + 4, rightEntryRailX);
      const polyPoints =
        railX < stubX - 2
          ? `${rightCardLeftX},${cardMidY} ${stubX},${cardMidY} ${railX},${e.anchorY} ${e.anchorX},${e.anchorY}`
          : `${rightCardLeftX},${cardMidY} ${e.anchorX},${e.anchorY}`;

      out.push({
        item: e.item,
        side: 'right',
        anchorX: e.anchorX,
        anchorY: e.anchorY,
        labelX: rightCardLeftX,
        labelY,
        cardWidth: sideCardWidth,
        cardHeight,
        polyPoints,
      });
    });

    topBucket.forEach((e, idx) => {
      const labelX = topXs[idx]!;
      const labelY = minY;
      const cardBottomY = labelY + cardHeight;
      const cardMidX = labelX + centerCardWidth / 2;
      const elbowY = Math.min(e.anchorY - 6, cardBottomY + 12);
      const polyPoints =
        e.anchorY > cardBottomY + 8
          ? `${cardMidX},${cardBottomY} ${cardMidX},${elbowY} ${e.anchorX},${elbowY} ${e.anchorX},${e.anchorY}`
          : `${cardMidX},${cardBottomY} ${e.anchorX},${e.anchorY}`;

      out.push({
        item: e.item,
        side: 'top',
        anchorX: e.anchorX,
        anchorY: e.anchorY,
        labelX,
        labelY,
        cardWidth: centerCardWidth,
        cardHeight,
        polyPoints,
      });
    });

    bottomBucket.forEach((e, idx) => {
      const labelX = bottomXs[idx]!;
      const labelY = Math.max(minY, maxY - cardHeight);
      const cardTopY = labelY;
      const cardMidX = labelX + centerCardWidth / 2;
      const elbowY = Math.max(e.anchorY + 6, cardTopY - 12);
      const polyPoints =
        e.anchorY < cardTopY - 8
          ? `${cardMidX},${cardTopY} ${cardMidX},${elbowY} ${e.anchorX},${elbowY} ${e.anchorX},${e.anchorY}`
          : `${cardMidX},${cardTopY} ${e.anchorX},${e.anchorY}`;

      out.push({
        item: e.item,
        side: 'bottom',
        anchorX: e.anchorX,
        anchorY: e.anchorY,
        labelX,
        labelY,
        cardWidth: centerCardWidth,
        cardHeight,
        polyPoints,
      });
    });

    return out;
  }, [
    items,
    widthPx,
    heightPx,
    forceLeftSideOnly,
    cardWidthOverridePx,
    topSafeInsetPx,
    bottomSafeInsetPx,
  ]);

  if (placed.length === 0) return null;

  return (
    <div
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

      {/* Native DOM Razor-Sharp Editorial Callout Cards */}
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
              minHeight: p.cardHeight,
              pointerEvents: onClickItem || onHoverItem ? 'auto' : 'none',
              cursor: onClickItem || onHoverItem ? 'pointer' : 'default',
              padding: '5px 8px',
              backgroundColor: p.item.active
                ? 'var(--prussian-soft)'
                : isCenterCoreCard
                  ? 'color-mix(in srgb, var(--surface) 96%, var(--prussian-soft))'
                  : 'color-mix(in srgb, var(--surface) 93%, transparent)',
              border: `1px solid ${borderStroke}`,
              borderLeft:
                p.item.accentColor && !forceLeftSideOnly
                  ? `3px solid ${p.item.active ? 'var(--prussian)' : p.item.accentColor}`
                  : `1px solid ${borderStroke}`,
              borderRadius: 'var(--radius-control)',
              opacity: p.item.dimmed ? 0.3 : 1,
              transition: 'opacity 120ms ease, border-color 120ms ease, background-color 120ms ease',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
              gap: 2,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 4,
              }}
            >
              <span
                style={{
                  fontSize: 11.5,
                  fontWeight: 700,
                  color: 'var(--ink)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
                title={p.item.title}
              >
                {p.item.title}
              </span>
              {p.item.metricBadge && (
                <span
                  className="tabular-nums-mono"
                  style={{
                    fontSize: 10.5,
                    fontWeight: 700,
                    color: isCenterCoreCard ? '#FFFFFF' : 'var(--prussian)',
                    backgroundColor: isCenterCoreCard ? 'var(--prussian)' : 'var(--prussian-soft)',
                    padding: '0px 5px',
                    borderRadius: 3,
                    flexShrink: 0,
                  }}
                >
                  {p.item.metricBadge}
                </span>
              )}
            </div>
            {p.item.subtitle && (
              <div
                style={{
                  fontSize: 10.5,
                  color: 'var(--ink-secondary)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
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
