/// <reference types="google.maps" />
declare global {
  interface Window {
    __ebMapsReady?: () => void;
    /** Google calls this when the key is wrong, restricted or out of quota. */
    gm_authFailure?: () => void;
  }
}

let loading: Promise<void> | null = null;

/** Loads the Maps JavaScript API once per page. */
export function loadGoogleMaps(apiKey: string): Promise<void> {
  loading ??= new Promise<void>((resolve, reject) => {
    window.__ebMapsReady = resolve;
    const script = document.createElement('script');
    const query = new URLSearchParams({
      key: apiKey,
      v: 'quarterly',
      loading: 'async',
      callback: '__ebMapsReady',
    });
    script.src = `https://maps.googleapis.com/maps/api/js?${query.toString()}`;
    script.async = true;
    script.onerror = () => {
      script.remove();
      loading = null;
      reject(new Error('Google Maps did not load'));
    };
    document.head.append(script);
  });
  return loading;
}
