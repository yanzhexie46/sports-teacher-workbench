/// <reference types="vite/client" />

declare module './proxy/server.mjs' {
  export function handleApi(req: unknown, res: unknown): Promise<boolean>;
}
