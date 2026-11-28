import React, { useRef, useState } from 'react';
import { Camera, CheckCircle2, RefreshCw, ScanLine, Upload } from 'lucide-react';
import type { ParkingLot, VisionAnalysisResult } from '../types/parking';
import { PRESET_CAMERA_FEEDS } from '../utils/parkingEnrichment';
import { apiUrl } from '../utils/env';

interface VisionDetectViewProps {
  lots: ParkingLot[];
  externalAnalysis?: VisionAnalysisResult | null;
  onSyncVisionToLot: (lotId: string, analysis: VisionAnalysisResult) => void;
}

export const VisionDetectView: React.FC<VisionDetectViewProps> = ({
  lots,
  externalAnalysis,
  onSyncVisionToLot,
}) => {
  const [selectedFeedId, setSelectedFeedId] = useState<string>(PRESET_CAMERA_FEEDS[0].id);
  const [customImageDataUrl, setCustomImageDataUrl] = useState<string | null>(null);
  const [customImageMime, setCustomImageMime] = useState<string>('image/jpeg');
  const [customImageName, setCustomImageName] = useState<string>('');
  const [imageError, setImageError] = useState(false);

  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<VisionAnalysisResult | null>(null);
  const [targetLotId, setTargetLotId] = useState<string>(() => lots[0]?.id || '');
  const [syncedMessage, setSyncedMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activePreset =
    PRESET_CAMERA_FEEDS.find(
      (f) => f.id === (analysis ? selectedFeedId : externalAnalysis?.feedId || selectedFeedId)
    ) ?? PRESET_CAMERA_FEEDS[0];
  const displayImageUrl = customImageDataUrl || activePreset.imageUrl;
  const activeAnalysis = analysis ?? externalAnalysis ?? null;
  const resolvedTargetLotId =
    (targetLotId && lots.some((l) => l.id === targetLotId) ? targetLotId : lots[0]?.id) || '';

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file (JPG, PNG, or WebP).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCustomImageDataUrl(reader.result);
        setCustomImageMime(file.type);
        setCustomImageName(file.name);
        setImageError(false);
        setAnalysis(null);
        setError(null);
        setSyncedMessage(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRunVisionScan = async () => {
    setAnalyzing(true);
    setError(null);
    setSyncedMessage(null);

    try {
      const payload = customImageDataUrl
        ? {
            imageBase64: customImageDataUrl,
            mimeType: customImageMime,
            feedLabel: customImageName || 'Uploaded Parking Lot Photo',
          }
        : {
            presetFeedId: activePreset.id,
          };

      const res = await fetch(apiUrl('/api/vision/detect'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Vision analysis failed (${res.status}).`);
      setAnalysis(data.result as VisionAnalysisResult);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to complete computer vision scan.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSyncToLot = () => {
    if (!activeAnalysis || !resolvedTargetLotId) return;
    onSyncVisionToLot(resolvedTargetLotId, activeAnalysis);
    const lotName = lots.find((l) => l.id === resolvedTargetLotId)?.name || 'selected facility';
    setSyncedMessage(
      `Synced ${activeAnalysis.freeCount} open and ${activeAnalysis.occupiedCount} occupied bays to ${lotName}.`
    );
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-black/10 rounded-2xl p-4 shadow-md shadow-black/10 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-neutral-100 rounded-xl border border-neutral-200">
          {PRESET_CAMERA_FEEDS.map((feed) => {
            const isSelected = !customImageDataUrl && selectedFeedId === feed.id;
            return (
              <button
                key={feed.id}
                type="button"
                onClick={() => {
                  setCustomImageDataUrl(null);
                  setSelectedFeedId(feed.id);
                  setImageError(false);
                  setAnalysis(null);
                  setError(null);
                  setSyncedMessage(null);
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  isSelected ? 'bg-[#0D0D0D] text-white' : 'text-neutral-600 hover:text-[#0D0D0D]'
                }`}
              >
                {feed.facilityType} ({feed.bayCount})
              </button>
            );
          })}
          {customImageDataUrl && (
            <button
              type="button"
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#0D0D0D] text-white whitespace-nowrap"
            >
              Custom Upload
            </button>
          )}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-3.5 py-2 text-xs font-semibold text-[#0D0D0D] bg-white border border-neutral-300 rounded-xl hover:bg-[#FFF7ED] hover:border-[#F97316] transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-[#F97316]" />
            <span>Upload Photo</span>
          </button>
          <button
            type="button"
            disabled={analyzing}
            onClick={() => void handleRunVisionScan()}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#F97316] rounded-xl hover:bg-[#EA580C] transition-colors inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-50 cursor-pointer"
          >
            <ScanLine className="w-3.5 h-3.5" />
            <span>{analyzing ? 'Scanning Bays...' : 'Run Vision Detection'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      {syncedMessage && (
        <div className="px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{syncedMessage}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 bg-white border border-neutral-200 rounded-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-neutral-200 bg-[#0D0D0D] text-white flex items-center justify-between text-xs">
            <span className="font-semibold truncate">
              {customImageDataUrl ? customImageName || 'Uploaded Frame' : activePreset.label}
            </span>
            <span className="text-[#F97316] font-mono tabular-nums whitespace-nowrap">
              {activeAnalysis
                ? `${activeAnalysis.freeCount} Free / ${activeAnalysis.occupiedCount} Occupied · ${activeAnalysis.inferenceMs} ms`
                : 'Ready to scan'}
            </span>
          </div>

          <div className="relative aspect-video bg-[#0D0D0D] overflow-hidden">
            {imageError ? (
              <div className="w-full h-full flex flex-col items-center justify-center bg-[#0D0D0D] text-neutral-300 p-6 text-center">
                <Camera className="w-10 h-10 text-neutral-500 mb-3" />
                <div className="text-sm font-medium">{activePreset.label}</div>
                <p className="text-xs text-neutral-400 mt-1">
                  Overhead feed preview unavailable. Upload a parking photo to test vision detection.
                </p>
              </div>
            ) : (
              <img
                src={displayImageUrl}
                alt={customImageDataUrl ? 'Uploaded parking lot camera frame' : activePreset.label}
                referrerPolicy="no-referrer"
                onError={() => setImageError(true)}
                className="w-full h-full object-cover block"
              />
            )}

            {activeAnalysis && activeAnalysis.bays.length > 0 && (
              <svg
                viewBox="0 0 1000 1000"
                preserveAspectRatio="none"
                className="absolute inset-0 w-full h-full pointer-events-none"
                aria-label="Detected parking bay bounding boxes"
              >
                {activeAnalysis.bays.map((bay, idx) => {
                  const [ymin, xmin, ymax, xmax] = bay.bbox;
                  const width = Math.max(20, xmax - xmin);
                  const height = Math.max(20, ymax - ymin);
                  const isFree = bay.status === 'free';
                  const stroke = isFree ? '#10B981' : '#F97316';
                  const fill = isFree ? 'rgba(16, 185, 129, 0.18)' : 'rgba(249, 115, 22, 0.24)';

                  return (
                    <g key={`${bay.bayCode}-${idx}`}>
                      <rect x={xmin} y={ymin} width={width} height={height} fill={fill} stroke={stroke} strokeWidth={5} rx={8} />
                      <rect
                        x={xmin}
                        y={Math.max(4, ymin - 44)}
                        width={Math.max(130, width * 0.85)}
                        height={40}
                        fill={isFree ? '#065F46' : '#0D0D0D'}
                        rx={6}
                      />
                      <text
                        x={xmin + 12}
                        y={Math.max(30, ymin - 17)}
                        fill="#FFFFFF"
                        fontSize="24"
                        fontFamily="JetBrains Mono, monospace"
                        fontWeight="600"
                      >
                        {bay.bayCode} · {isFree ? 'FREE' : 'OCC'}
                      </text>
                    </g>
                  );
                })}
              </svg>
            )}
          </div>
        </div>

        <div className="lg:col-span-4 bg-white border border-neutral-200 rounded-2xl p-5 space-y-5">
          <div>
            <h2 className="text-base font-bold text-[#0D0D0D]">Bay Occupancy Readout</h2>
            <p className="text-xs text-neutral-600 mt-1">
              {activeAnalysis
                ? activeAnalysis.summary
                : 'Click "Run Vision Detection" to analyze stall occupancy and license plates from any camera frame.'}
            </p>
          </div>

          {activeAnalysis && (
            <>
              <div className="grid grid-cols-3 gap-3 py-3 border-y border-neutral-200 text-center">
                <div>
                  <div className="text-xs text-neutral-500">Detected</div>
                  <div className="font-mono text-xl font-bold text-[#0D0D0D] tabular-nums mt-0.5">
                    {activeAnalysis.totalBays}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-neutral-500">Open</div>
                  <div className="font-mono text-xl font-bold text-emerald-700 tabular-nums mt-0.5">
                    {activeAnalysis.freeCount}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-neutral-500">Occupied</div>
                  <div className="font-mono text-xl font-bold text-[#F97316] tabular-nums mt-0.5">
                    {activeAnalysis.occupiedCount}
                  </div>
                </div>
              </div>

              <div className="divide-y divide-neutral-100 max-h-64 overflow-y-auto -mx-5 px-5">
                {activeAnalysis.bays.map((bay, idx) => (
                  <div key={`${bay.bayCode}-${idx}`} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-[#0D0D0D]">{bay.bayCode}</span>
                        <span className={bay.status === 'free' ? 'font-semibold text-emerald-700' : 'font-semibold text-[#EA580C]'}>
                          {bay.status === 'free' ? 'Free' : 'Occupied'}
                        </span>
                      </div>
                      <div className="text-neutral-600 truncate mt-0.5">
                        {bay.vehicleType} · Plate: {bay.plateHint}
                      </div>
                    </div>
                    <div className="font-mono text-neutral-500 tabular-nums shrink-0">
                      {Math.round(bay.confidence * 100)}%
                    </div>
                  </div>
                ))}
              </div>

              <div className="pt-3 border-t border-neutral-200 space-y-3">
                <div>
                  <label htmlFor="sync-lot-select" className="block text-xs font-semibold text-[#0D0D0D] mb-1.5">
                    Push Live State to Facility
                  </label>
                  <select
                    id="sync-lot-select"
                    value={resolvedTargetLotId}
                    onChange={(e) => setTargetLotId(e.target.value)}
                    disabled={lots.length === 0}
                    className="w-full h-10 px-3 text-xs bg-white border border-neutral-300 rounded-lg text-[#0D0D0D] focus:outline-none focus:border-[#F97316]"
                  >
                    {lots.length === 0 ? (
                      <option value="">Search a map area first</option>
                    ) : (
                      lots.map((lot) => (
                        <option key={lot.id} value={lot.id}>
                          {lot.name}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <button
                  type="button"
                  disabled={!resolvedTargetLotId}
                  onClick={handleSyncToLot}
                  className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-[#0D0D0D] rounded-xl hover:bg-neutral-800 transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[#F97316]" />
                  <span>Sync to Live Driver Map</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
