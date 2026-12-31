// Present only when the desktop app runs this server as a helper process
declare namespace NodeJS {
  interface Process { parentPort?: { on(event: 'message', f: (e: { data: unknown }) => void): void; postMessage(message: unknown): void } }
}
