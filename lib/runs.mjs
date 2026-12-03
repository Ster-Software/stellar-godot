// The terminal the game last ran in, per project (opened in the background: the game shows in its panel or window), like the Run bar of VS Code's Godot extension: a new start takes
// over that same terminal (what runs there is stopped first), Herstarten runs the last command again and Stoppen
// stops it. A terminal the user closed is forgotten, and the next start opens a new one; after the extension restarted
// a start takes its old tab over (terminal.find). `terminal` is the extension API's (terminal.run, rerun, stop, find).
/** The key a project's game terminal has in Stellar, to find it again after the extension restarted. */
export const terminalKey = (root) => `game:${root}`;

export function createRuns(terminal) {
  const runs = new Map(); // project root → { id, command, title }

  /**
   * `root`'s game terminal as known: from this run of the extension, else (after it restarted) the one Stellar kept
   * under its key (terminal.find, Stellar after 2.0.9), else none.
   */
  async function known(root) {
    if (runs.has(root)) return runs.get(root).id;
    return (await terminal.find?.(terminalKey(root)).catch(() => null)) || null;
  }

  /** Runs `command` in `root`'s game terminal, or in a new one when there is none (any more). */
  async function start(root, command, title) {
    const existing = await known(root);
    if (existing && await terminal.rerun(existing, command, { title, background: true })) {
      runs.set(root, { id: existing, command, title });
      return existing;
    }
    const { terminal: id } = await terminal.run(command, { title, cwd: root, background: true, key: terminalKey(root) });
    runs.set(root, { id, command, title });
    return id;
  }

  /** `act(run)` on `root`'s game terminal; false (and forgotten) when it is closed. */
  async function withRun(root, act) {
    const run = runs.get(root);
    if (!run) return false;
    if (await act(run)) return true;
    runs.delete(root);
    return false;
  }

  return {
    start,
    restart: (root) => withRun(root, (run) => terminal.rerun(run.id, run.command, { title: run.title, background: true })),
    stop: (root) => withRun(root, (run) => terminal.stop(run.id)),
    /** The id of `root`'s game terminal, or null (for its output). */
    terminalOf: (root) => runs.get(root)?.id ?? null,
    /** Every project with a game terminal. */
    roots: () => [...runs.keys()],
    /** Whether `root` has a game terminal (for Herstarten and Stoppen). */
    running: (root) => runs.has(root),
    /** Terminal `id` ended: whichever project ran in it has none any more. */
    forget(id) {
      for (const [root, run] of runs) if (run.id === id) runs.delete(root);
    },
  };
}
