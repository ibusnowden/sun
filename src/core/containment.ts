/**
 * Sun's containment assumes two things: that Sun is the only boundary around
 * the model, and that a human is present to approve what it wants to run.
 * Three mechanisms follow from that assumption — bubblewrap around `bash`,
 * `PathGuard` around the file tools, and an approval prompt before every
 * shell command.
 *
 * Inside a benchmark container both assumptions are false. The container is
 * the boundary, and nobody is watching. Left on, the three mechanisms do not
 * make the run safer, they make it unmeasurable: `/usr` is read-only and
 * `/etc` is unmounted, so a package cannot be installed or a system file
 * edited, and a non-interactive approval prompt denies every command outright.
 * A score collected that way describes Sun's containment, not Sun.
 *
 * `SUN_UNATTENDED=1` drops all three together. They are deliberately one
 * switch rather than three: a run with the sandbox off but approvals still
 * denying would score near zero and look like a weak agent instead of a
 * misconfiguration. Interactive use is unaffected — the switch is opt-in, and
 * actions that leave the machine entirely (`publish`) still ask regardless.
 */
export function unattended(): boolean {
  const value = (process.env.SUN_UNATTENDED ?? "").trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes";
}
