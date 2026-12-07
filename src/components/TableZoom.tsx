/** Zoomable/pannable container for the betting table (buttons + two-finger pinch). */
import { useEffect, useRef } from 'react';

export const ZOOMS = [1, 1.5, 2, 2.5];

export function TableZoom({ zoom, setZoom, children }: { zoom: number; setZoom: (z: number) => void; children: React.ReactNode }) {
  const outer = useRef<HTMLDivElement>(null);
  const pinch = useRef<{ d: number; z: number } | null>(null);
  useEffect(() => {
    const el = outer.current!;
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const start = (e: TouchEvent) => {
      if (e.touches.length === 2) pinch.current = { d: dist(e.touches), z: zoomRef.current };
    };
    const move = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinch.current) {
        e.preventDefault();
        const z = Math.min(2.5, Math.max(1, (pinch.current.z * dist(e.touches)) / pinch.current.d));
        setZoomRef.current(Math.round(z * 10) / 10);
      }
    };
    const end = (e: TouchEvent) => {
      if (e.touches.length < 2) pinch.current = null;
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
    };
  }, []);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const setZoomRef = useRef(setZoom);
  setZoomRef.current = setZoom;
  // Keep the visible centre when zoom changes.
  const prev = useRef(zoom);
  useEffect(() => {
    const el = outer.current!;
    const ratio = zoom / prev.current;
    const cx = el.scrollLeft + el.clientWidth / 2;
    el.scrollLeft = cx * ratio - el.clientWidth / 2;
    prev.current = zoom;
  }, [zoom]);
  return (
    <div className={`table-zoom ${zoom > 1 ? 'zoomed' : ''}`} ref={outer} data-testid="table-zoom">
      <div className="table-zoom-inner" style={{ width: `${zoom * 100}%` }}>
        {children}
      </div>
    </div>
  );
}
