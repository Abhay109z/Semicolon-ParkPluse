import React, { useState } from 'react';
import {
  Bot,
  Camera,
  CheckCircle2,
  Cpu,
  Flame,
  Lock,
  Play,
  Send,
  Sparkles,
  Store,
  TrendingUp,
  Wrench,
} from 'lucide-react';
import type {
  AuthSession,
  Booking,
  GeminiChatMessage,
  GeminiParkingPrediction,
  GeminiToolExecution,
  ParkingLot,
  VisionAnalysisResult,
} from '../types/parking';
import { formatInr } from '../utils/parkingEnrichment';
import { VisionDetectView } from './VisionDetectView';

export type GeminiSubTab = 'copilot' | 'vision' | 'prediction' | 'owner';

interface GeminiAiHubViewProps {
  subTab: GeminiSubTab;
  onChangeSubTab: (tab: GeminiSubTab) => void;
  destinationName: string;
  lots: ParkingLot[];
  authSession: AuthSession | null;
  activeBooking: Booking | null;
  driverMessages: GeminiChatMessage[];
  ownerMessages: GeminiChatMessage[];
  prediction: GeminiParkingPrediction | null;
  demoVisionAnalysis?: VisionAnalysisResult | null;
  predictionLoading: boolean;
  predictionError: string | null;
  copilotLoading: boolean;
  ownerLoading: boolean;
  onSendDriverPrompt: (prompt: string) => Promise<void>;
  onSendOwnerPrompt: (prompt: string) => Promise<void>;
  onRunPrediction: () => Promise<void>;
  onSyncVisionToLot: (lotId: string, analysis: VisionAnalysisResult) => void;
  onQuickLockRecommendedLot: (lotId: string) => void;
  onRunDemoStep: (stepId: number) => Promise<string>;
}

const DRIVER_QUICK_PROMPTS = [
  'Find the fastest EV charging spot near me and lock it for 2 hours',
  'Show me the cheapest Leftover-Nook or 2W bay under ₹50/hr',
  'Broadcast that I am leaving my spot in 5 mins for ₹30 Spot Relay credits',
  'Trigger a privacy-first Blocked Car siren for CG-07-EV-4102 at Gate 2',
  'Book a Wave B staggered convoy pass for Sector-9 Hospital',
];

const OWNER_QUICK_PROMPTS = [
  'Audit my portfolio revenue and run a Dead-Hour Flash Yield Sweep now',
  'Set Flash Dead-Hour discount to 45% and EV charging bundle to ₹25/hr',
  'Pause my micro-shopfront offline for maintenance',
  'Resume my micro-shopfront online for incoming drivers',
];

const DEMO_WORKFLOW_STEPS = [
  {
    id: 1,
    title: '1. Guest / Client Session',
    detail: 'Start instant Guest session with privacy plate alias',
  },
  {
    id: 2,
    title: '2. Gemini Vision Scan',
    detail: 'Detect open/occupied bays & plates from overhead camera',
  },
  {
    id: 3,
    title: '3. AI 60-Min Prediction',
    detail: 'Forecast surge risk, occupancy curve & optimal lot',
  },
  {
    id: 4,
    title: '4. Gemini Agent Lock Bay',
    detail: 'Function-call atomic bay lock & issue QR/OTP Gate Pass',
  },
  {
    id: 5,
    title: '5. Spot Relay + Siren',
    detail: 'Broadcast P2P Spot Relay & trigger Blocked Car privacy alert',
  },
  {
    id: 6,
    title: '6. Owner AI Yield Sweep',
    detail: 'Owner Assistant runs Dead-Hour Flash Discount via tool call',
  },
];

const ToolExecutionList: React.FC<{ executions: GeminiToolExecution[] }> = ({ executions }) => {
  if (!executions || executions.length === 0) return null;
  return (
    <div className="mt-2.5 space-y-1.5">
      {executions.map((ex, idx) => (
        <div
          key={`${ex.toolName}-${idx}`}
          className={`p-2.5 rounded-xl border text-[11px] font-mono ${
            ex.status === 'ok'
              ? 'bg-[#0D0D0D] border-neutral-800 text-neutral-200'
              : 'bg-red-950 border-red-800 text-red-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[#F97316] font-semibold">
            <span className="inline-flex items-center gap-1.5">
              <Wrench className="w-3 h-3" />
              fn: {ex.toolName}()
            </span>
            <span className={ex.status === 'ok' ? 'text-emerald-400' : 'text-red-400'}>
              {ex.status === 'ok' ? 'EXECUTED' : 'ERROR'}
            </span>
          </div>
          {Object.keys(ex.args || {}).length > 0 && (
            <div className="text-neutral-400 mt-1 break-all">
              args: {JSON.stringify(ex.args)}
            </div>
          )}
          <div className="text-neutral-300 mt-1 break-all">
            result: {JSON.stringify(ex.result)}
          </div>
        </div>
      ))}
    </div>
  );
};

export const GeminiAiHubView: React.FC<GeminiAiHubViewProps> = ({
  subTab,
  onChangeSubTab,
  destinationName,
  lots,
  authSession,
  activeBooking,
  driverMessages,
  ownerMessages,
  prediction,
  demoVisionAnalysis,
  predictionLoading,
  predictionError,
  copilotLoading,
  ownerLoading,
  onSendDriverPrompt,
  onSendOwnerPrompt,
  onRunPrediction,
  onSyncVisionToLot,
  onQuickLockRecommendedLot,
  onRunDemoStep,
}) => {
  const [driverInput, setDriverInput] = useState('');
  const [ownerInput, setOwnerInput] = useState('');
  const [runningStepId, setRunningStepId] = useState<number | null>(null);
  const [completedSteps, setCompletedSteps] = useState<number[]>([]);
  const [demoLog, setDemoLog] = useState<{ ok: boolean; text: string } | null>(null);
  const [runningAllDemo, setRunningAllDemo] = useState(false);

  const handleStepClick = async (stepId: number) => {
    setRunningStepId(stepId);
    setDemoLog(null);
    try {
      if (stepId === 2) onChangeSubTab('vision');
      if (stepId === 3) onChangeSubTab('prediction');
      if (stepId === 4 || stepId === 5) onChangeSubTab('copilot');
      if (stepId === 6) onChangeSubTab('owner');
      const msg = await onRunDemoStep(stepId);
      setCompletedSteps((prev) => (prev.includes(stepId) ? prev : [...prev, stepId]));
      setDemoLog({ ok: true, text: msg });
      return true;
    } catch (err: unknown) {
      setDemoLog({
        ok: false,
        text: err instanceof Error ? err.message : 'Demo step encountered an error.',
      });
      return false;
    } finally {
      setRunningStepId(null);
    }
  };

  const handleRunFullDemo = async () => {
    if (runningStepId !== null || runningAllDemo) return;
    setRunningAllDemo(true);
    try {
      for (const step of DEMO_WORKFLOW_STEPS) {
        const ok = await handleStepClick(step.id);
        if (!ok) break;
      }
    } finally {
      setRunningAllDemo(false);
    }
  };

  const handleDriverSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = driverInput.trim();
    if (!text || copilotLoading) return;
    setDriverInput('');
    await onSendDriverPrompt(text);
  };

  const handleOwnerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = ownerInput.trim();
    if (!text || ownerLoading) return;
    setOwnerInput('');
    await onSendOwnerPrompt(text);
  };

  return (
    <div className="space-y-6">
      {/* Header + Mode Switcher */}
      <div className="bg-white border border-black/10 rounded-2xl p-5 shadow-md shadow-black/10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold uppercase tracking-wider text-[#EA580C]">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Gemini AI Intelligence & Function-Calling Agents</span>
          </div>
          <h1 className="text-2xl font-bold text-[#0D0D0D] tracking-tight mt-0.5">
            Gemini Smart Parking Suite
          </h1>
          <p className="text-sm text-neutral-600 mt-1">
            Live server-side Gemini Vision bay detection, Driver Copilot with Function Calling, 60-minute AI Parking Prediction, and Owner Yield Assistant.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-xl border border-neutral-200 overflow-x-auto shrink-0">
          {(
            [
              { id: 'copilot', label: 'Parking Copilot', icon: Bot },
              { id: 'vision', label: 'Vision Detect', icon: Camera },
              { id: 'prediction', label: 'AI Prediction', icon: TrendingUp },
              { id: 'owner', label: 'Owner Assistant', icon: Store },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangeSubTab(tab.id)}
                className={`px-3.5 py-2 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  active ? 'bg-[#0D0D0D] text-white' : 'text-neutral-600 hover:text-[#0D0D0D]'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#F97316]' : ''}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Interactive End-to-End Live Demo Workflow Strip */}
      <div className="bg-[#0D0D0D] text-white rounded-2xl p-5 space-y-4 shadow-lg shadow-black/20">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-xs font-mono uppercase tracking-wider text-[#F97316] inline-flex items-center gap-1.5">
              <Play className="w-3.5 h-3.5" />
              <span>Interactive End-to-End Live Demo Workflow</span>
            </div>
            <p className="text-xs text-neutral-400 mt-0.5">
              Click any step below—or launch the full 6-step walkthrough—to run real live backend + Gemini APIs in sequence.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span className="font-mono text-xs text-neutral-400 tabular-nums whitespace-nowrap">
              {completedSteps.length} / {DEMO_WORKFLOW_STEPS.length} verified
            </span>
            <button
              type="button"
              disabled={runningStepId !== null || runningAllDemo}
              onClick={() => void handleRunFullDemo()}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-[#F97316] rounded-xl hover:bg-[#EA580C] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{runningAllDemo ? 'Running Demo...' : 'Run Full 6-Step Demo'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-2.5">
          {DEMO_WORKFLOW_STEPS.map((step) => {
            const done =
              completedSteps.includes(step.id) ||
              (step.id === 1 && Boolean(authSession)) ||
              (step.id === 4 && Boolean(activeBooking));
            const running = runningStepId === step.id;
            return (
              <button
                key={step.id}
                type="button"
                disabled={runningStepId !== null}
                onClick={() => void handleStepClick(step.id)}
                className={`p-3 rounded-xl border text-left transition-colors cursor-pointer disabled:opacity-60 ${
                  done
                    ? 'bg-neutral-900 border-emerald-500/60 hover:border-emerald-400'
                    : 'bg-neutral-900/70 border-neutral-800 hover:border-[#F97316]'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-xs font-bold text-white">{step.title}</span>
                  {done && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                </div>
                <p className="text-[11px] text-neutral-400 mt-1 leading-snug">
                  {running ? 'Running live API...' : step.detail}
                </p>
              </button>
            );
          })}
        </div>

        {demoLog && (
          <div
            className={`px-3.5 py-2.5 rounded-xl border text-xs flex items-center gap-2 ${
              demoLog.ok
                ? 'bg-neutral-900 border-emerald-500/60 text-neutral-100'
                : 'bg-red-950/80 border-red-500/70 text-red-100'
            }`}
          >
            <Sparkles
              className={`w-4 h-4 shrink-0 ${demoLog.ok ? 'text-emerald-400' : 'text-red-400'}`}
            />
            <span>{demoLog.text}</span>
          </div>
        )}
      </div>

      {/* PANEL 1: GEMINI PARKING COPILOT (DRIVER AGENT WITH FUNCTION CALLING) */}
      {subTab === 'copilot' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 bg-white border border-neutral-200 rounded-2xl overflow-hidden flex flex-col">
            <div className="px-5 py-4 bg-[#0D0D0D] text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#F97316] text-white flex items-center justify-center">
                  <Bot className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold">Gemini Parking Copilot · Function Calling Agent</h2>
                  <p className="text-[11px] text-neutral-400">
                    Can search & rank lots, atomically lock bays, broadcast Spot Relays, trigger Blocked Car sirens, book Convoy passes & switch cities.
                  </p>
                </div>
              </div>
              <span className="font-mono text-[11px] text-[#F97316] whitespace-nowrap">
                6 Live Tools
              </span>
            </div>

            <div className="p-5 space-y-4 min-h-[340px] max-h-[480px] overflow-y-auto bg-[#FFF8F3]">
              {driverMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-4 py-3 text-xs leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-[#0D0D0D] text-white'
                        : 'bg-white border border-neutral-200 text-[#0D0D0D]'
                    }`}
                  >
                    <div className="whitespace-pre-wrap">{msg.text}</div>
                    {msg.toolExecutions && msg.toolExecutions.length > 0 && (
                      <ToolExecutionList executions={msg.toolExecutions} />
                    )}
                  </div>
                </div>
              ))}
              {copilotLoading && (
                <div className="flex justify-start">
                  <div className="rounded-2xl px-4 py-3 text-xs bg-white border border-[#FDBA74] text-[#0D0D0D] inline-flex items-center gap-2">
                    <Cpu className="w-3.5 h-3.5 text-[#F97316] animate-pulse" />
                    <span>Gemini Agent reasoning & executing live function calls...</span>
                  </div>
                </div>
              )}
            </div>

            <form
              onSubmit={handleDriverSubmit}
              className="p-4 border-t border-neutral-200 bg-white flex items-center gap-2.5"
            >
              <input
                type="text"
                value={driverInput}
                onChange={(e) => setDriverInput(e.target.value)}
                placeholder={`Ask Gemini Copilot for ${destinationName} (e.g. "Lock fastest EV spot for 2h")...`}
                className="flex-1 h-11 px-3.5 text-sm bg-white border border-neutral-300 rounded-xl text-[#0D0D0D] focus:outline-none focus:border-[#F97316]"
              />
              <button
                type="submit"
                disabled={copilotLoading || !driverInput.trim()}
                className="px-4 h-11 text-xs font-semibold text-white bg-[#F97316] rounded-xl hover:bg-[#EA580C] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send</span>
              </button>
            </form>
          </div>

          <div className="lg:col-span-4 bg-white border border-neutral-200 rounded-2xl p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-[#0D0D0D]">1-Click Agent Commands</h3>
              <p className="text-xs text-neutral-600 mt-0.5">
                Trigger genuine Gemini Function Calling executions that mutate the live app & Socket.io state:
              </p>
            </div>
            <div className="space-y-2">
              {DRIVER_QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={copilotLoading}
                  onClick={() => void onSendDriverPrompt(q)}
                  className="w-full text-left p-3 rounded-xl border border-neutral-200 hover:border-[#F97316] hover:bg-[#FFF7ED] text-xs font-medium text-[#0D0D0D] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
            </div>
            <div className="pt-3 border-t border-neutral-200 text-[11px] text-neutral-600 space-y-1 font-mono">
              <div className="font-semibold text-[#0D0D0D]">Registered Function Tools:</div>
              <div>· search_and_rank_parking()</div>
              <div>· lock_parking_bay()</div>
              <div>· broadcast_spot_relay()</div>
              <div>· send_blocked_car_siren()</div>
              <div>· reserve_convoy_pass()</div>
              <div>· switch_city_destination()</div>
            </div>
          </div>
        </div>
      )}

      {/* PANEL 2: GEMINI VISION SMART PARKING DETECTION */}
      {subTab === 'vision' && (
        <VisionDetectView
          lots={lots}
          externalAnalysis={demoVisionAnalysis}
          onSyncVisionToLot={onSyncVisionToLot}
        />
      )}

      {/* PANEL 3: AI PARKING PREDICTION ENGINE */}
      {subTab === 'prediction' && (
        <div className="space-y-5">
          <div className="bg-white border border-neutral-200 rounded-2xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="text-xs font-mono uppercase tracking-wider text-[#F97316] font-semibold">
                Gemini Structured Demand & Surge Forecasting
              </div>
              <h2 className="text-lg font-bold text-[#0D0D0D] mt-0.5">
                AI 60-Minute Parking Prediction for {destinationName}
              </h2>
              <p className="text-xs text-neutral-600 mt-1">
                Synthesizes live open bays, active atomic locks, leaving-soon pings, and historical Indian urban demand curves into a 60-minute forecast.
              </p>
            </div>
            <button
              type="button"
              disabled={predictionLoading}
              onClick={() => void onRunPrediction()}
              className="px-5 py-2.5 text-xs font-semibold text-white bg-[#F97316] rounded-xl hover:bg-[#EA580C] inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <TrendingUp className="w-4 h-4" />
              <span>{predictionLoading ? 'Forecasting with Gemini...' : 'Run AI Parking Prediction'}</span>
            </button>
          </div>

          {predictionError && (
            <div className="px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900">
              {predictionError}
            </div>
          )}

          {!prediction ? (
            <div className="bg-white border border-neutral-200 rounded-2xl p-10 text-center space-y-3">
              <TrendingUp className="w-8 h-8 text-[#F97316] mx-auto" />
              <p className="text-sm font-semibold text-[#0D0D0D]">
                Click "Run AI Parking Prediction" to generate a live 60-minute occupancy & ₹ tariff trajectory for {destinationName}.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left: 60-Min Trajectory Chart */}
              <div className="lg:col-span-7 bg-white border border-neutral-200 rounded-2xl p-6 space-y-5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-[#0D0D0D]">
                      Next 60-Min Occupancy & Tariff Trajectory
                    </h3>
                    <p className="text-xs text-neutral-600 mt-0.5">{prediction.summary}</p>
                  </div>
                  <span
                    className={`px-3 py-1 rounded-lg font-mono text-xs font-bold whitespace-nowrap ${
                      prediction.surgeRisk === 'Peak' || prediction.surgeRisk === 'High'
                        ? 'bg-[#0D0D0D] text-[#F97316]'
                        : 'bg-[#FFF7ED] text-[#EA580C] border border-[#FED7AA]'
                    }`}
                  >
                    Surge Risk: {prediction.surgeRisk}
                  </span>
                </div>

                <div className="grid grid-cols-5 gap-3 items-end h-44 pt-4 border-t border-neutral-200">
                  {prediction.timeline.map((pt) => {
                    const isPeak = pt.predictedOccupancyPct >= 75;
                    return (
                      <div key={pt.offsetLabel} className="flex flex-col items-center gap-1.5 h-full justify-end">
                        <span className="font-mono text-xs font-bold text-[#0D0D0D] tabular-nums">
                          {pt.predictedOccupancyPct}%
                        </span>
                        <div className="w-full bg-neutral-100 rounded-lg h-24 flex items-end overflow-hidden">
                          <div
                            style={{ height: `${Math.max(10, pt.predictedOccupancyPct)}%` }}
                            className={`w-full rounded-t-lg transition-all duration-300 ${
                              isPeak ? 'bg-[#0D0D0D]' : 'bg-[#F97316]'
                            }`}
                          />
                        </div>
                        <span className="text-xs font-semibold text-[#0D0D0D]">{pt.offsetLabel}</span>
                        <span className="font-mono text-[11px] text-neutral-500 tabular-nums">
                          {formatInr(pt.predictedRateInr)}/hr
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Right: Optimal Action & Telemetry Signals */}
              <div className="lg:col-span-5 bg-[#0D0D0D] text-white rounded-2xl p-6 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-mono text-[#F97316] uppercase">
                      AI Optimal Recommendation
                    </div>
                    <h3 className="text-base font-bold mt-0.5">{prediction.recommendedLotName}</h3>
                  </div>
                  <span className="font-mono text-xs font-bold text-emerald-400 whitespace-nowrap">
                    Save ~{formatInr(prediction.estimatedSavingsInr)}
                  </span>
                </div>

                <div className="p-3.5 rounded-xl bg-neutral-900 border border-neutral-800 space-y-1.5 text-xs">
                  <div className="text-neutral-400">
                    Best Arrival Window:{' '}
                    <strong className="text-white">{prediction.bestArrivalWindow}</strong>
                  </div>
                  <div className="text-neutral-400">
                    Recommended Action:{' '}
                    <strong className="text-[#F97316]">{prediction.recommendedAction}</strong>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-neutral-300">Explainable Signals</div>
                  {prediction.keySignals.map((sig, i) => (
                    <div key={i} className="text-xs text-neutral-400 flex items-start gap-2">
                      <Flame className="w-3.5 h-3.5 text-[#F97316] shrink-0 mt-0.5" />
                      <span>{sig}</span>
                    </div>
                  ))}
                </div>

                {prediction.recommendedLotId && (
                  <button
                    type="button"
                    onClick={() => onQuickLockRecommendedLot(prediction.recommendedLotId)}
                    className="w-full py-2.5 text-xs font-semibold text-white bg-[#F97316] rounded-xl hover:bg-[#EA580C] inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>Lock Recommended Facility Now</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* PANEL 4: GEMINI OWNER ASSISTANT (HOST YIELD & OPS AGENT) */}
      {subTab === 'owner' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 bg-white border border-neutral-200 rounded-2xl overflow-hidden flex flex-col">
            <div className="px-5 py-4 bg-[#0D0D0D] text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#F97316] text-white flex items-center justify-center">
                  <Store className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold">Gemini Owner Assistant · Autonomous Yield Agent</h2>
                  <p className="text-[11px] text-neutral-400">
                    Edits pricing sliders, executes Socket.io Dead-Hour Flash sweeps, toggles Micro-Shopfronts online/offline, and verifies driver OTPs.
                  </p>
                </div>
              </div>
              <span className="font-mono text-[11px] text-[#F97316] whitespace-nowrap">
                5 Host Tools
              </span>
            </div>

            <div className="p-5 space-y-4 min-h-[340px] max-h-[480px] overflow-y-auto bg-[#FFF8F3]">
              {ownerMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-4 py-3 text-xs leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-[#0D0D0D] text-white'
                        : 'bg-white border border-neutral-200 text-[#0D0D0D]'
                    }`}
                  >
                    <div className="whitespace-pre-wrap">{msg.text}</div>
                    {msg.toolExecutions && msg.toolExecutions.length > 0 && (
                      <ToolExecutionList executions={msg.toolExecutions} />
                    )}
                  </div>
                </div>
              ))}
              {ownerLoading && (
                <div className="flex justify-start">
                  <div className="rounded-2xl px-4 py-3 text-xs bg-white border border-[#FDBA74] text-[#0D0D0D] inline-flex items-center gap-2">
                    <Cpu className="w-3.5 h-3.5 text-[#F97316] animate-pulse" />
                    <span>Gemini Owner Assistant optimizing yield & executing tools...</span>
                  </div>
                </div>
              )}
            </div>

            <form
              onSubmit={handleOwnerSubmit}
              className="p-4 border-t border-neutral-200 bg-white flex items-center gap-2.5"
            >
              <input
                type="text"
                value={ownerInput}
                onChange={(e) => setOwnerInput(e.target.value)}
                placeholder='Ask Owner Assistant (e.g. "Set Dead-Hour discount to 45% and run sweep")...'
                className="flex-1 h-11 px-3.5 text-sm bg-white border border-neutral-300 rounded-xl text-[#0D0D0D] focus:outline-none focus:border-[#F97316]"
              />
              <button
                type="submit"
                disabled={ownerLoading || !ownerInput.trim()}
                className="px-4 h-11 text-xs font-semibold text-white bg-[#0D0D0D] rounded-xl hover:bg-neutral-800 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5 text-[#F97316]" />
                <span>Run</span>
              </button>
            </form>
          </div>

          <div className="lg:col-span-4 bg-white border border-neutral-200 rounded-2xl p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-[#0D0D0D]">1-Click Owner Actions</h3>
              <p className="text-xs text-neutral-600 mt-0.5">
                Let Gemini adjust live sliders, run flash sweeps, or verify an incoming driver OTP:
              </p>
            </div>
            <div className="space-y-2">
              {OWNER_QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={ownerLoading}
                  onClick={() => void onSendOwnerPrompt(q)}
                  className="w-full text-left p-3 rounded-xl border border-neutral-200 hover:border-[#F97316] hover:bg-[#FFF7ED] text-xs font-medium text-[#0D0D0D] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
              {activeBooking && (
                <button
                  type="button"
                  disabled={ownerLoading}
                  onClick={() =>
                    void onSendOwnerPrompt(
                      `Verify incoming driver gate OTP ${activeBooking.otpCode} for ${activeBooking.vehiclePlate}`
                    )
                  }
                  className="w-full text-left p-3 rounded-xl border border-[#FDBA74] bg-[#FFF7ED] hover:border-[#F97316] text-xs font-semibold text-[#0D0D0D] transition-colors cursor-pointer disabled:opacity-50"
                >
                  Verify active booking OTP ({activeBooking.otpCode} · {activeBooking.vehiclePlate})
                </button>
              )}
            </div>
            <div className="pt-3 border-t border-neutral-200 text-[11px] text-neutral-600 space-y-1 font-mono">
              <div className="font-semibold text-[#0D0D0D]">Host Function Tools:</div>
              <div>· get_owner_portfolio_summary()</div>
              <div>· update_pricing_policy()</div>
              <div>· run_dead_hour_yield_sweep()</div>
              <div>· toggle_micro_shopfront()</div>
              <div>· verify_driver_qr_or_otp()</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
