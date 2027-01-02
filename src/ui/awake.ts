/** Empêche l'écran de s'éteindre : un téléphone verrouillé couperait la table. */
export function stayAwake(): () => void {
  let lock: WakeLockSentinel | null = null;
  let stopped = false;
  const ask = async () => {
    if (document.visibilityState !== 'visible' || stopped) return;
    lock = await navigator.wakeLock?.request('screen').catch(() => null) ?? null;
    if (stopped) void lock?.release();
  };
  document.addEventListener('visibilitychange', ask);
  void ask();
  return () => {
    stopped = true;
    document.removeEventListener('visibilitychange', ask);
    void lock?.release();
  };
}
