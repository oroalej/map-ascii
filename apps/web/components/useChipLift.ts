import { useLayoutEffect, type RefObject } from 'react';
import { chipLift } from '@/lib/follow-chip';
import { useAtlasStore } from '@/state/store';
import { useTourStore } from '@/state/tour';

/**
 * Keep what sits at the bottom center (`.place` in FollowChip.module.css) above the HUD and the
 * tour card wherever they reach it.
 */
export function useChipLift(ref: RefObject<HTMLElement | null>) {
  const touring = useTourStore((s) => s.active !== null);
  const grabbed = useTourStore((s) => s.active?.run.grabbed ?? false);
  // Opening it moves the HUD, which no observer sees.
  const timeline = useAtlasStore((s) => s.timelineOpen);

  useLayoutEffect(() => {
    const chip = ref.current;
    if (!chip) return;
    const obstacles = [...document.querySelectorAll('[data-follow-obstacle]')];
    let lift = 0;
    const place = () => {
      const { left, right, top, bottom } = chip.getBoundingClientRect();
      const resting = { left, right, top: top + lift, bottom: bottom + lift };
      lift = chipLift(
        resting,
        obstacles.map((element) => element.getBoundingClientRect()),
      );
      chip.style.setProperty('--follow-lift', `${lift}px`);
    };
    chip.style.setProperty('--follow-lift', '0px');
    place();
    const observer = new ResizeObserver(place);
    for (const element of [chip, ...obstacles]) observer.observe(element);
    window.addEventListener('resize', place);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [ref, touring, grabbed, timeline]);
}
