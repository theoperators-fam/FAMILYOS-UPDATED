import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  APILoadingStatus,
  APIProvider,
  AdvancedMarker,
  CollisionBehavior,
  ColorScheme,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  Building2,
  Compass,
  ExternalLink,
  Globe2,
  MapPin,
  Maximize2,
  Plus,
  X,
} from 'lucide-react';
import { getWorkspaceAssets } from '../../data/seedWorkspace';
import { AnimatedWords } from '../AnimatedWords';
import type {
  AssetCategory,
  FamilyAssetLocation,
  FamilyWorkspace,
  ResolvedTheme,
  TabId,
} from '../../types/familyos';

interface MapsViewProps {
  workspace: FamilyWorkspace;
  resolvedTheme: ResolvedTheme;
  onNavigate: (tab: TabId, matterId?: string) => void;
  onAddAsset: (asset: Omit<FamilyAssetLocation, 'id'>) => void;
  onReplayIntro: () => void;
}

const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

const CATEGORY_FILTERS: ('All' | AssetCategory)[] = [
  'All',
  'Real Estate',
  'Operating & Logistics',
  'Custody & Trust',
  'Philanthropy',
];

const CATEGORY_PIN_PALETTE: Record<
  AssetCategory,
  { background: string; borderColor: string; glyphColor: string; glyph: string }
> = {
  'Real Estate': {
    background: '#c9a26d',
    borderColor: '#7a5425',
    glyphColor: '#070709',
    glyph: 'RE',
  },
  'Operating & Logistics': {
    background: '#18181c',
    borderColor: '#c9a26d',
    glyphColor: '#ffffff',
    glyph: 'OP',
  },
  'Custody & Trust': {
    background: '#ffffff',
    borderColor: '#8f6330',
    glyphColor: '#070709',
    glyph: 'TR',
  },
  Philanthropy: {
    background: '#8f6330',
    borderColor: '#f5eadb',
    glyphColor: '#ffffff',
    glyph: 'PH',
  },
};

type AdvancedMarkerInstance = NonNullable<ReturnType<typeof useAdvancedMarkerRef>[1]>;

interface AssetMarkerProps {
  asset: FamilyAssetLocation;
  isSelected: boolean;
  zIndex: number;
  onSelect: (asset: FamilyAssetLocation, marker: AdvancedMarkerInstance) => void;
}

function AssetMarker({ asset, isSelected, zIndex, onSelect }: AssetMarkerProps) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const palette = CATEGORY_PIN_PALETTE[asset.category];

  return (
    <AdvancedMarker
      ref={markerRef}
      position={{ lat: asset.lat, lng: asset.lng }}
      title={`${asset.name} (${asset.city})`}
      zIndex={zIndex}
      collisionBehavior={CollisionBehavior.OPTIONAL_AND_HIDES_LOWER_PRIORITY}
      onClick={() => {
        if (marker) {
          onSelect(asset, marker);
        }
      }}
    >
      <Pin
        background={isSelected ? '#c9a26d' : palette.background}
        borderColor={isSelected ? '#ffffff' : palette.borderColor}
        glyphColor={isSelected ? '#070709' : palette.glyphColor}
        scale={isSelected ? 1.28 : 1.04}
      >
        <span className="text-[10px] font-semibold tracking-tight">
          {palette.glyph}
        </span>
      </Pin>
    </AdvancedMarker>
  );
}

interface MapCameraControllerProps {
  assets: FamilyAssetLocation[];
  selectedAsset: FamilyAssetLocation | null;
  fitNonce: number;
  focusNonce: number;
}

function MapCameraController({
  assets,
  selectedAsset,
  fitNonce,
  focusNonce,
}: MapCameraControllerProps) {
  const map = useMap();

  useEffect(() => {
    if (!map || assets.length === 0) return;
    if (assets.length === 1) {
      map.panTo({ lat: assets[0].lat, lng: assets[0].lng });
      map.setZoom(11);
      return;
    }
    const lats = assets.map((a) => a.lat);
    const lngs = assets.map((a) => a.lng);
    map.fitBounds(
      {
        north: Math.max(...lats),
        south: Math.min(...lats),
        east: Math.max(...lngs),
        west: Math.min(...lngs),
      },
      64
    );
  }, [map, assets, fitNonce]);

  useEffect(() => {
    if (!map || !selectedAsset || focusNonce === 0) return;
    map.panTo({ lat: selectedAsset.lat, lng: selectedAsset.lng });
    const currentZoom = map.getZoom() ?? 5;
    if (currentZoom < 11) {
      map.setZoom(12);
    }
  }, [map, selectedAsset, focusNonce]);

  return null;
}

interface InteractiveAssetMapProps {
  assets: FamilyAssetLocation[];
  resolvedTheme: ResolvedTheme;
  selectedAsset: FamilyAssetLocation | null;
  fitNonce: number;
  focusNonce: number;
  onSelectAsset: (asset: FamilyAssetLocation) => void;
  onNavigate: (tab: TabId, matterId?: string) => void;
}

function InteractiveAssetMap({
  assets,
  resolvedTheme,
  selectedAsset,
  fitNonce,
  focusNonce,
  onSelectAsset,
  onNavigate,
}: InteractiveAssetMapProps) {
  const status = useApiLoadingStatus();
  const [anchoredMarker, setAnchoredMarker] =
    useState<AdvancedMarkerInstance | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);

  const sortedAssets = useMemo(
    () =>
      [...assets]
        .sort((a, b) => b.lat - a.lat)
        .map((item, idx) => ({ item, baseZ: idx + 1 })),
    [assets]
  );

  const defaultCenter = useMemo(() => {
    if (assets.length === 0) return { lat: 51.5074, lng: -0.1278 };
    const lat = assets.reduce((sum, a) => sum + a.lat, 0) / assets.length;
    const lng = assets.reduce((sum, a) => sum + a.lng, 0) / assets.length;
    return { lat, lng };
  }, [assets]);

  const handleMarkerSelect = useCallback(
    (asset: FamilyAssetLocation, marker: AdvancedMarkerInstance) => {
      onSelectAsset(asset);
      setAnchoredMarker(marker);
      setInfoOpen(true);
    },
    [onSelectAsset]
  );

  if (
    status === APILoadingStatus.FAILED ||
    status === APILoadingStatus.AUTH_FAILURE
  ) {
    return (
      <div className="w-full h-[460px] sm:h-[520px] rounded-2xl glass-surface flex flex-col items-center justify-center p-6 text-center space-y-3">
        <AlertTriangle className="w-7 h-7" style={{ color: 'var(--accent)' }} />
        <p className="font-serif-display text-xl">
          Interactive map is temporarily unavailable
        </p>
        <p className="text-xs max-w-md" style={{ color: 'var(--mute)' }}>
          Google Maps Platform returned an authentication or loading error. You can
          still inspect every asset coordinate and linked matter in the portfolio
          directory below.
        </p>
      </div>
    );
  }

  return (
    <div
      className="w-full h-[460px] sm:h-[520px] rounded-2xl overflow-hidden relative border"
      style={{ borderColor: 'var(--edge)' }}
    >
      <GoogleMap
        mapId="DEMO_MAP_ID"
        colorScheme={
          resolvedTheme === 'night' ? ColorScheme.DARK : ColorScheme.LIGHT
        }
        defaultCenter={defaultCenter}
        defaultZoom={5}
        gestureHandling="greedy"
        mapTypeControl={true}
        streetViewControl={false}
        fullscreenControl={true}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        style={{ width: '100%', height: '100%' }}
      >
        <MapCameraController
          assets={assets}
          selectedAsset={selectedAsset}
          fitNonce={fitNonce}
          focusNonce={focusNonce}
        />

        {sortedAssets.map(({ item, baseZ }) => {
          const isSelected = selectedAsset?.id === item.id;
          return (
            <AssetMarker
              key={item.id}
              asset={item}
              isSelected={isSelected}
              zIndex={isSelected ? 1000 : baseZ}
              onSelect={handleMarkerSelect}
            />
          );
        })}

        {infoOpen && anchoredMarker && selectedAsset && (
          <InfoWindow
            anchor={anchoredMarker}
            maxWidth={280}
            onCloseClick={() => setInfoOpen(false)}
          >
            <div className="text-[#0a0a0c] p-1 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] uppercase tracking-wider font-medium text-[#8f6330]">
                  {selectedAsset.category}
                </span>
                <span className="text-[11px] font-mono font-medium">
                  {selectedAsset.estimatedValue}
                </span>
              </div>
              <h3 className="text-sm font-semibold leading-snug">
                {selectedAsset.name}
              </h3>
              <p className="text-xs text-[#3f3f46]">{selectedAsset.entity}</p>
              <p className="text-xs text-[#52525b]">{selectedAsset.address}</p>
              <p className="text-xs text-[#27272a] pt-0.5">
                {selectedAsset.custodianNote}
              </p>
              {selectedAsset.matterId && (
                <button
                  type="button"
                  onClick={() => onNavigate('Matters', selectedAsset.matterId)}
                  className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-[#8f6330] hover:underline cursor-pointer"
                >
                  <span>Open {selectedAsset.matterId}</span>
                  <ExternalLink className="w-3 h-3" />
                </button>
              )}
            </div>
          </InfoWindow>
        )}
      </GoogleMap>
    </div>
  );
}

export function MapsView({
  workspace,
  resolvedTheme,
  onNavigate,
  onAddAsset,
  onReplayIntro,
}: MapsViewProps) {
  const allAssets = useMemo(() => getWorkspaceAssets(workspace), [workspace]);

  const [categoryFilter, setCategoryFilter] = useState<'All' | AssetCategory>('All');
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(
    allAssets[0]?.id ?? null
  );
  const [fitNonce, setFitNonce] = useState(0);
  const [focusNonce, setFocusNonce] = useState(0);
  const [showAddForm, setShowAddForm] = useState(false);
  const [mapEnabled, setMapEnabled] = useState(false);

  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<AssetCategory>('Real Estate');
  const [newEntity, setNewEntity] = useState('');
  const [newCity, setNewCity] = useState('');
  const [newCountry, setNewCountry] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [newLat, setNewLat] = useState('48.8667');
  const [newLng, setNewLng] = useState('2.3167');
  const [newValue, setNewValue] = useState('$5.0M');

  const filteredAssets = useMemo(() => {
    if (categoryFilter === 'All') return allAssets;
    return allAssets.filter((a) => a.category === categoryFilter);
  }, [allAssets, categoryFilter]);

  const selectedAsset =
    filteredAssets.find((a) => a.id === selectedAssetId) ||
    filteredAssets[0] ||
    null;

  const countriesCount = useMemo(() => {
    const seen: Record<string, true> = {};
    allAssets.forEach((a) => {
      seen[a.country] = true;
    });
    return Object.keys(seen).length;
  }, [allAssets]);

  const handleSelectDirectoryAsset = (asset: FamilyAssetLocation) => {
    setSelectedAssetId(asset.id);
    setFocusNonce((n) => n + 1);
  };

  const handleRegisterAsset = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedLat = Number.parseFloat(newLat);
    const parsedLng = Number.parseFloat(newLng);
    if (
      !newName.trim() ||
      !newCity.trim() ||
      Number.isNaN(parsedLat) ||
      Number.isNaN(parsedLng)
    ) {
      return;
    }

    onAddAsset({
      name: newName.trim(),
      category: newCategory,
      entity: newEntity.trim() || `${workspace.name} Holdings`,
      city: newCity.trim(),
      country: newCountry.trim() || workspace.rules.region,
      address: newAddress.trim() || `${newCity.trim()}`,
      lat: Math.max(-85, Math.min(85, parsedLat)),
      lng: Math.max(-180, Math.min(180, parsedLng)),
      estimatedValue: newValue.trim() || 'Recorded',
      status: 'Registered by Principal',
      custodianNote: 'Added directly to the Principal asset map.',
    });

    setNewName('');
    setNewEntity('');
    setNewCity('');
    setNewCountry('');
    setNewAddress('');
    setShowAddForm(false);
    setFitNonce((n) => n + 1);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p
            className="text-xs uppercase tracking-[0.18em] mb-1"
            style={{ color: 'var(--accent)' }}
          >
            Principal Asset Locator
          </p>
          <AnimatedWords
            text="Family Asset Map"
            as="h1"
            className="font-serif-display text-3xl sm:text-4xl tracking-tight"
          />
          <p className="text-sm mt-1.5" style={{ color: 'var(--mute)' }}>
            {allAssets.length} mapped holdings across {countriesCount}{' '}
            {countriesCount === 1 ? 'jurisdiction' : 'jurisdictions'} · visible only to the Principal.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onReplayIntro}
            className="glass-btn px-4 py-2 rounded-full text-xs inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Globe2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Replay Earth intro</span>
          </button>

          <button
            type="button"
            onClick={() => setFitNonce((n) => n + 1)}
            className="glass-btn px-4 py-2 rounded-full text-xs inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Fit all assets</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="glass-btn-primary px-4 py-2 rounded-full text-xs inline-flex items-center gap-1.5 cursor-pointer"
          >
            {showAddForm ? (
              <>
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Cancel</span>
              </>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Register asset</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Category Filter Strip */}
      <div className="flex flex-wrap items-center gap-2">
        {CATEGORY_FILTERS.map((cat) => {
          const active = categoryFilter === cat;
          const count =
            cat === 'All'
              ? allAssets.length
              : allAssets.filter((a) => a.category === cat).length;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setCategoryFilter(cat);
                setFitNonce((n) => n + 1);
              }}
              className={`px-3.5 py-1.5 rounded-full text-xs whitespace-nowrap cursor-pointer ${
                active ? 'glass-btn-primary' : 'glass-btn'
              }`}
            >
              {cat} · {count}
            </button>
          );
        })}
      </div>

      {/* Optional Register Asset Drawer */}
      <AnimatePresence>
        {showAddForm && (
          <motion.form
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            onSubmit={handleRegisterAsset}
            className="glass-panel rounded-3xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-serif-display text-xl">
                Register an asset on the map
              </h2>
              <span className="text-xs" style={{ color: 'var(--mute)' }}>
                Logged on the office ledger
              </span>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Asset name (e.g. Avenue Montaigne)"
                className="glass-input rounded-xl px-3 py-2 text-xs"
              />
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as AssetCategory)}
                className="glass-input rounded-xl px-3 py-2 text-xs"
              >
                <option value="Real Estate">Real Estate</option>
                <option value="Operating & Logistics">Operating & Logistics</option>
                <option value="Custody & Trust">Custody & Trust</option>
                <option value="Philanthropy">Philanthropy</option>
              </select>
              <input
                value={newEntity}
                onChange={(e) => setNewEntity(e.target.value)}
                placeholder="Owning entity"
                className="glass-input rounded-xl px-3 py-2 text-xs"
              />
              <input
                value={newValue}
                onChange={(e) => setNewValue(e.target.value)}
                placeholder="Valuation (e.g. $5.0M)"
                className="glass-input rounded-xl px-3 py-2 text-xs"
              />
              <input
                required
                value={newCity}
                onChange={(e) => setNewCity(e.target.value)}
                placeholder="City"
                className="glass-input rounded-xl px-3 py-2 text-xs"
              />
              <input
                value={newCountry}
                onChange={(e) => setNewCountry(e.target.value)}
                placeholder="Country"
                className="glass-input rounded-xl px-3 py-2 text-xs"
              />
              <input
                value={newLat}
                onChange={(e) => setNewLat(e.target.value)}
                placeholder="Latitude (e.g. 48.8667)"
                className="glass-input rounded-xl px-3 py-2 text-xs font-mono-tabular"
              />
              <input
                value={newLng}
                onChange={(e) => setNewLng(e.target.value)}
                placeholder="Longitude (e.g. 2.3167)"
                className="glass-input rounded-xl px-3 py-2 text-xs font-mono-tabular"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <input
                value={newAddress}
                onChange={(e) => setNewAddress(e.target.value)}
                placeholder="Street address or parcel note"
                className="glass-input rounded-xl px-3 py-2 text-xs flex-1 min-w-[220px]"
              />
              <button
                type="submit"
                className="glass-btn-primary px-5 py-2 rounded-full text-xs cursor-pointer"
              >
                Place pin on map
              </button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {/* Main Map Viewport + Selected Asset Detail Card */}
      <div className="glass-panel rounded-3xl p-4 sm:p-5 space-y-4">
        {GOOGLE_MAPS_API_KEY ? (
          mapEnabled ? (
            <APIProvider
              apiKey={GOOGLE_MAPS_API_KEY}
              libraries={['marker']}
              language="en"
            >
              <InteractiveAssetMap
                assets={filteredAssets}
                resolvedTheme={resolvedTheme}
                selectedAsset={selectedAsset}
                fitNonce={fitNonce}
                focusNonce={focusNonce}
                onSelectAsset={(asset) => setSelectedAssetId(asset.id)}
                onNavigate={onNavigate}
              />
            </APIProvider>
          ) : (
            <div className="w-full h-[380px] sm:h-[440px] rounded-2xl glass-surface flex flex-col items-center justify-center p-6 text-center space-y-3">
              <Compass className="w-7 h-7" style={{ color: 'var(--accent)' }} />
              <p className="font-serif-display text-xl">
                Interactive map is opt-in
              </p>
              <p className="text-xs max-w-md" style={{ color: 'var(--mute)' }}>
                To avoid transmitting asset coordinates to external map tile servers until requested, click below to load Google Maps with a referrer-restricted key.
              </p>
              <button
                type="button"
                onClick={() => setMapEnabled(true)}
                className="glass-btn-primary px-5 py-2 rounded-full text-xs cursor-pointer"
              >
                Load interactive map
              </button>
            </div>
          )
        ) : (
          <div className="w-full h-[380px] sm:h-[440px] rounded-2xl glass-surface flex flex-col items-center justify-center p-6 text-center space-y-3">
            <Compass className="w-7 h-7" style={{ color: 'var(--accent)' }} />
            <p className="font-serif-display text-xl">
              Google Maps key not configured
            </p>
            <p className="text-xs max-w-md" style={{ color: 'var(--mute)' }}>
              Add a referrer-restricted <code className="font-mono-tabular">VITE_GOOGLE_MAPS_API_KEY</code> in environment secrets to enable opt-in interactive tiles.
            </p>
          </div>
        )}

        {/* Selected Asset Summary Strip */}
        {selectedAsset && (
          <div
            className="glass-surface rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4"
          >
            <div className="space-y-1 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className="font-mono-tabular uppercase tracking-wider"
                  style={{ color: 'var(--accent)' }}
                >
                  {selectedAsset.id} · {selectedAsset.category}
                </span>
                <span aria-hidden="true" style={{ color: 'var(--mute)' }}>
                  ·
                </span>
                <span style={{ color: 'var(--mute)' }}>
                  {selectedAsset.entity}
                </span>
              </div>
              <h2 className="font-serif-display text-xl sm:text-2xl truncate">
                {selectedAsset.name}
              </h2>
              <p className="text-xs sm:text-sm" style={{ color: 'var(--mute)' }}>
                {selectedAsset.address} ·{' '}
                <span className="font-mono-tabular">
                  {selectedAsset.lat.toFixed(4)}°, {selectedAsset.lng.toFixed(4)}°
                </span>
              </p>
              <p className="text-xs sm:text-sm pt-0.5">
                {selectedAsset.custodianNote}
              </p>
            </div>

            <div className="flex flex-col sm:items-end gap-2 shrink-0">
              <span className="font-mono-tabular text-sm font-medium">
                {selectedAsset.estimatedValue}
              </span>
              <span className="text-xs" style={{ color: 'var(--mute)' }}>
                {selectedAsset.status}
              </span>
              {selectedAsset.matterId && (
                <button
                  type="button"
                  onClick={() => onNavigate('Matters', selectedAsset.matterId)}
                  className="glass-btn px-3.5 py-1.5 rounded-full text-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span>Open {selectedAsset.matterId}</span>
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Asset Directory Cards */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredAssets.map((asset) => {
          const isSelected = selectedAsset?.id === asset.id;
          return (
            <button
              key={asset.id}
              type="button"
              onClick={() => handleSelectDirectoryAsset(asset)}
              className="text-left glass-panel rounded-2xl p-4 space-y-2 transition-all cursor-pointer hover:translate-y-[-2px]"
              style={{
                borderColor: isSelected ? 'var(--accent)' : 'var(--edge)',
                boxShadow: isSelected
                  ? '0 0 0 1px var(--accent), 0 10px 30px var(--drop)'
                  : undefined,
              }}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span
                  className="font-medium inline-flex items-center gap-1"
                  style={{ color: 'var(--accent)' }}
                >
                  <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{asset.city}, {asset.country}</span>
                </span>
                <span className="font-mono-tabular text-[11px]" style={{ color: 'var(--mute)' }}>
                  {asset.estimatedValue}
                </span>
              </div>

              <h3 className="font-serif-display text-lg leading-snug">
                {asset.name}
              </h3>

              <div className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--mute)' }}>
                <Building2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{asset.entity}</span>
              </div>

              <p className="text-xs leading-relaxed line-clamp-2" style={{ color: 'var(--mute)' }}>
                {asset.custodianNote}
              </p>
            </button>
          );
        })}
      </div>
    </div>
  );
}
