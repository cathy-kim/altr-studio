/**
 * The reference a remote device (web) draws a pack picture by: RemoteHost.resolveAsset fetches its bytes from the PC.
 * The UI takes only types from core, so it keeps this copy; a test in the full app checks it against
 * the relay client's copy so both sides write the same reference.
 */
export const remoteAssetRef = (packId: string, path: string): string => `oc-relay-asset:${encodeURIComponent(packId)}/${path}`;
