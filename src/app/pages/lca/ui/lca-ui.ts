/** Tailwind class strings shared by the LCA pages so they match the rest of the app. */
export const LCA_UI = {
  card: 'rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-white/[0.03]',
  title: 'text-xl font-semibold text-gray-800 dark:text-white/90',
  heading: 'text-sm font-semibold text-gray-800 dark:text-white/90',
  muted: 'text-sm text-gray-500 dark:text-gray-400',
  input: 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300',
  label: 'mb-1 block text-xs font-medium text-gray-600 dark:text-gray-400',
  button: 'inline-flex items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700',
  primary: 'inline-flex items-center justify-center gap-2 rounded-lg bg-brand-500 px-3 py-2 text-sm font-medium text-white hover:bg-brand-600 disabled:cursor-not-allowed disabled:opacity-50',
  danger: 'inline-flex items-center justify-center gap-2 rounded-lg border border-red-300 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-900/20',
  link: 'font-medium text-brand-500 hover:underline',
  error: 'rounded-lg bg-red-50 p-4 text-sm text-red-700 dark:bg-red-900/20 dark:text-red-400',
  table: 'w-full text-left text-sm text-gray-700 dark:text-gray-300',
  th: 'whitespace-nowrap border-b border-gray-200 px-3 py-2 text-xs font-medium uppercase text-gray-500 dark:border-gray-800 dark:text-gray-400',
  td: 'border-b border-gray-100 px-3 py-2 align-top dark:border-gray-800',
  modalBackdrop: 'fixed inset-0 z-99999 flex items-start justify-center overflow-y-auto bg-gray-900/50 p-4',
  modal: 'my-8 w-full max-w-2xl rounded-2xl bg-white p-6 shadow-xl dark:bg-gray-900',
} as const;
