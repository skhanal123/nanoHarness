/** createServer implementation (fixture needle for L4 locate). */
export function createServer(): { listen: () => void } {
  return { listen() {} };
}