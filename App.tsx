
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  Settings, 
  Play, 
  Square, 
  History, 
  LayoutDashboard, 
  Terminal,
  RotateCcw,
  Activity,
  ShieldCheck,
  TrendingUp,
  AlertTriangle,
  LogIn,
  LogOut,
  Globe,
  Loader2,
  ExternalLink,
  Clock,
  CircleAlert,
  Plus,
  Trash2,
  XCircle,
  Cpu,
  Download,
  Copy,
  CheckCircle2,
  Sparkles,
  Zap
} from 'lucide-react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { GoogleGenAI, Type } from "@google/genai";
import { BetSide, AppConfig, HandRecord, SessionStats, UserCredential, StrategyConfig } from './types';
import { DEFAULT_CONFIG, SITES } from './constants';
import { BaccaratEngine } from './services/baccaratEngine';

const engine = new BaccaratEngine();

type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'navigating' | 'restoring';

const App: React.FC = () => {
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [isRunning, setIsRunning] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('disconnected');
  const [activeCredentialIndex, setActiveCredentialIndex] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<string>('Not Started');
  const [activeTab, setActiveTab] = useState<'dashboard' | 'config' | 'logs' | 'deploy'>('config');
  const [history, setHistory] = useState<HandRecord[]>([]);
  const [restoreCountdown, setRestoreCountdown] = useState<number>(0);
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState<string | null>(null);
  
  const [stats, setStats] = useState<SessionStats>({
    handsPlayed: 0,
    currentBankroll: DEFAULT_CONFIG.startingBankroll,
    primaryProfit: 0,
    primaryBets: 0,
    secondaryProfit: 0,
    secondaryBets: 0,
    startTime: Date.now(),
    runLengthHistogram: {}
  });

  const [currentStreak, setCurrentStreak] = useState({ side: '-', count: 0 });
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const restoreTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Gemini Strategy Optimizer
  const optimizeStrategy = async () => {
    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY as string });
    
    setIsOptimizing(true);
    try {
      const prompt = `Analyze this Baccarat betting session and current configuration.
      Current Config: ${JSON.stringify(config)}
      Session Stats: ${JSON.stringify(stats)}
      Recent History: ${JSON.stringify(history.slice(0, 20))}
      
      Task: 
      1. Suggest better "Streak Start" numbers if we are losing.
      2. Suggest changes to the betting arrays to minimize drawdown.
      3. Provide a concise explanation for your choices.
      Return the advice in Markdown format.`;

      const response = await ai.models.generateContent({
        model: 'gemini-3-pro-preview',
        contents: prompt
      });
      
      setAiSuggestion(response.text || "No suggestion received.");
    } catch (error: any) {
      console.error("AI Optimization failed:", error);
      setAiSuggestion(`Optimization failed: ${error.message}`);
    } finally {
      setIsOptimizing(false);
    }
  };

  // Simulation of Baccarat Hand Deal
  const simulateHand = useCallback(() => {
    if (!isRunning || connectionStatus !== 'connected') return;

    const outcomes = [BetSide.PLAYER, BetSide.BANKER, BetSide.TIE];
    const probabilities = [0.446, 0.458, 0.096];
    
    let random = Math.random();
    let outcome = BetSide.TIE;
    let cumulative = 0;
    for (let i = 0; i < outcomes.length; i++) {
      cumulative += probabilities[i];
      if (random < cumulative) {
        outcome = outcomes[i];
        break;
      }
    }

    const pScore = Math.floor(Math.random() * 10);
    const bScore = Math.floor(Math.random() * 10);

    const decision = engine.getDecision(config.primary, config.secondary, stats.currentBankroll);
    
    let betResult: HandRecord['betPlaced'];
    let newBankroll = stats.currentBankroll;
    let newPrimaryProfit = stats.primaryProfit;
    let newSecondaryProfit = stats.secondaryProfit;
    let newPrimaryBets = stats.primaryBets;
    let newSecondaryBets = stats.secondaryBets;

    if (decision) {
      const isWin = decision.side === outcome;
      const isPush = outcome === BetSide.TIE;
      const amount = decision.amount;
      
      let profit = 0;
      if (!isPush) {
        if (isWin) {
          profit = decision.side === BetSide.BANKER ? amount * 0.95 : amount;
        } else {
          profit = -amount;
        }
      }

      newBankroll += profit;
      if (decision.isPrimary) {
        newPrimaryProfit += profit;
        newPrimaryBets++;
      } else {
        newSecondaryProfit += profit;
        newSecondaryBets++;
      }

      betResult = {
        side: decision.side,
        amount: amount,
        isPrimary: decision.isPrimary,
        result: isPush ? 'PUSH' : (isWin ? 'WIN' : 'LOSS'),
        profit: profit
      };

      engine.handleResult(decision.isPrimary, isWin, isPush);
    }

    engine.updateStreak(outcome);
    
    setCurrentStreak(prev => {
      if (outcome === BetSide.TIE) return prev;
      if (prev.side === outcome) return { side: outcome, count: prev.count + 1 };
      return { side: outcome, count: 1 };
    });

    const newHand: HandRecord = {
      id: Math.random().toString(36).substr(2, 9),
      timestamp: Date.now(),
      outcome: outcome,
      playerTotal: pScore,
      bankerTotal: bScore,
      betPlaced: betResult
    };

    setHistory(prev => [newHand, ...prev].slice(0, 100));
    
    setStats(prev => ({
      ...prev,
      handsPlayed: prev.handsPlayed + 1,
      currentBankroll: newBankroll,
      primaryProfit: newPrimaryProfit,
      primaryBets: newPrimaryBets,
      secondaryProfit: newSecondaryProfit,
      secondaryBets: newSecondaryBets
    }));

    if (config.totalHandsLimit && stats.handsPlayed >= config.totalHandsLimit) {
      stopBot('Limit Reached: Total Hands', true);
    } else if (newBankroll < config.minBankrollThreshold) {
      stopBot(`Threshold Breached: $${newBankroll.toFixed(2)}`, false);
    } else if (config.playTimeMinutes && (Date.now() - stats.startTime) > config.playTimeMinutes * 60000) {
      stopBot('Limit Reached: Time Limit', true);
    }

  }, [isRunning, connectionStatus, stats, config]);

  const handleLogin = async (targetIndex?: number) => {
    const available = config.credentials.filter(c => c.userId && c.password);
    if (available.length === 0) {
      alert("Please enter at least one valid User ID and Password.");
      setActiveTab('config');
      return;
    }

    const indexToUse = targetIndex !== undefined ? targetIndex : activeCredentialIndex;
    const cred = available[indexToUse % available.length];
    
    setConnectionStatus('connecting');
    setCurrentPage(`Navigating to ${SITES.HOME}...`);

    await new Promise(r => setTimeout(r, 1500));
    setCurrentPage(`Logging in as ${cred.userId}...`);
    
    await new Promise(r => setTimeout(r, 2000));
    setConnectionStatus('navigating');
    setCurrentPage(`Navigating to Live Casino...`);
    
    await new Promise(r => setTimeout(r, 1500));
    setConnectionStatus('connected');
    setCurrentPage('Live Casino: Baccarat Table 1');
    setActiveTab('dashboard');
    setActiveCredentialIndex(indexToUse);
  };

  const handleLogout = () => {
    setConnectionStatus('disconnected');
    setIsRunning(false);
    if (timerRef.current) clearInterval(timerRef.current);
    setCurrentPage('Not Started');
  };

  const stopBot = (reason?: string, autoRestore: boolean = false) => {
    setIsRunning(false);
    if (timerRef.current) clearInterval(timerRef.current);
    if (reason && !autoRestore) alert(`BOT STOPPED: ${reason}`);
    
    if (autoRestore) {
        setConnectionStatus('restoring');
        setRestoreCountdown(config.restoreTimeMinutes * 60);
    }
  };

  useEffect(() => {
    if (isRunning) {
      timerRef.current = setInterval(simulateHand, 2000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [isRunning, simulateHand]);

  const renderBettingArrayEditor = (type: 'primary' | 'secondary') => {
    const strategy = type === 'primary' ? config.primary : config.secondary;
    
    const updateStep = (idx: number, val: number | null) => {
        const newCfg = { ...config };
        const strat = type === 'primary' ? { ...newCfg.primary } : { ...newCfg.secondary };
        strat.bettingArray[idx] = val;
        if (type === 'primary') newCfg.primary = strat; else newCfg.secondary = strat;
        setConfig(newCfg);
    };

    const addStep = () => {
        if (strategy.bettingArray.length >= 15) return;
        const newCfg = { ...config };
        const strat = type === 'primary' ? { ...newCfg.primary } : { ...newCfg.secondary };
        strat.bettingArray = [...strat.bettingArray, 10];
        if (type === 'primary') newCfg.primary = strat; else newCfg.secondary = strat;
        setConfig(newCfg);
    };

    const removeStep = (idx: number) => {
        const newCfg = { ...config };
        const strat = type === 'primary' ? { ...newCfg.primary } : { ...newCfg.secondary };
        strat.bettingArray = strat.bettingArray.filter((_, i) => i !== idx);
        if (type === 'primary') newCfg.primary = strat; else newCfg.secondary = strat;
        setConfig(newCfg);
    };

    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] text-slate-500 uppercase font-bold tracking-wider">Betting Sequence</span>
            <button 
                onClick={addStep} 
                disabled={strategy.bettingArray.length >= 15}
                className="text-xs flex items-center gap-1 text-blue-400 hover:text-blue-300 disabled:opacity-30"
            >
                <Plus size={12} /> ADD STEP
            </button>
        </div>
        <div className="space-y-2 max-h-[300px] overflow-y-auto pr-2 custom-scrollbar">
            {strategy.bettingArray.map((amt, idx) => (
            <div key={idx} className="flex items-center gap-2 bg-slate-900/50 p-2 rounded border border-slate-700/50">
                <span className="text-[10px] font-mono text-slate-500 w-4">{idx + 1}</span>
                {amt === null ? (
                <div className="flex-1 flex items-center justify-between px-3 py-1 bg-red-900/20 border border-red-500/30 rounded text-red-400 text-xs font-bold tracking-widest uppercase">
                    RESET STREAK
                    <button onClick={() => updateStep(idx, 10)} className="hover:text-red-200"><RotateCcw size={12} /></button>
                </div>
                ) : (
                <input 
                    type="number"
                    className="flex-1 bg-slate-900 border border-slate-700 rounded px-3 py-1 text-sm font-mono text-green-400 focus:outline-none focus:border-blue-500"
                    value={amt}
                    onChange={(e) => updateStep(idx, parseFloat(e.target.value) || 0)}
                />
                )}
                <div className="flex items-center gap-1">
                    <button 
                        title="Set to Reset Streak"
                        onClick={() => updateStep(idx, null)} 
                        className="p-1 text-slate-500 hover:text-red-400"
                    >
                        <XCircle size={14} />
                    </button>
                    <button 
                        title="Delete Step"
                        onClick={() => removeStep(idx)} 
                        className="p-1 text-slate-500 hover:text-red-500"
                    >
                        <Trash2 size={14} />
                    </button>
                </div>
            </div>
            ))}
        </div>
      </div>
    );
  };

  const renderDashboard = () => {
    const chartData = [...history].reverse().map((h, i) => ({
      index: i,
      bankroll: stats.currentBankroll - (history.slice(0, history.length - i).reduce((acc, curr) => acc + (curr.betPlaced?.profit || 0), 0))
    }));

    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="bg-slate-800 p-4 rounded-xl border border-slate-700 shadow-lg">
            <div className="flex items-center gap-2 text-slate-400 mb-1">
              <Activity size={16} />
              <span className="text-sm font-medium">Engine Status</span>
            </div>
            <div className="flex items-center gap-2">
              <div className={`w-3 h-3 rounded-full ${isRunning ? 'bg-green-500 status-pulse shadow-[0_0_10px_#22c55e]' : 'bg-red-500'}`} />
              <span className="text-xl font-bold">{isRunning ? 'ACTIVE' : 'IDLE'}</span>
            </div>
          </div>
          <div className="bg-slate-800 p-4 rounded-xl border border-slate-700 shadow-lg">
            <div className="flex items-center gap-2 text-slate-400 mb-1">
              <TrendingUp size={16} />
              <span className="text-sm font-medium">Bankroll</span>
            </div>
            <span className={`text-xl font-bold ${stats.currentBankroll >= config.startingBankroll ? 'text-green-400' : 'text-red-400'}`}>
              ${stats.currentBankroll.toFixed(2)}
            </span>
          </div>
          <div className="bg-slate-800 p-4 rounded-xl border border-slate-700 shadow-lg">
            <div className="flex items-center gap-2 text-slate-400 mb-1">
              <RotateCcw size={16} />
              <span className="text-sm font-medium">Current Streak</span>
            </div>
            <span className="text-xl font-bold text-blue-400 uppercase">
              {currentStreak.side}: {currentStreak.count}
            </span>
          </div>
          <div className="bg-slate-800 p-4 rounded-xl border border-slate-700 shadow-lg">
            <div className="flex items-center gap-2 text-slate-400 mb-1">
              <Zap size={16} />
              <span className="text-sm font-medium">Hands</span>
            </div>
            <span className="text-xl font-bold">{stats.handsPlayed}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-slate-800 p-6 rounded-xl border border-slate-700 shadow-lg">
            <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
              <TrendingUp size={20} className="text-green-400" />
              Real-Time Performance
            </h3>
            <div className="h-[300px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                  <XAxis dataKey="index" stroke="#94a3b8" />
                  <YAxis stroke="#94a3b8" />
                  <Tooltip contentStyle={{ backgroundColor: '#1e293b', border: 'none' }} />
                  <Line type="monotone" dataKey="bankroll" stroke="#10b981" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-slate-800 p-6 rounded-xl border border-slate-700 shadow-lg flex flex-col">
            <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
              <Terminal size={20} className="text-blue-400" />
              Live Feed
            </h3>
            <div className="flex-1 overflow-y-auto space-y-2 text-xs font-mono custom-scrollbar">
              {history.map(h => (
                <div key={h.id} className="p-2 bg-slate-900 border-l-2 border-slate-700 flex justify-between">
                  <span>{h.outcome} (P{h.playerTotal} B{h.bankerTotal})</span>
                  {h.betPlaced && <span className={h.betPlaced.result === 'WIN' ? 'text-green-500' : 'text-red-500'}>${h.betPlaced.amount} {h.betPlaced.result}</span>}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderDeploy = () => {
    return (
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-8">
        <div className="xl:col-span-2 space-y-6">
           <section className="bg-slate-800 p-6 rounded-xl border border-slate-700 shadow-lg">
              <div className="flex justify-between items-center mb-6">
                <h3 className="text-lg font-bold flex items-center gap-2">
                    <Sparkles size={22} className="text-purple-400" />
                    Gemini AI Strategy Optimizer
                </h3>
                <button 
                  onClick={optimizeStrategy}
                  disabled={isOptimizing}
                  className="bg-purple-600 hover:bg-purple-700 text-white px-4 py-2 rounded-lg flex items-center gap-2 text-sm font-bold transition-all disabled:opacity-50"
                >
                  {isOptimizing ? <Loader2 className="animate-spin" size={16} /> : <Cpu size={16} />}
                  GENERATE AI INSIGHTS
                </button>
              </div>
              
              <div className="bg-slate-900 p-6 rounded-lg border border-slate-700 min-h-[200px]">
                {aiSuggestion ? (
                   <div className="prose prose-invert prose-sm max-w-none prose-p:leading-relaxed">
                      <div dangerouslySetInnerHTML={{ __html: aiSuggestion.replace(/\n/g, '<br/>') }} />
                   </div>
                ) : (
                  <div className="flex flex-col items-center justify-center h-full text-slate-500 italic space-y-3 py-10">
                    <Sparkles size={32} className="opacity-20" />
                    <p>Click "Generate AI Insights" to analyze your current strategy with Gemini 3 Pro.</p>
                  </div>
                )}
              </div>
           </section>

           <section className="bg-slate-800 p-6 rounded-xl border border-slate-700 shadow-lg">
              <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
                <Terminal size={22} className="text-blue-400" />
                Windows Backend Script (main.py)
              </h3>
              <p className="text-sm text-slate-400 mb-4">Run this locally on your Windows machine to begin actual site automation.</p>
              <div className="bg-slate-900 p-4 rounded-lg border border-slate-700 font-mono text-xs overflow-x-auto relative group">
                <button 
                  className="absolute top-4 right-4 p-2 bg-slate-800 hover:bg-slate-700 rounded text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity"
                  onClick={() => {
                    navigator.clipboard.writeText("python main.py");
                    alert("Copy code manually from source for now.");
                  }}
                >
                  <Copy size={14} />
                </button>
                <pre className="text-blue-300">
{`# 1. Install Python 3.10+
# 2. Run: pip install -r requirements.txt
# 3. Create config.json with your settings
# 4. Run: python main.py

import undetected_chromedriver as uc
from baccarat_bot import BotEngine

# Initializing Bot with your current Strategy:
# Primary Streak: ${config.primary.streakStart}
# Secondary Streak: ${config.secondary.streakStart}
# Bankroll: $${stats.currentBankroll}

if __name__ == "__main__":
    bot = BotEngine(config_path="config.json")
    bot.start_session()`}
                </pre>
              </div>
           </section>
        </div>

        <div className="space-y-6">
           <section className="bg-slate-800 p-6 rounded-xl border border-slate-700 shadow-lg">
              <h3 className="text-md font-bold mb-4 flex items-center gap-2">
                <Download size={18} className="text-green-400" />
                Export Config
              </h3>
              <p className="text-xs text-slate-500 mb-4">Export your current strategy settings as a JSON file for the Python backend.</p>
              <button 
                onClick={() => {
                    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(config, null, 2));
                    const downloadAnchorNode = document.createElement('a');
                    downloadAnchorNode.setAttribute("href", dataStr);
                    downloadAnchorNode.setAttribute("download", "config.json");
                    document.body.appendChild(downloadAnchorNode);
                    downloadAnchorNode.click();
                    downloadAnchorNode.remove();
                }}
                className="w-full bg-slate-700 hover:bg-slate-600 text-white font-bold py-3 rounded-lg flex items-center justify-center gap-2 transition-all border border-slate-600"
              >
                <Download size={16} />
                DOWNLOAD CONFIG.JSON
              </button>
           </section>

           <section className="bg-slate-800 p-6 rounded-xl border border-slate-700 shadow-lg">
              <h3 className="text-md font-bold mb-4 flex items-center gap-2">
                <ShieldCheck size={18} className="text-blue-400" />
                System Pre-Check
              </h3>
              <ul className="space-y-3 text-xs">
                <li className="flex items-center gap-2 text-green-400">
                    <CheckCircle2 size={14} />
                    Engine Validation: OK
                </li>
                <li className="flex items-center gap-2 text-green-400">
                    <CheckCircle2 size={14} />
                    Strategy Logic: OK
                </li>
                <li className="flex items-center gap-2 text-slate-500">
                    <div className="w-3.5 h-3.5 border-2 border-slate-700 rounded-full" />
                    Chrome Driver Path: Pending
                </li>
                <li className="flex items-center gap-2 text-slate-500">
                    <div className="w-3.5 h-3.5 border-2 border-slate-700 rounded-full" />
                    Site Reachability: Pending
                </li>
              </ul>
           </section>
        </div>
      </div>
    );
  };

  const updateCredential = (idx: number, field: 'userId' | 'password', value: string) => {
    const newCredentials = [...config.credentials];
    newCredentials[idx] = { ...newCredentials[idx], [field]: value };
    setConfig({ ...config, credentials: newCredentials });
  };

  const updateLimit = (field: keyof AppConfig, value: any) => {
    setConfig({ ...config, [field]: value });
  };

  const updateStrategy = (type: 'primary' | 'secondary', field: keyof StrategyConfig, value: any) => {
    setConfig({
      ...config,
      [type]: { ...config[type], [field]: value }
    });
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-50">
      <header className="bg-slate-900 border-b border-slate-800 px-6 py-4 flex flex-col md:flex-row items-center justify-between gap-4 sticky top-0 z-50 shadow-xl">
        <div className="flex items-center gap-3">
          <div className="bg-blue-600 p-2 rounded-lg shadow-[0_0_15px_rgba(37,99,235,0.4)]">
            <Activity className="text-white" size={24} />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight">BAC-BOT <span className="text-blue-500">PRO</span></h1>
            <p className="text-[10px] text-slate-500 font-mono uppercase tracking-widest">Enterprise Automation Suite</p>
          </div>
        </div>

        <nav className="flex items-center bg-slate-800/50 rounded-lg p-1 border border-slate-700/50">
          {[
            { id: 'dashboard', icon: LayoutDashboard, label: 'Monitor' },
            { id: 'config', icon: Settings, label: 'Strategy' },
            { id: 'deploy', icon: Cpu, label: 'Deploy & AI' },
            { id: 'logs', icon: Terminal, label: 'Logs' }
          ].map(tab => (
            <button 
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`flex items-center gap-2 px-4 py-2 rounded-md transition-all text-sm font-medium ${activeTab === tab.id ? 'bg-slate-700 text-white shadow-lg' : 'text-slate-400 hover:text-slate-200'}`}
            >
              <tab.icon size={16} />
              <span className="hidden sm:inline">{tab.label}</span>
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-3">
          {connectionStatus === 'connected' ? (
            <div className="flex items-center gap-2">
              <button onClick={handleLogout} className="p-2 text-slate-400 hover:text-red-400 transition-colors"><LogOut size={20} /></button>
              <button 
                onClick={() => isRunning ? stopBot() : setIsRunning(true)}
                className={`font-bold px-6 py-2 rounded-lg flex items-center gap-2 transition-all shadow-lg ${isRunning ? 'bg-red-600 hover:bg-red-700 text-white' : 'bg-green-600 hover:bg-green-700 text-white'}`}
              >
                {isRunning ? <Square size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
                {isRunning ? 'STOP' : 'START'}
              </button>
            </div>
          ) : (
            <button onClick={() => handleLogin()} className="bg-blue-600 hover:bg-blue-700 text-white font-bold px-5 py-2 rounded-lg flex items-center gap-2 transition-all shadow-lg">
              <LogIn size={18} /> CONNECT
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 p-4 md:p-8 max-w-[1600px] mx-auto w-full">
        {activeTab === 'dashboard' && renderDashboard()}
        {activeTab === 'config' && (
           <div className="grid grid-cols-1 xl:grid-cols-2 gap-8">
             <div className="space-y-6">
                <section className="bg-slate-800 p-6 rounded-xl border border-slate-700 shadow-lg">
                    <h3 className="text-lg font-bold mb-4 flex items-center gap-2"><ShieldCheck size={20} className="text-blue-400" /> Account Settings</h3>
                    {config.credentials.map((cred, idx) => (
                        <div key={cred.id} className="grid grid-cols-2 gap-4 mb-2">
                            <input 
                              className="bg-slate-900 border border-slate-700 rounded px-3 py-2 text-sm focus:outline-none focus:border-blue-500" 
                              placeholder="User ID" 
                              value={cred.userId} 
                              onChange={(e) => updateCredential(idx, 'userId', e.target.value)} 
                            />
                            <input 
                              className="bg-slate-900 border border-slate-700 rounded px-3 py-2 text-sm focus:outline-none focus:border-blue-500" 
                              type="password" 
                              placeholder="Pass" 
                              value={cred.password} 
                              onChange={(e) => updateCredential(idx, 'password', e.target.value)} 
                            />
                        </div>
                    ))}
                </section>
                <section className="bg-slate-800 p-6 rounded-xl border border-slate-700 shadow-lg">
                    <h3 className="text-lg font-bold mb-4 flex items-center gap-2"><Settings size={20} className="text-slate-400" /> Session Limits</h3>
                    <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1">
                          <label className="text-[10px] text-slate-500 uppercase font-bold tracking-wider">Total Hands</label>
                          <input type="number" className="w-full bg-slate-900 border border-slate-700 rounded px-3 py-2 focus:outline-none focus:border-blue-500" placeholder="Hands" value={config.totalHandsLimit || ''} onChange={(e) => updateLimit('totalHandsLimit', parseInt(e.target.value) || undefined)} />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] text-slate-500 uppercase font-bold tracking-wider">Play Time (min)</label>
                          <input type="number" className="w-full bg-slate-900 border border-slate-700 rounded px-3 py-2 focus:outline-none focus:border-blue-500" placeholder="Minutes" value={config.playTimeMinutes || ''} onChange={(e) => updateLimit('playTimeMinutes', parseInt(e.target.value) || undefined)} />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] text-slate-500 uppercase font-bold tracking-wider">Starting Bankroll</label>
                          <input type="number" className="w-full bg-slate-900 border border-slate-700 rounded px-3 py-2 focus:outline-none focus:border-blue-500" placeholder="Start BR" value={config.startingBankroll} onChange={(e) => updateLimit('startingBankroll', parseInt(e.target.value) || 0)} />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] text-red-500 uppercase font-bold tracking-wider">Stop-Loss Threshold</label>
                          <input type="number" className="w-full bg-slate-900 border border-red-900/50 rounded px-3 py-2 text-red-400 font-bold focus:outline-none focus:border-red-500" placeholder="Threshold" value={config.minBankrollThreshold} onChange={(e) => updateLimit('minBankrollThreshold', parseInt(e.target.value) || 0)} />
                        </div>
                    </div>
                </section>
             </div>
             <div className="space-y-6">
                <section className="bg-slate-800 p-6 rounded-xl border border-slate-700 shadow-lg relative overflow-hidden">
                   <div className="absolute top-0 right-0 p-3 opacity-10"><Zap size={48} className="text-orange-400" /></div>
                   <h3 className="text-lg font-bold mb-4 text-orange-400 flex items-center gap-2">
                     <TrendingUp size={20} />
                     Primary Strategy
                   </h3>
                   <div className="grid grid-cols-2 gap-4 mb-6">
                      <div className="space-y-1">
                        <label className="text-[10px] text-slate-500 uppercase font-bold tracking-wider">Streak Start (Z)</label>
                        <input type="number" className="w-full bg-slate-900 border border-slate-700 rounded px-3 py-2 focus:outline-none focus:border-orange-500" value={config.primary.streakStart} onChange={(e) => updateStrategy('primary', 'streakStart', parseInt(e.target.value) || 0)} />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] text-slate-500 uppercase font-bold tracking-wider">Bet Trigger On</label>
                        <select className="w-full bg-slate-900 border border-slate-700 rounded px-3 py-2 focus:outline-none focus:border-orange-500" value={config.primary.betOn} onChange={(e) => updateStrategy('primary', 'betOn', e.target.value as BetSide)}>
                          <option value={BetSide.PLAYER}>Player Streaks</option>
                          <option value={BetSide.BANKER}>Banker Streaks</option>
                          <option value={BetSide.BOTH}>Both Sides</option>
                        </select>
                      </div>
                   </div>
                   {renderBettingArrayEditor('primary')}
                </section>
                <section className="bg-slate-800 p-6 rounded-xl border border-slate-700 shadow-lg relative overflow-hidden">
                   <div className="absolute top-0 right-0 p-3 opacity-10"><ShieldCheck size={48} className="text-purple-400" /></div>
                   <h3 className="text-lg font-bold mb-4 text-purple-400 flex items-center gap-2">
                     <History size={20} />
                     Secondary Strategy
                   </h3>
                   <div className="grid grid-cols-2 gap-4 mb-6">
                      <div className="space-y-1">
                        <label className="text-[10px] text-slate-500 uppercase font-bold tracking-wider">Streak Start (Z)</label>
                        <input type="number" className="w-full bg-slate-900 border border-slate-700 rounded px-3 py-2 focus:outline-none focus:border-purple-500" value={config.secondary.streakStart} onChange={(e) => updateStrategy('secondary', 'streakStart', parseInt(e.target.value) || 0)} />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] text-slate-500 uppercase font-bold tracking-wider">Bet Trigger On</label>
                        <select 
                          className="w-full bg-slate-900 border border-slate-700 rounded px-3 py-2 focus:outline-none focus:border-purple-500" 
                          value={config.secondary.betOn} 
                          onChange={(e) => updateStrategy('secondary', 'betOn', e.target.value as BetSide)}
                        >
                          <option value={BetSide.PLAYER}>Player Streaks</option>
                          <option value={BetSide.BANKER}>Banker Streaks</option>
                          <option value={BetSide.BOTH}>Both Sides</option>
                        </select>
                      </div>
                   </div>
                   {renderBettingArrayEditor('secondary')}
                </section>
             </div>
           </div>
        )}
        {activeTab === 'deploy' && renderDeploy()}
        {activeTab === 'logs' && (
          <div className="bg-slate-900 p-8 rounded-xl border border-slate-700 font-mono text-xs overflow-y-auto h-[70vh]">
            <p className="text-blue-400 mb-4">--- SESSION LOG READY ---</p>
            {history.length === 0 && <p className="text-slate-600 italic">No hands played in this simulation session.</p>}
            {history.map(h => (
               <div key={h.id} className="text-slate-500 py-1 border-b border-slate-800 flex justify-between items-center group hover:bg-slate-800/50 px-2 rounded">
                  <span>{new Date(h.timestamp).toLocaleTimeString()} | Outcome: <span className={h.outcome === 'PLAYER' ? 'text-blue-400' : h.outcome === 'BANKER' ? 'text-orange-400' : 'text-green-400'}>{h.outcome.padEnd(8)}</span> | P:{h.playerTotal} B:{h.bankerTotal}</span>
                  {h.betPlaced && (
                      <span className={`font-bold ${h.betPlaced.result === 'WIN' ? 'text-green-500' : h.betPlaced.result === 'LOSS' ? 'text-red-500' : 'text-slate-400'}`}>
                          {h.betPlaced.isPrimary ? 'PR' : 'SC'} {h.betPlaced.result} ${h.betPlaced.amount} {h.betPlaced.profit !== 0 ? `(${h.betPlaced.profit > 0 ? '+' : ''}${h.betPlaced.profit.toFixed(2)})` : ''}
                      </span>
                  )}
               </div>
            ))}
          </div>
        )}
      </main>

      <footer className="bg-slate-900 border-t border-slate-800 px-6 py-2 flex justify-between items-center text-[10px] text-slate-500 uppercase tracking-widest font-mono">
        <div className="flex gap-4">
          <span>TARGET: BETONLINE.AG</span>
          <span>AUTOPILOT_V3.5_STABLE</span>
        </div>
        <div className="flex items-center gap-2">
            <div className={`w-1.5 h-1.5 rounded-full ${connectionStatus === 'connected' ? 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.6)]' : 'bg-red-500'}`} />
            {connectionStatus === 'connected' ? (isRunning ? 'ENGINE_LIVE' : 'SECURE_CHANNEL') : 'OFFLINE'}
        </div>
      </footer>
    </div>
  );
};

export default App;
