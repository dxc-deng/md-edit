// markdown-it-task-lists ships no type declarations.
declare module 'markdown-it-task-lists' {
  interface TaskListsOptions {
    enabled?: boolean
    label?: boolean
  }
  function taskLists(md: unknown, options?: TaskListsOptions): void
  export = taskLists
}
