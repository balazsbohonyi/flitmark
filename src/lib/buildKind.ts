/**
 * Whether this build has developer tools: a dev build (`pnpm dev`, `pnpm tauri dev`) has them, a
 * production build has none. Rust decides the same thing with `debug_assertions`; the two differ
 * only for `pnpm tauri build --debug`, where the UI hides a window Rust would still open.
 * Read at call time, so a test can stub `import.meta.env.DEV`.
 */
export const devtoolsAvailable = (): boolean => import.meta.env.DEV
