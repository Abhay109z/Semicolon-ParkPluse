import React, { useCallback, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { LocateFixed, Search, X } from 'lucide-react';
import { useAutocompleteSuggestions } from '../hooks/useAutocompleteSuggestions';
import type { LatLngLiteral } from '../types/parking';

export interface SelectedDestination {
  name: string;
  address: string;
  location: LatLngLiteral;
}

interface DestinationSearchBarProps {
  destination: SelectedDestination;
  searchRadiusMeters: number;
  mapsEnabled: boolean;
  onSelectDestination: (dest: SelectedDestination) => void;
  onChangeRadius: (meters: number) => void;
  onRequestUserLocation: () => void;
  locatingUser: boolean;
}

const INDIA_FALLBACK_HUBS: SelectedDestination[] = [
  { name: 'Bhilai / Durg', address: 'Civic Centre, Bhilai, Chhattisgarh, India', location: { lat: 21.1938, lng: 81.3509 } },
  { name: 'Bengaluru', address: 'MG Road & Indiranagar, Bengaluru, Karnataka, India', location: { lat: 12.9756, lng: 77.6066 } },
  { name: 'New Delhi', address: 'Connaught Place, New Delhi, India', location: { lat: 28.6315, lng: 77.2167 } },
  { name: 'Mumbai', address: 'Bandra Kurla Complex, Mumbai, Maharashtra, India', location: { lat: 19.0653, lng: 72.8687 } },
  { name: 'Hyderabad', address: 'HITEC City, Hyderabad, Telangana, India', location: { lat: 17.4401, lng: 78.3489 } },
  { name: 'Pune', address: 'Shivajinagar & FC Road, Pune, Maharashtra, India', location: { lat: 18.5204, lng: 73.8567 } },
];

const PlacesAutocompleteInput: React.FC<{
  destination: SelectedDestination;
  onSelectDestination: (dest: SelectedDestination) => void;
}> = ({ destination, onSelectDestination }) => {
  const placesLib = useMapsLibrary('places');
  const [inputValue, setInputValue] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const { suggestions, isLoading, error, resetSession } = useAutocompleteSuggestions(inputValue, {
    includedRegionCodes: ['in'],
  });

  const handleSelectSuggestion = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      if (!placesLib || !suggestion.placePrediction) return;
      try {
        const place = suggestion.placePrediction.toPlace();
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location'],
        });

        if (place.location) {
          onSelectDestination({
            name: place.displayName || suggestion.placePrediction.text.text,
            address: place.formattedAddress || suggestion.placePrediction.text.text,
            location: {
              lat: place.location.lat(),
              lng: place.location.lng(),
            },
          });
        }
        setInputValue('');
        setIsOpen(false);
        resetSession();
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT') || msg.includes('429')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
      }
    },
    [placesLib, onSelectDestination, resetSession]
  );

  return (
    <div className="relative flex-1 min-w-0">
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-neutral-500 absolute left-3.5 pointer-events-none" />
        <input
          type="text"
          value={inputValue}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            setInputValue(e.target.value);
            setIsOpen(true);
          }}
          placeholder={`Search Indian shop, clinic, mall, or hospital (active: ${destination.name})`}
          aria-label="Search destination for nearby parking"
          className="w-full h-11 pl-10 pr-9 bg-[#FFF8F3] border border-neutral-300 rounded-xl text-sm text-[#0D0D0D] placeholder:text-neutral-500 focus:outline-none focus:bg-white focus:border-[#F97316] focus:ring-2 focus:ring-[#F97316]/25 transition-colors"
        />
        {inputValue && (
          <button
            type="button"
            onClick={() => {
              setInputValue('');
              setIsOpen(false);
              resetSession();
            }}
            aria-label="Clear destination search"
            className="absolute right-2.5 p-1 text-neutral-400 hover:text-[#0D0D0D] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {isOpen && (inputValue.trim().length >= 2 || error) && (
        <div className="absolute left-0 right-0 top-12 z-40 bg-white border border-neutral-200 rounded-xl shadow-xl overflow-hidden">
          {isLoading && (
            <div className="px-4 py-3 text-xs text-neutral-600">Searching places in India...</div>
          )}
          {error && !isLoading && (
            <div className="px-4 py-3 text-xs text-red-700">{error}</div>
          )}
          {!isLoading && !error && suggestions.length === 0 && (
            <div className="px-4 py-3 text-xs text-neutral-600">No matching destinations found.</div>
          )}
          {!isLoading && suggestions.length > 0 && (
            <ul role="listbox" className="divide-y divide-neutral-100 max-h-64 overflow-y-auto">
              {suggestions.map((suggestion, idx) => (
                <li key={suggestion.placePrediction?.placeId || idx}>
                  <button
                    type="button"
                    onClick={() => void handleSelectSuggestion(suggestion)}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#FFF7ED] transition-colors focus:bg-[#FFF7ED] focus:outline-none cursor-pointer"
                  >
                    <div className="text-sm font-medium text-[#0D0D0D] truncate">
                      {suggestion.placePrediction?.mainText?.text || suggestion.placePrediction?.text.text}
                    </div>
                    {suggestion.placePrediction?.secondaryText?.text && (
                      <div className="text-xs text-neutral-500 truncate mt-0.5">
                        {suggestion.placePrediction.secondaryText.text}
                      </div>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};

const LocalCitySearchInput: React.FC<{
  destination: SelectedDestination;
  onSelectDestination: (dest: SelectedDestination) => void;
}> = ({ destination, onSelectDestination }) => {
  const [inputValue, setInputValue] = useState('');
  const [isOpen, setIsOpen] = useState(false);

  const matches = INDIA_FALLBACK_HUBS.filter((hub) => {
    const q = inputValue.trim().toLowerCase();
    if (!q) return true;
    return hub.name.toLowerCase().includes(q) || hub.address.toLowerCase().includes(q);
  });

  return (
    <div className="relative flex-1 min-w-0">
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-neutral-500 absolute left-3.5 pointer-events-none" />
        <input
          type="text"
          value={inputValue}
          onFocus={() => setIsOpen(true)}
          onBlur={() => window.setTimeout(() => setIsOpen(false), 160)}
          onChange={(e) => {
            setInputValue(e.target.value);
            setIsOpen(true);
          }}
          placeholder={`Jump to Indian city hub (active: ${destination.name})`}
          aria-label="Search destination city"
          className="w-full h-11 pl-10 pr-9 bg-[#FFF8F3] border border-neutral-300 rounded-xl text-sm text-[#0D0D0D] placeholder:text-neutral-500 focus:outline-none focus:bg-white focus:border-[#F97316] focus:ring-2 focus:ring-[#F97316]/25 transition-colors"
        />
        {inputValue && (
          <button
            type="button"
            onClick={() => {
              setInputValue('');
              setIsOpen(false);
            }}
            aria-label="Clear search"
            className="absolute right-2.5 p-1 text-neutral-400 hover:text-[#0D0D0D] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {isOpen && matches.length > 0 && (
        <div className="absolute left-0 right-0 top-12 z-40 bg-white border border-neutral-200 rounded-xl shadow-xl overflow-hidden">
          <ul role="listbox" className="divide-y divide-neutral-100 max-h-60 overflow-y-auto">
            {matches.map((hub) => (
              <li key={hub.name}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onSelectDestination(hub);
                    setInputValue('');
                    setIsOpen(false);
                  }}
                  className="w-full text-left px-4 py-2.5 hover:bg-[#FFF7ED] transition-colors cursor-pointer"
                >
                  <div className="text-sm font-medium text-[#0D0D0D] truncate">{hub.name}</div>
                  <div className="text-xs text-neutral-500 truncate mt-0.5">{hub.address}</div>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

export const DestinationSearchBar: React.FC<DestinationSearchBarProps> = ({
  destination,
  searchRadiusMeters,
  mapsEnabled,
  onSelectDestination,
  onChangeRadius,
  onRequestUserLocation,
  locatingUser,
}) => {
  return (
    <div className="bg-white border border-black/10 rounded-2xl p-3 shadow-md shadow-black/10 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
      {mapsEnabled ? (
        <PlacesAutocompleteInput
          destination={destination}
          onSelectDestination={onSelectDestination}
        />
      ) : (
        <LocalCitySearchInput
          destination={destination}
          onSelectDestination={onSelectDestination}
        />
      )}

      <div className="flex items-center gap-2 shrink-0">
        <div
          className="flex items-center bg-neutral-100 p-1 rounded-xl border border-neutral-200"
          role="group"
          aria-label="Search radius"
        >
          {[
            { label: '800 m', meters: 800 },
            { label: '2 km', meters: 2000 },
            { label: '3.5 km', meters: 3500 },
          ].map((opt) => (
            <button
              key={opt.meters}
              type="button"
              onClick={() => onChangeRadius(opt.meters)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                searchRadiusMeters === opt.meters
                  ? 'bg-[#0D0D0D] text-white shadow-xs'
                  : 'text-neutral-600 hover:text-[#0D0D0D]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onRequestUserLocation}
          disabled={locatingUser}
          className="h-11 px-3.5 inline-flex items-center gap-2 text-xs font-semibold text-white bg-[#0D0D0D] rounded-xl hover:bg-neutral-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
        >
          <LocateFixed className="w-4 h-4 text-[#F97316]" />
          <span>{locatingUser ? 'Locating...' : 'Near Me'}</span>
        </button>
      </div>
    </div>
  );
};
