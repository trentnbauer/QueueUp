/** True only in the GitHub Pages demo build (vite.demo.config.ts). A constant, so the normal build drops every demo branch. */
export const DEMO = import.meta.env.VITE_QUEUEUP_DEMO === 'true';
