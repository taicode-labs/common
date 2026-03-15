declare module 'vite-plugin-svgr' {
  const svgr: (...args: any[]) => any
  export default svgr
}

declare module 'vite-tsconfig-paths' {
  const tsconfigPaths: (...args: any[]) => any
  export default tsconfigPaths
}

declare module 'vite-plugin-i18next-loader' {
  const i18nextLoader: (...args: any[]) => any
  export default i18nextLoader
}

declare module 'vite-plugin-i18next-checker' {
  export const i18nextChecker: (...args: any[]) => any
}

declare module 'vite-plugin-pwa' {
  export const VitePWA: (...args: any[]) => any
}

declare module 'rollup-plugin-visualizer' {
  export const visualizer: (...args: any[]) => any
}
