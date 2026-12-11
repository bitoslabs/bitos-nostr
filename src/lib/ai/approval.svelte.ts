/**
 * Reactive approval queue for AI edits.
 *
 * The session pauses on a `propose_*` tool call until the creator decides.
 * Only `apply()` mutates the project, and it does so through the host with a
 * stale-state check, so a proposal captured before an unrelated edit expires
 * instead of clobbering it.
 */
import type { MemeToolHost, StudioProposalBatch } from './tools/host';
import { applyProposal, describeBatch } from './tools/meme';

export type ProposalDecision = 'applied' | 'rejected' | 'expired';

export type ToolDecision = 'approved' | 'rejected';

export interface PendingProposal {
	id: string;
	callId: string;
	batch: StudioProposalBatch;
	/** Snapshot hash captured when the proposal arrived. */
	baseHash: string;
	/** Human-readable change lines for the card. */
	lines: string[];
}

export interface PendingToolRun {
	id: string;
	callId: string;
	serverName: string;
	toolName: string;
	args: Record<string, unknown>;
	destructive: boolean;
}

function newId(): string {
	if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
	return `prop-${Date.now().toString(36)}`;
}

class ApprovalStore {
	pending = $state<PendingProposal | null>(null);
	/** External MCP tool awaiting a Run/Cancel decision. */
	pendingTool = $state<PendingToolRun | null>(null);
	/** Why the last apply failed (stale state, host rejected the batch). */
	error = $state<string | null>(null);
	previewing = $state(false);

	private host: MemeToolHost | null = null;
	private settle: ((decision: ProposalDecision) => void) | null = null;
	private settleTool: ((decision: ToolDecision) => void) | null = null;

	/** Offer an external tool call; resolves when the creator runs or dismisses it. */
	offerTool(run: Omit<PendingToolRun, 'id'>): Promise<ToolDecision> {
		this.cancel();
		return new Promise<ToolDecision>((resolve) => {
			this.pendingTool = { ...run, id: newId() };
			this.settleTool = resolve;
		});
	}

	approveTool(): void {
		this.finishTool('approved');
	}

	rejectTool(): void {
		this.finishTool('rejected');
	}

	/** Offer a batch; resolves when the creator applies or dismisses it. */
	offer(callId: string, batch: StudioProposalBatch, host: MemeToolHost): Promise<ProposalDecision> {
		this.cancel();
		this.host = host;
		this.error = null;
		this.previewing = false;
		this.pending = {
			id: newId(),
			callId,
			batch,
			baseHash: host.snapshot().hash,
			lines: describeBatch(batch)
		};
		return new Promise<ProposalDecision>((resolve) => {
			this.settle = resolve;
		});
	}

	apply(): void {
		if (!this.pending || !this.host) return;
		const result = applyProposal(this.host, this.pending.batch, this.pending.baseHash);
		if (!result.ok) {
			this.error = result.reason;
			this.finish('expired');
			return;
		}
		this.host.clearPreview();
		this.finish('applied');
	}

	reject(): void {
		this.host?.clearPreview();
		this.finish('rejected');
	}

	/** Toggle the ghost overlay preview for additions. */
	togglePreview(): void {
		if (!this.pending || !this.host) return;
		if (this.previewing) {
			this.host.clearPreview();
			this.previewing = false;
			return;
		}
		this.host.previewBatch(this.pending.batch);
		this.previewing = true;
	}

	/** Abort any pending card (turn stopped, panel closed, conversation reset). */
	cancel(): void {
		if (this.pendingTool) this.finishTool('rejected');
		if (!this.pending) return;
		this.host?.clearPreview();
		this.finish('rejected');
	}

	private finish(decision: ProposalDecision): void {
		const settle = this.settle;
		this.settle = null;
		this.pending = null;
		this.previewing = false;
		this.host = null;
		settle?.(decision);
	}

	private finishTool(decision: ToolDecision): void {
		const settle = this.settleTool;
		this.settleTool = null;
		this.pendingTool = null;
		settle?.(decision);
	}
}

export const aiApprovals = new ApprovalStore();
