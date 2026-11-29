/**
 * Financial roadmap: the seven capital stages and what each one asks of Dwight.
 * Secondary context for Finance (Plan scene); the actual numbers come first.
 */
import { FINANCE_STAGES } from "./finance-snapshot";

export type RoadmapView = "OVERVIEW" | "PAYOUT PLAN" | "ACCOUNTS + DATA";
export type CapitalStagePlan = {
  objective: string;
  gate: string;
  actions: readonly string[];
  cta: string;
  view: RoadmapView;
};

export const CAPITAL_STAGE_DETAILS: Record<(typeof FINANCE_STAGES)[number], CapitalStagePlan> = {
  DEBT: {
    objective: "Clear personal revolving debt while protecting the cash needed for required obligations.",
    gate: "Move on when personal debt is cleared and the next month is not being funded by new card balances.",
    actions: [
      "Confirm each personal card balance, statement minimum, due date, and APR data.",
      "Use the payout planner before extra debt payments so cash reserves and required bills stay visible.",
      "Keep authorized-user balances separate from your own payoff decisions.",
    ],
    cta: "OPEN PAYOUT PLAN",
    view: "PAYOUT PLAN",
  },
  STABILITY: {
    objective: "Make the financial base predictable before trying to scale lifestyle or risk.",
    gate: "Move on when obligations are covered consistently and cash is no longer swinging around one payout.",
    actions: [
      "Review available cash versus reported bank balances.",
      "Confirm the recurring obligations that must be protected before optional spending.",
      "Build a repeatable monthly cash-flow rhythm instead of reacting transaction by transaction.",
    ],
    cta: "REVIEW ACCOUNT DATA",
    view: "ACCOUNTS + DATA",
  },
  RESERVES: {
    objective: "Build a durable cash floor that protects you from needing debt when income is uneven.",
    gate: "Move on after the reserve target is actually funded and kept separate from normal spending.",
    actions: [
      "Track the $10K cash milestone against current reported liquidity.",
      "Keep emergency/reserve money separate from spending and business operating cash.",
      "Refill the reserve before expanding lifestyle after a drawdown.",
    ],
    cta: "REVIEW CASH POSITION",
    view: "OVERVIEW",
  },
  CREDIT: {
    objective: "Keep revolving credit healthy while debt stays controlled.",
    gate: "Move on when balances, payments, statement timing, and utilization are consistently managed.",
    actions: [
      "Review each personal card limit and utilization instead of using one blended number.",
      "Keep reported due dates and statement information current before making credit decisions.",
      "Avoid adding new revolving balances just to chase a score outcome.",
    ],
    cta: "REVIEW ACCOUNT DATA",
    view: "ACCOUNTS + DATA",
  },
  CAPITAL: {
    objective: "Stack deployable cash for business, trading leverage, and high-return opportunities without touching the safety floor.",
    gate: "Move on when deployable capital is distinct from reserves and required operating cash.",
    actions: [
      "Separate reserve cash, business operating cash, and deployable opportunity capital.",
      "Assign new payouts deliberately instead of letting idle cash become lifestyle spending.",
      "Only scale risk from capital that can be lost without damaging the base.",
    ],
    cta: "PLAN NEXT PAYOUT",
    view: "PAYOUT PLAN",
  },
  INVESTING: {
    objective: "Turn excess capital into long-term ownership without starving near-term obligations.",
    gate: "Move on when investing is repeatable and does not compete with debt, reserves, or required cash.",
    actions: [
      "Review current brokerage and retirement balances before adding new contributions.",
      "Keep long-term investing separate from short-term trading capital.",
      "Use repeatable contributions rather than one-off emotional allocation decisions.",
    ],
    cta: "REVIEW ACCOUNT DATA",
    view: "ACCOUNTS + DATA",
  },
  ASSETS: {
    objective: "Acquire larger assets only when ownership strengthens the system instead of draining it.",
    gate: "This stage stays active only while cash, debt, reserves, and ongoing ownership costs remain supportable.",
    actions: [
      "Measure the full ongoing cost of an asset, not only its purchase price.",
      "Preserve post-purchase cash instead of emptying the reserve for a down payment.",
      "Treat lifestyle assets as downstream of capital strength, not as proof of it.",
    ],
    cta: "REVIEW CAPITAL BASE",
    view: "OVERVIEW",
  },
};

