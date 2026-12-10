export function publicAddress(address: string): boolean {
  if (address.includes(':')) {
    // Accept global unicast only, excluding transition and special-use prefixes.
    if (!/^[0-9a-f:.]+$/i.test(address)) return false;
    let host: string;
    try { host = new URL('http://[' + address + ']').hostname.slice(1, -1); } catch { return false; }
    return /^[23][0-9a-f]{3}:/.test(host) && !/^(2001:(?:[0-1]?[0-9a-f]{1,2}|db8):|2001::|2002:|3fff:)/.test(host);
  }
  if (!/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(address)) return false;
  const octets = address.split('.').map(Number);
  const [a = 0, b = 0, c = 0] = octets;
  return octets.every(n => n <= 255) && a > 0 && a < 224 && a !== 10 && a !== 127 &&
    !(a === 100 && b >= 64 && b <= 127) && !(a === 169 && b === 254) &&
    !(a === 172 && b >= 16 && b <= 31) && !(a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) &&
    !(a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) && !(a === 203 && b === 0 && c === 113);
}
