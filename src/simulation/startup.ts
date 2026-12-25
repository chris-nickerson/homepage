/** The seed in the address, or a new one. It fixes the departure point, the swans' route, the wind and the
 * storm's timing. */
export function flightSeed(query: string, random: () => number) {
  const value = new URLSearchParams(query).get("seed");
  return value !== null && /^\d{1,10}$/.test(value)
    ? Number(value) >>> 0
    : Math.floor(random() * 0x100000000);
}

/** Ends the current task so the browser can paint and handle input before startup continues.
 * `scheduler.yield` keeps startup's place in line; elsewhere a message avoids the clamping and
 * background throttling that `setTimeout` gets. */
export function nextTask(): Promise<void> {
  const scheduler = (
    globalThis as { scheduler?: { yield?: () => Promise<void> } }
  ).scheduler;
  if (scheduler?.yield) return scheduler.yield();
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => resolve();
    channel.port2.postMessage(null);
  });
}
