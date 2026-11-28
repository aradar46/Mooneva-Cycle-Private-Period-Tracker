/** True when the phone asks for less motion (prefers-reduced-motion: reduce). For motion done in script; CSS uses its own @media rule in index.css. */
export const prefersReducedMotion = () =>
    typeof window !== 'undefined'
    && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
