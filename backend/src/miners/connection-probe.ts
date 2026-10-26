/**
 * Does the miner say it is on Wi-Fi? Some miners (Bitaxe, NerdAxe and the other AxeOS firmware) have a small web API that lists
 * the Wi-Fi network they joined. The mining API (cgminer, port 4028) does not report this, so this only looks for a Wi-Fi
 * network on the miner's own web API and says nothing when there is none. The dashboard then shows ethernet unless the owner
 * picked another connection under Miner settings → Network.
 */
export type Connection = 'ethernet' | 'wifi';

/** the JSON a miner answers on /api/system/info: Wi-Fi miners list their network name, signal or status */
export function connectionFromInfo(info: unknown): Connection | undefined {
  if (!info || typeof info !== 'object') return undefined;
  const o = info as Record<string, unknown>;
  const ssid = typeof o['ssid'] === 'string' && o['ssid'].trim() !== '';
  const rssi = typeof o['wifiRSSI'] === 'number' && o['wifiRSSI'] < 0;
  const status = typeof o['wifiStatus'] === 'string' && /connected/i.test(o['wifiStatus']) && !/disconnected|not connected/i.test(o['wifiStatus']);
  return ssid || rssi || status ? 'wifi' : undefined;
}

/** ask the miner's web API (read only, 2 s), or undefined when it has none */
export async function probeConnection(host: string, fetchImpl: typeof fetch = fetch): Promise<Connection | undefined> {
  try {
    const res = await fetchImpl(`http://${host}/api/system/info`, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) return undefined;
    return connectionFromInfo(await res.json());
  } catch {
    return undefined;
  }
}
