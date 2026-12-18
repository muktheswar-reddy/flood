"use client";

export interface LoadedGoogleMapsLibraries {
  mapsLib: GoogleMapsMapsLibrary;
  markerLib: GoogleMapsMarkerLibrary;
  geometryLib: GoogleMapsGeometryLibrary;
  coreLib: GoogleMapsCoreLibrary;
}

const MAPS_KEY_STORAGE_KEY = "ares.googleMapsApiKey";
const MAPS_ID_STORAGE_KEY = "ares.googleMapsMapId";
const MAPS_STORAGE_EVENT = "ares-maps-config-change";

let loadedKey: string | null = null;
let loadPromise: Promise<LoadedGoogleMapsLibraries> | null = null;

/**
 * Resolves the active Google Maps API key from runtime configuration or build-time env.
 */
export function resolveGoogleMapsApiKey(runtimeKey?: string): string {
  const rt = runtimeKey?.trim();
  if (rt) return rt;
  return process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() ?? "";
}

/**
 * Resolves the active Google Maps Map ID from runtime configuration, env, or DEMO_MAP_ID.
 */
export function resolveGoogleMapsMapId(runtimeMapId?: string): string {
  const rt = runtimeMapId?.trim();
  if (rt) return rt;
  return process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID?.trim() || "DEMO_MAP_ID";
}

/**
 * Reads a saved Google Maps preference from localStorage safely.
 */
export function getSavedGoogleMapsKey(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(MAPS_KEY_STORAGE_KEY)?.trim() ?? "";
  } catch {
    return "";
  }
}

/**
 * Reads a saved Google Maps Map ID from localStorage safely.
 */
export function getSavedGoogleMapsMapId(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(MAPS_ID_STORAGE_KEY)?.trim() ?? "";
  } catch {
    return "";
  }
}

/**
 * Subscribes to saved Google Maps config changes across storage & same-tab updates.
 */
export function subscribeGoogleMapsConfig(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  const handler = (): void => onStoreChange();
  window.addEventListener("storage", handler);
  window.addEventListener(MAPS_STORAGE_EVENT, handler);
  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener(MAPS_STORAGE_EVENT, handler);
  };
}

/**
 * Safely persists or clears runtime Google Maps settings in browser localStorage.
 */
export function saveGoogleMapsConfig(apiKey: string, mapId: string = ""): void {
  if (typeof window === "undefined") return;
  try {
    const cleanKey = apiKey.trim();
    const cleanMapId = mapId.trim();
    if (cleanKey) {
      window.localStorage.setItem(MAPS_KEY_STORAGE_KEY, cleanKey);
    } else {
      window.localStorage.removeItem(MAPS_KEY_STORAGE_KEY);
    }
    if (cleanMapId) {
      window.localStorage.setItem(MAPS_ID_STORAGE_KEY, cleanMapId);
    } else {
      window.localStorage.removeItem(MAPS_ID_STORAGE_KEY);
    }
    window.dispatchEvent(new Event(MAPS_STORAGE_EVENT));
  } catch {
    // Ignore storage quota or restricted-mode exceptions
  }
}

/**
 * Dynamically loads Google Maps Platform modular libraries (maps, marker, geometry, core)
 * once per API key and hooks gm_authFailure for graceful fallback.
 */
export function loadGoogleMapsLibraries(
  apiKey: string,
  onAuthFailure?: () => void,
): Promise<LoadedGoogleMapsLibraries> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    return Promise.reject(new Error("Missing Google Maps API key"));
  }

  if (typeof window === "undefined") {
    return Promise.reject(new Error("Window unavailable during SSR"));
  }

  window.gm_authFailure = () => {
    loadedKey = null;
    loadPromise = null;
    onAuthFailure?.();
  };

  if (loadPromise && loadedKey === cleanKey) {
    return loadPromise;
  }

  // If key changed at runtime, remove previous script tag
  if (loadedKey && loadedKey !== cleanKey) {
    document
      .querySelectorAll('script[data-google-maps-loader="true"]')
      .forEach((el) => el.remove());
    delete window.google;
    loadPromise = null;
  }

  loadedKey = cleanKey;
  loadPromise = (async () => {
    if (!window.google?.maps) {
      await new Promise<void>((resolve, reject) => {
        const existing = document.querySelector<HTMLScriptElement>(
          'script[data-google-maps-loader="true"]',
        );
        if (existing) {
          existing.addEventListener("load", () => resolve(), { once: true });
          existing.addEventListener(
            "error",
            () => reject(new Error("Failed to load Google Maps JS API script")),
            { once: true },
          );
          return;
        }

        const script = document.createElement("script");
        script.dataset.googleMapsLoader = "true";
        script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(cleanKey)}&v=weekly&loading=async`;
        script.async = true;
        script.onload = () => resolve();
        script.onerror = () =>
          reject(new Error("Google Maps script network failure"));
        document.head.appendChild(script);
      });
    }

    if (!window.google?.maps) {
      throw new Error("Google Maps namespace did not initialize");
    }

    const [mapsLib, markerLib, geometryLib, coreLib] = await Promise.all([
      window.google.maps.importLibrary("maps"),
      window.google.maps.importLibrary("marker"),
      window.google.maps.importLibrary("geometry"),
      window.google.maps.importLibrary("core"),
    ]);

    return { mapsLib, markerLib, geometryLib, coreLib };
  })();

  loadPromise.catch(() => {
    loadedKey = null;
    loadPromise = null;
  });

  return loadPromise;
}
