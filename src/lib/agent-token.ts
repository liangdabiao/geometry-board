// Thin re-export so app code can use the `@/lib` alias; the single
// implementation lives in shared/ so the agent-worker verifies exactly
// what we sign here.
export {
	signAgentToken,
	verifyAgentToken,
} from "../../shared/agent-token";
