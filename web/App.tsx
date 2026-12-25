import React from 'react';
import { useWorkbenchStore } from './store/useWorkbenchStore.js';
import { useAnatomiaBridge } from './lib/hooks/useAnatomiaBridge.js';
import { useSensitivityWorker } from './worker/useSensitivityWorker.js';
import { LeftNavigationRail } from './components/layout/LeftNavigationRail.js';
import { TopCommandBar } from './components/layout/TopCommandBar.js';
import { RightSandboxPane } from './components/layout/RightSandboxPane.js';
import { PersistentCanvasHost } from './scene3d/PersistentCanvasHost.js';
import { CausalDagModal } from './components/common/CausalDagModal.js';
import { MethodologyDrawerModal } from './components/methodology/MethodologyDrawerModal.js';
import { S1MarketStage } from './stages/S1MarketStage.js';
import { S2ValueChainStage } from './stages/S2ValueChainStage.js';
import { S3PeerArenaStage } from './stages/S3PeerArenaStage.js';
import { S4CompanyLedgerStage } from './stages/S4CompanyLedgerStage.js';
import { S5ScalingStage } from './stages/S5ScalingStage.js';
import { S6UnitModelStage } from './stages/S6UnitModelStage.js';
import { ValuationHubStage } from './stages/ValuationHubStage.js';

/**
 * Company Anatomia v2.2 — Three-Pane Flagship Workbench Root:
 * - Left Rail: 228px normally -> auto-collapses to 60px icon strip upon entering S6 so S6 drawing pane >= 360px
 *   across 1280px / 1440px / 1920px viewports (`A-04`, `A-21`);
 * - Center Stage: Single Persistent `<Canvas>` (`PersistentCanvasHost`, strictly 1 WebGL context across session)
 *   + above-the-fold transparent stage + below-the-fold `AnatomyPlateCard` precision 2D plates (`A-05`, `A-19`);
 * - Right Resident Physics Sandbox: 340px default expanded (`rightSandboxCollapsed = false`), collapsible to 44px (`A-06`).
 */
export const App: React.FC = () => {
  useAnatomiaBridge();
  useSensitivityWorker();

  const activeLayer = useWorkbenchStore((s) => s.activeLayer);
  const previousLayer = useWorkbenchStore((s) => s.previousLayer);
  const morphActive = useWorkbenchStore((s) => s.morphState.active);
  const morphPhase = useWorkbenchStore((s) => s.morphState.phase);
  const leftRailManualCollapsed = useWorkbenchStore((s) => s.leftRailManualCollapsed);
  const rightSandboxCollapsed = useWorkbenchStore((s) => s.rightSandboxCollapsed);

  // Entering S6 automatically collapses Left Rail to 60px per scene.s6_unit_economics.auto_collapse_left_rail_px (A-04 & A-21)
  const effectiveLeftCollapsed = activeLayer === 'S6' || leftRailManualCollapsed;
  const leftWidthPx = effectiveLeftCollapsed ? 60 : 228;
  const rightWidthPx = rightSandboxCollapsed ? 44 : 340;

  // Hand off cleanly at t=340ms (`cutaway_settle`) so 3D canvas never ghosts across the collapsed rail (N1)
  const isMorph3DActive =
    morphActive && (morphPhase === 'camera_align' || morphPhase === 'blueprint_grid');
  const is3DStageActive =
    activeLayer === 'S1' ||
    activeLayer === 'S2' ||
    activeLayer === 'S3' ||
    activeLayer === 'S5' ||
    isMorph3DActive;

  // Snap grid columns synchronously on S6 entry AND exit so rapid S6 -> S5 -> S6 switches NEVER catch a mid-transition rail! (N1, A-20)
  const snapGridForS6 = activeLayer === 'S6' || previousLayer === 'S6' || morphActive;

  return (
    <div
      className="anatomia-workbench"
      data-testid="anatomia-workbench-root"
      style={{
        gridTemplateColumns: `${leftWidthPx}px minmax(0, 1fr) ${rightWidthPx}px`,
        transition: snapGridForS6 ? 'none' : undefined,
      }}
    >
      <LeftNavigationRail collapsed={effectiveLeftCollapsed} />

      <div className="center-main-column">
        <TopCommandBar />

        <main className="center-stage-scroll" data-testid="center-stage-scroll">
          {/* Single Persistent WebGL <Canvas> Host: NEVER unmounts across layer switches (webglContextCount === 1),
              sits inside the top 520px hero slot when on S1/S2/S3/S5 or during 450ms Blueprint Morph,
              and sleeps (`frameloop="never"`, `opacity: 0`, `pointerEvents: none`) on S4/S6/VALUATION */}
          <div
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              height: 520,
              zIndex: is3DStageActive ? 6 : 0,
              pointerEvents: is3DStageActive ? 'auto' : 'none',
            }}
          >
            <PersistentCanvasHost />
          </div>

          <div style={{ position: 'relative', zIndex: 8, pointerEvents: is3DStageActive ? 'none' : 'auto' }}>
            {activeLayer === 'S1' && <StagePointerBridge><S1MarketStage /></StagePointerBridge>}
            {activeLayer === 'S2' && <StagePointerBridge><S2ValueChainStage /></StagePointerBridge>}
            {activeLayer === 'S3' && <StagePointerBridge><S3PeerArenaStage /></StagePointerBridge>}
            {activeLayer === 'S4' && <S4CompanyLedgerStage />}
            {activeLayer === 'S5' && <StagePointerBridge><S5ScalingStage /></StagePointerBridge>}
            {activeLayer === 'S6' && <S6UnitModelStage />}
            {activeLayer === 'VALUATION' && <ValuationHubStage />}
          </div>
        </main>
      </div>

      <RightSandboxPane />
      <CausalDagModal />
      <MethodologyDrawerModal />
    </div>
  );
};

/**
 * Allows pointer events to pass through the transparent 520px hero spacer down to the persistent 3D `<Canvas>`
 * while keeping all KPI buoys and below-the-fold 2D `AnatomyPlateCard` elements fully interactive!
 */
const StagePointerBridge: React.FC<{ readonly children: React.ReactNode }> = ({ children }) => {
  return (
    <div
      style={{
        pointerEvents: 'none',
      }}
    >
      <style>{`
        .below-fold-plates, .hero-kpi-buoy {
          pointer-events: auto;
        }
      `}</style>
      {children}
    </div>
  );
};
