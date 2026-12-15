import { visibleSoFar } from './answer';
import { MATERIAL_STEPS, MATERIAL_TURN_MS } from './material';
import type { ModelUsage } from './model';
import type { AssistantDeps, ResolvedModel } from './ports';
import type { Turn } from './turn';

/** The stream a person sees and the metadata the turn keeps. A handover or fallback replaces streamed text. */
export function modelCall(
  turn: Pick<Turn, 'emit' | 'called' | 'material'>,
  model: Pick<ResolvedModel, 'id' | 'title' | 'tools' | 'providerId'>,
  { clock, trace }: Pick<AssistantDeps, 'clock' | 'trace'>,
  carried: { tools: number; chars: number },
  indexed: number,
  handedOver: () => boolean,
) {
  let sent = '';
  const onText = (step: string) => {
    // Once the question is handed over, what the model writes is not the answer: nothing of it is shown.
    if (handedOver()) return;
    const visible = visibleSoFar(step);
    if (visible.startsWith(sent)) {
      if (visible.length > sent.length) turn.emit({ type: 'text', delta: visible.slice(sent.length) });
    } else turn.emit({ type: 'text', delta: visible, reset: true });
    sent = visible;
  };
  // The turn's record (D91): which model, what the call cost and where its trace is, never what was said.
  const started = clock().getTime();
  const called = (usage?: ModelUsage) => {
    const traceId = trace?.();
    turn.called = {
      model: { id: model.id, title: model.title },
      call: {
        providerId: model.providerId,
        durationMs: Math.max(0, clock().getTime() - started),
        ...(usage?.peakRequestBytes !== undefined ? { peakRequestBytes: usage.peakRequestBytes } : {}),
        ...(usage?.requestByteLimit !== undefined ? { requestByteLimit: usage.requestByteLimit } : {}),
        ...(usage?.steps !== undefined ? { steps: usage.steps } : {}),
        ...(usage?.inputTokens !== undefined ? { inputTokens: usage.inputTokens } : {}),
        ...(usage?.outputTokens !== undefined ? { outputTokens: usage.outputTokens } : {}),
        ...(usage?.finishReason ? { finishReason: usage.finishReason.slice(0, 40) } : {}),
        ...(traceId ? { traceId } : {}),
        // What the first step carried of tool definitions, and what stood in the index (D176 item 4).
        ...(model.tools ? { tools: carried.tools, toolChars: carried.chars, indexed } : {}),
        // The bounds of a turn that computed on working material (D176 item 5).
        ...(turn.material?.active() ? { toolSteps: MATERIAL_STEPS, turnMs: MATERIAL_TURN_MS } : {}),
      },
    };
  };
  return {
    onText,
    called,
    clear() {
      if (sent) turn.emit({ type: 'text', delta: '', reset: true });
      sent = '';
    },
  };
}
