// Setup hook for the Duo skill's duo-sim.mjs: node <skill>/kit/duo-sim.mjs --dir . --out /tmp/duo --routes "#today,#plans" --setup tests/e2e/duo-setup.mjs
import { onboard, act, logAll } from "/home/claude/spotter/tests/e2e/lib.mjs";
export default async (p) => { await onboard(p, "Kevin", { plan: "block-2-hypertrophy-strength-lean" }); };
