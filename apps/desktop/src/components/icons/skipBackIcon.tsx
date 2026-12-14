import { useRef } from "react";
import { useIconAnimation } from "../../hooks/useIconAnimation";

const SKIP_TIMING: KeyframeAnimationOptions = { duration: 450, easing: "ease-in-out" };
const ARROW_FRAMES: Keyframe[] = [
    { transform: "translateX(0px)" },
    { transform: "translateX(-2.5px)", offset: 0.4 },
    { transform: "translateX(0px)" },
];
const STOP_FRAMES: Keyframe[] = [
    { transform: "translateX(0px)" },
    { transform: "translateX(-1px)", offset: 0.4 },
    { transform: "translateX(0px)" },
];

function runFrames(element: SVGPathElement | null, frames: Keyframe[]) {
    if (!element || typeof element.animate !== "function") return;
    element.getAnimations?.().forEach((animation) => animation.cancel());
    element.animate(frames, SKIP_TIMING);
}

export function SkipBackIcon({ ref, size = 24 }: AnimatedIconProps) {
    const arrowRef = useRef<SVGPathElement>(null);
    const stopRef = useRef<SVGPathElement>(null);
    useIconAnimation(ref, () => {
        runFrames(arrowRef.current, ARROW_FRAMES);
        runFrames(stopRef.current, STOP_FRAMES);
    });
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path ref={arrowRef} d="M17.971 4.285A2 2 0 0 1 21 6v12a2 2 0 0 1-3.029 1.715l-9.997-5.998a2 2 0 0 1-.003-3.432z" />
            <path ref={stopRef} d="M3 20V4" />
        </svg>
    );
}
