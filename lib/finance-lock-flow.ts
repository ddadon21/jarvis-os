/**
 * The Finances lock's unlock rules, kept apart from React and the DOM so tests can drive
 * the real sequence: a passcode check that succeeds only opens the page if the page
 * stayed visible for the whole check.
 */
export type FinanceLockPhase = "CHECKING" | "SET" | "LOCKED" | "OPEN" | "UNAVAILABLE";

/** The phase after the page is hidden: an open page locks; anything else stays as it is. */
export function phaseWhenHidden(current: FinanceLockPhase): FinanceLockPhase {
  return current === "OPEN" ? "LOCKED" : current;
}

/** Tracks one passcode check. */
export function createUnlockGuard() {
  let hiddenDuringCheck = false;
  return {
    /** A passcode check is starting. */
    begin() { hiddenDuringCheck = false; },
    /** The page was hidden (app switch, tab change, phone locked). */
    hidden() { hiddenDuringCheck = true; },
    /** The server accepted the passcode: open only if the page stayed visible throughout. */
    accepted(hiddenNow: boolean): FinanceLockPhase {
      return hiddenNow || hiddenDuringCheck ? "LOCKED" : "OPEN";
    },
  };
}
