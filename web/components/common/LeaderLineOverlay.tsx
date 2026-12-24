import React, { useMemo } from 'react';

/**
 * Edge-docked collision-free 1px engineering leader-line overlay (A-12, A-21, B-02):
 * - Keeps callout typography in crisp native DOM (immune to WebGL DPR downscaling);
 * - Resolves vertical collisions per dock side (`left` | `right`) with minimum gap constraints
 *   so callouts never overlap or clip at 1280px / 1440px / 1920px;
 * - Supports `forceLeftSideOnly` for S6 so leader lines strictly dock away from the right-hand BOM ledger!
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
  readonly side: 'left' | 'right';
  readonly anchorX: number;
  readonly anchorY: number;
  readonly labelX: number;
  readonly labelY: number;
  readonly cardWidth: number;
  readonly cardHeight: number;
}

function resolveVerticalStack(
  entries: Array<{
    item: LeaderCalloutItem;
    side: 'left' | 'right';
    anchorX: number;
    anchorY: number;
    desiredY: number;
  }>,
  minY: number,
  maxY: number,
  cardHeight: number,
  gap: number,
): number[] {
  if (entries.length === 0) return [];
  const step = cardHeight + gap;
  const ys = entries.map((e) => Math.max(minY, Math.min(maxY - cardHeight, e.desiredY)));

  // Forward pass: push overlapping cards downward
  for (let i = 1; i < ys.length; i++) {
    if (ys[i]! < ys[i - 1]! + step) {
      ys[i] = ys[i - 1]! + step;
    }
  }
  // Backward pass: clamp to bottom & push upward if needed
  if (ys[ys.length - 1]! > maxY - cardHeight) {
    ys[ys.length - 1] = maxY - cardHeight;
    for (let i = ys.length - 2; i >= 0; i--) {
      if (ys[i]! > ys[i + 1]! - step) {
        ys[i] = Math.max(minY, ys[i + 1]! - step);
      }
    }
  }
  return ys;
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

    const cardWidth =
      cardWidthOverridePx !== undefined
        ? cardWidthOverridePx
        : forceLeftSideOnly
          ? Math.min(188, Math.max(138, Math.floor(widthPx * 0.34)))
          : Math.min(220, Math.max(156, Math.floor(widthPx * 0.24)));
    const cardHeight = 46;
    const marginX = 12;

    const leftBucket: Array<{
      item: LeaderCalloutItem;
      side: 'left' | 'right';
      anchorX: number;
      anchorY: number;
      desiredY: number;
    }> = [];
    const rightBucket: typeof leftBucket = [];

    for (const item of items) {
      const ax = Math.max(16, Math.min(widthPx - 16, item.anchorUv[0] * widthPx));
      const ay = Math.max(topSafeInsetPx, Math.min(heightPx - bottomSafeInsetPx, item.anchorUv[1] * heightPx));
      const resolvedSide: 'left' | 'right' = forceLeftSideOnly
        ? 'left'
        : item.dockSide === 'left'
          ? 'left'
          : item.dockSide === 'right'
            ? 'right'
            : item.anchorUv[0] <= 0.5
              ? 'left'
              : 'right';

      const entry = {
        item,
        side: resolvedSide,
        anchorX: ax,
        anchorY: ay,
        desiredY: ay - cardHeight / 2,
      };
      if (resolvedSide === 'left') leftBucket.push(entry);
      else rightBucket.push(entry);
    }

    leftBucket.sort((a, b) => a.anchorY - b.anchorY);
    rightBucket.sort((a, b) => a.anchorY - b.anchorY);

    const minY = topSafeInsetPx;
    const maxY = Math.max(minY + cardHeight + 10, heightPx - bottomSafeInsetPx);

    const leftYs = resolveVerticalStack(leftBucket, minY, maxY, cardHeight, 6);
    const rightYs = resolveVerticalStack(rightBucket, minY, maxY, cardHeight, 6);

    const out: PlacedCallout[] = [];
    leftBucket.forEach((e, idx) => {
      out.push({
        item: e.item,
        side: 'left',
        anchorX: e.anchorX,
        anchorY: e.anchorY,
        labelX: marginX,
        labelY: leftYs[idx]!,
        cardWidth,
        cardHeight,
      });
    });
    rightBucket.forEach((e, idx) => {
      out.push({
        item: e.item,
        side: 'right',
        anchorX: e.anchorX,
        anchorY: e.anchorY,
        labelX: widthPx - marginX - cardWidth,
        labelY: rightYs[idx]!,
        cardWidth,
        cardHeight,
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
      {/* 1px Crisp Engineering Orthogonal-Elbow Leader Lines */}
      <svg
        width={widthPx}
        height={heightPx}
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
      >
        {placed.map((p) => {
          const lineStartX =
            p.side === 'left' ? p.labelX + p.cardWidth : p.labelX;
          const lineStartY = p.labelY + p.cardHeight / 2;
          const elbowX =
            p.side === 'left'
              ? Math.min(p.anchorX - 8, lineStartX + 18)
              : Math.max(p.anchorX + 8, lineStartX - 18);
          const stroke = p.item.active
            ? 'var(--prussian)'
            : p.item.accentColor ?? 'var(--ink-muted)';
          const opacity = p.item.dimmed ? 0.25 : p.item.active ? 1 : 0.72;

          return (
            <g key={p.item.id} opacity={opacity}>
              <polyline
                points={`${lineStartX},${lineStartY} ${elbowX},${lineStartY} ${p.anchorX},${p.anchorY}`}
                fill="none"
                stroke={stroke}
                strokeWidth={p.item.active ? 1.5 : 1}
              />
              <circle cx={p.anchorX} cy={p.anchorY} r={2.6} fill={stroke} />
            </g>
          );
        })}
      </svg>

      {/* Native DOM Razor-Sharp Callout Labels */}
      {placed.map((p) => (
        <div
          key={p.item.id}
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
            cursor: onClickItem ? 'pointer' : 'default',
            padding: '5px 8px',
            backgroundColor: p.item.active
              ? 'var(--prussian-soft)'
              : 'color-mix(in srgb, var(--surface) 92%, transparent)',
            border: `1px solid ${p.item.active ? 'var(--prussian)' : 'var(--border)'}`,
            borderRadius: 'var(--radius-control)',
            opacity: p.item.dimmed ? 0.32 : 1,
            transition: 'opacity 120ms ease, border-color 120ms ease',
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
                  fontSize: 11,
                  fontWeight: 700,
                  color: 'var(--prussian)',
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
      ))}
    </div>
  );
};
