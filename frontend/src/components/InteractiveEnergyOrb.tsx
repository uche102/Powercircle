import { useEffect, useRef } from 'react';

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Decorative CSS-built 3D energy globe with lightweight pointer and scroll parallax. */
export function InteractiveEnergyOrb({ className = '' }: { className?: string }) {
  const sceneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const scene = sceneRef.current;
    const object = scene?.querySelector<HTMLElement>('.energy-object');
    if (!scene || !object) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) return;

    let pointerX = 0;
    let pointerY = 0;
    let scrollProgress = 0;
    let frame = 0;
    const render = () => {
      frame = 0;
      object.style.setProperty('--tilt-x', `${pointerY * -9 - scrollProgress * 5}deg`);
      object.style.setProperty('--tilt-y', `${pointerX * 13 + scrollProgress * 6}deg`);
      object.style.setProperty('--scroll-lift', `${-scrollProgress * 18}px`);
    };
    const scheduleRender = () => {
      if (!frame) frame = window.requestAnimationFrame(render);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      const bounds = scene.getBoundingClientRect();
      pointerX = clamp((event.clientX - bounds.left - bounds.width / 2) / (bounds.width / 2 || 1), -1, 1);
      pointerY = clamp((event.clientY - bounds.top - bounds.height / 2) / (bounds.height / 2 || 1), -1, 1);
      scheduleRender();
    };
    const onPointerLeave = () => {
      pointerX = 0;
      pointerY = 0;
      scheduleRender();
    };
    const onScroll = () => {
      const bounds = scene.getBoundingClientRect();
      scrollProgress = clamp((window.innerHeight * 0.55 - bounds.top) / Math.max(window.innerHeight, 1), -0.55, 0.55);
      scheduleRender();
    };
    scene.addEventListener('pointermove', onPointerMove, { passive: true });
    scene.addEventListener('pointerleave', onPointerLeave, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    onScroll();

    return () => {
      scene.removeEventListener('pointermove', onPointerMove);
      scene.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return <div ref={sceneRef} className={`energy-scene ${className}`} aria-hidden="true">
    <div className="energy-object">
      <div className="energy-orbit energy-orbit-one" />
      <div className="energy-orbit energy-orbit-two" />
      <div className="energy-orbit energy-orbit-three" />
      <div className="energy-globe"><span className="energy-globe-shine" /></div>
      <span className="energy-node energy-node-one" />
      <span className="energy-node energy-node-two" />
      <span className="energy-node energy-node-three" />
    </div>
    <span className="energy-scene-caption">Clean energy · connected</span>
  </div>;
}
