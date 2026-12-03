import { useEffect } from 'react';
import { windowHidden } from '../audio/AudioEngine.js';

/** Run `draw` every animation frame while the component is shown. */
export function useMeterLoop(draw, deps) {
  useEffect(() => {
    let raf;
    // nothing to see while the window is hidden: skip the drawing, keep the CPU for audio
    const loop = () => { raf = requestAnimationFrame(loop); if (!windowHidden()) draw(); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
}
