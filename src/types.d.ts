/** 构建时由 vite.config.ts 注入的应用版本号（来自 package.json）。 */
declare const __APP_VERSION__: string

// markdown-it-task-lists ships no type declarations.
declare module 'markdown-it-task-lists' {
  interface TaskListsOptions {
    enabled?: boolean
    label?: boolean
  }
  function taskLists(md: unknown, options?: TaskListsOptions): void
  export = taskLists
}
