export {};

declare global {
  interface GoogleMapsLatLngLiteral {
    lat: number;
    lng: number;
  }

  interface GoogleMapsLatLng {
    lat(): number;
    lng(): number;
  }

  interface GoogleMapsMapOptions {
    center: GoogleMapsLatLngLiteral;
    zoom: number;
    mapId?: string;
    mapTypeId?: "roadmap" | "satellite" | "hybrid" | "terrain";
    colorScheme?: string;
    gestureHandling?: "greedy" | "cooperative" | "none" | "auto";
    disableDefaultUI?: boolean;
    zoomControl?: boolean;
    streetViewControl?: boolean;
    mapTypeControl?: boolean;
    fullscreenControl?: boolean;
    backgroundColor?: string;
  }

  interface GoogleMapsStreetViewPanorama {
    setVisible(visible: boolean): void;
    getVisible(): boolean;
    setPosition(latLng: GoogleMapsLatLngLiteral): void;
    addListener(eventName: string, handler: () => void): void;
  }

  interface GoogleMapsMap {
    setCenter(latLng: GoogleMapsLatLngLiteral): void;
    panTo(latLng: GoogleMapsLatLngLiteral): void;
    setZoom(zoom: number): void;
    getZoom(): number | undefined;
    setMapTypeId(mapTypeId: "roadmap" | "satellite" | "hybrid" | "terrain"): void;
    getStreetView(): GoogleMapsStreetViewPanorama;
  }

  interface GoogleMapsTrafficLayer {
    setMap(map: GoogleMapsMap | null): void;
  }

  interface GoogleMapsInfoWindowOptions {
    content?: string | HTMLElement | null;
    position?: GoogleMapsLatLngLiteral;
  }

  interface GoogleMapsInfoWindow {
    setContent(content: string | HTMLElement | null): void;
    setPosition(position: GoogleMapsLatLngLiteral): void;
    open(options: { map: GoogleMapsMap; anchor?: GoogleMapsAdvancedMarkerElement }): void;
    close(): void;
  }

  interface GoogleMapsPolygonOptions {
    paths: GoogleMapsLatLngLiteral[];
    strokeColor?: string;
    strokeOpacity?: number;
    strokeWeight?: number;
    fillColor?: string;
    fillOpacity?: number;
    map?: GoogleMapsMap | null;
  }

  interface GoogleMapsMapMouseEvent {
    latLng?: GoogleMapsLatLng | null;
  }

  interface GoogleMapsPolygon {
    setMap(map: GoogleMapsMap | null): void;
    getPath(): unknown;
    addListener(
      eventName: string,
      handler: (event: GoogleMapsMapMouseEvent) => void,
    ): void;
  }

  interface GoogleMapsSymbol {
    path: string | number;
    strokeOpacity?: number;
    strokeColor?: string;
    strokeWeight?: number;
    scale?: number;
  }

  interface GoogleMapsIconSequence {
    icon: GoogleMapsSymbol;
    offset?: string;
    repeat?: string;
  }

  interface GoogleMapsPolylineOptions {
    path: GoogleMapsLatLngLiteral[];
    geodesic?: boolean;
    strokeColor?: string;
    strokeOpacity?: number;
    strokeWeight?: number;
    icons?: GoogleMapsIconSequence[];
    map?: GoogleMapsMap | null;
  }

  interface GoogleMapsPolyline {
    setMap(map: GoogleMapsMap | null): void;
  }

  interface GoogleMapsAdvancedMarkerElementOptions {
    map?: GoogleMapsMap | null;
    position: GoogleMapsLatLngLiteral;
    title?: string;
    content?: HTMLElement;
  }

  interface GoogleMapsAdvancedMarkerElement {
    map: GoogleMapsMap | null;
    position: GoogleMapsLatLngLiteral;
    addListener(eventName: string, handler: () => void): void;
  }

  interface GoogleMapsMapsLibrary {
    Map: new (
      mapDiv: HTMLElement,
      opts?: GoogleMapsMapOptions,
    ) => GoogleMapsMap;
    Polygon: new (opts?: GoogleMapsPolygonOptions) => GoogleMapsPolygon;
    Polyline: new (opts?: GoogleMapsPolylineOptions) => GoogleMapsPolyline;
    InfoWindow: new (opts?: GoogleMapsInfoWindowOptions) => GoogleMapsInfoWindow;
    TrafficLayer: new () => GoogleMapsTrafficLayer;
    LatLng: new (lat: number, lng: number) => GoogleMapsLatLng;
  }

  interface GoogleMapsCoreLibrary {
    ColorScheme: {
      DARK: string;
      LIGHT: string;
      FOLLOW_SYSTEM: string;
    };
  }

  interface GoogleMapsMarkerLibrary {
    AdvancedMarkerElement: new (
      opts?: GoogleMapsAdvancedMarkerElementOptions,
    ) => GoogleMapsAdvancedMarkerElement;
  }

  interface GoogleMapsGeometryLibrary {
    poly: {
      containsLocation(
        point: GoogleMapsLatLng | GoogleMapsLatLngLiteral,
        polygon: GoogleMapsPolygon,
      ): boolean;
    };
  }

  interface GoogleMapsNamespace {
    importLibrary(name: "maps"): Promise<GoogleMapsMapsLibrary>;
    importLibrary(name: "marker"): Promise<GoogleMapsMarkerLibrary>;
    importLibrary(name: "geometry"): Promise<GoogleMapsGeometryLibrary>;
    importLibrary(name: "core"): Promise<GoogleMapsCoreLibrary>;
  }

  interface Window {
    google?: {
      maps?: GoogleMapsNamespace;
    };
    gm_authFailure?: () => void;
  }
}
