import type { HandoffResultPacket } from "../prompt/handoff.ts";

let activeTaskId: string | undefined;
let captured: HandoffResultPacket | undefined;

/** Reset collector before a nested worker `runAgent` invocation. */
export function beginWorkerHandoff(taskId: string): void {
  activeTaskId = taskId;
  captured = undefined;
}

export function endWorkerHandoff(): void {
  activeTaskId = undefined;
}

export function captureHandoffResult(packet: HandoffResultPacket): void {
  if (activeTaskId === undefined) {
    throw new Error("submit_handoff_result outside an active worker delegation");
  }
  if (packet.task_id !== activeTaskId) {
    throw new Error(
      `task_id mismatch: expected ${JSON.stringify(activeTaskId)}, got ${JSON.stringify(packet.task_id)}`,
    );
  }
  captured = packet;
}

export function takeCapturedHandoffResult(): HandoffResultPacket | undefined {
  const value = captured;
  captured = undefined;
  return value;
}