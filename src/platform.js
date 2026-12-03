// Which build this is: the website (marketing pages + web studio) or the
// desktop app, which opens straight into the studio. Set by `npm run build:app`.
export const IS_APP = import.meta.env.VITE_TARGET === 'app';

/** True when running inside the Velstave desktop app window. */
export const IN_DESKTOP = IS_APP || (typeof window !== 'undefined' && !!window.slatewaveDesktop);
