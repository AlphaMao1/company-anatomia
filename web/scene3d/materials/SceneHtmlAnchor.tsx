import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { createRoot, Root } from 'react-dom/client';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';

/**
 * React 19 & single-persistent-Canvas safe 3D->DOM anchor (`SceneHtmlAnchor`):
 * - Returns pure `<object3D>` to R3F's Three.js reconciler;
 * - Mounts native HTML children via `react-dom/client` `createRoot` inside a dedicated
 *   persistent `div[data-scene3d-portal-root]` container untouched by React sibling reconciliation,
 *   and defers `root.unmount()` to `queueMicrotask` on cleanup so React 19 NEVER throws
 *   `NotFoundError: Failed to execute 'removeChild'` during layer transitions!
 * - Projects the 3D `<object3D>` world position synchronously on mount and `useFrame` so
 *   `frameloop="demand"` renders pixel-accurate native DOM labels on frame 0.
 */

const PORTAL_ATTR = 'data-scene3d-portal-root';

function getOrCreatePortalRoot(canvasDom: HTMLCanvasElement): HTMLElement | null {
  const parent = canvasDom.parentElement;
  if (!parent || typeof document === 'undefined') return null;
  let root = parent.querySelector<HTMLElement>(`div[${PORTAL_ATTR}="true"]`);
  if (!root) {
    root = document.createElement('div');
    root.setAttribute(PORTAL_ATTR, 'true');
    root.style.position = 'absolute';
    root.style.inset = '0';
    root.style.overflow = 'hidden';
    root.style.pointerEvents = 'none';
    root.style.zIndex = '4';
    parent.appendChild(root);
  }
  return root;
}

export interface SceneHtmlAnchorProps {
  readonly position: readonly [number, number, number];
  readonly interactive?: boolean;
  readonly children: React.ReactNode;
}

export const SceneHtmlAnchor: React.FC<SceneHtmlAnchorProps> = ({
  position,
  interactive = false,
  children,
}) => {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);

  const objRef = useRef<THREE.Object3D | null>(null);
  const domRef = useRef<HTMLDivElement | null>(null);
  const reactRootRef = useRef<Root | null>(null);
  const tmpVec = useMemo(() => new THREE.Vector3(), []);

  const syncPosition = () => {
    const obj = objRef.current;
    const dom = domRef.current;
    if (!obj || !dom) return;
    camera.updateMatrixWorld();
    obj.updateWorldMatrix(true, false);
    obj.getWorldPosition(tmpVec);
    tmpVec.project(camera);
    const x = (tmpVec.x * 0.5 + 0.5) * size.width;
    const y = (-tmpVec.y * 0.5 + 0.5) * size.height;
    dom.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) translate(-50%, -50%)`;
  };

  useLayoutEffect(() => {
    const portalRoot = getOrCreatePortalRoot(gl.domElement);
    if (!portalRoot || typeof document === 'undefined') return undefined;

    const hostDiv = document.createElement('div');
    hostDiv.style.position = 'absolute';
    hostDiv.style.left = '0';
    hostDiv.style.top = '0';
    hostDiv.style.willChange = 'transform';
    hostDiv.style.pointerEvents = interactive ? 'auto' : 'none';
    if (interactive) {
      hostDiv.setAttribute('data-overlay-interactive', 'true');
    }
    portalRoot.appendChild(hostDiv);

    domRef.current = hostDiv;
    const root = createRoot(hostDiv);
    reactRootRef.current = root;
    root.render(<>{children}</>);
    syncPosition();

    return () => {
      domRef.current = null;
      reactRootRef.current = null;
      queueMicrotask(() => {
        try {
          root.unmount();
        } catch {}
        if (hostDiv.parentNode) {
          hostDiv.parentNode.removeChild(hostDiv);
        }
      });
    };
  }, [gl.domElement]);

  useLayoutEffect(() => {
    if (domRef.current) {
      domRef.current.style.pointerEvents = interactive ? 'auto' : 'none';
      if (interactive) {
        domRef.current.setAttribute('data-overlay-interactive', 'true');
      } else {
        domRef.current.removeAttribute('data-overlay-interactive');
      }
    }
    if (reactRootRef.current) {
      reactRootRef.current.render(<>{children}</>);
    }
    syncPosition();
  });

  useEffect(() => {
    syncPosition();
    const raf =
      typeof requestAnimationFrame !== 'undefined'
        ? requestAnimationFrame(() => syncPosition())
        : 0;
    return () => {
      if (raf && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(raf);
      }
    };
  }, [position[0], position[1], position[2], size.width, size.height, camera]);

  useFrame(() => {
    syncPosition();
  });

  return <object3D ref={objRef} position={[position[0], position[1], position[2]]} />;
};
