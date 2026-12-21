/// <reference types="vite/client" />

declare const __APP_VERSION__: string;

declare module 'virtual:lucide-icons-loaders' {
  const loaders: Record<string, () => Promise<Record<string, import('lucide-react').LucideIcon>>>;
  export default loaders;
}
