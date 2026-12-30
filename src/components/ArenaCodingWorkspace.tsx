import React, { useState, useEffect, useRef, useCallback } from 'react';
import Editor from '@monaco-editor/react';
import type { ArrayQuestion, TestResultItem } from '../lib/types';
import { fetchArrayQuestions, fetchQuestionDetail } from '../lib/leetcode';
import { LANGUAGE_MAP, runAllTestCases } from '../lib/judge0';
import {
  Play,
  Send,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Cpu,
  FileText,
  Shuffle,
  Trophy,
  RotateCcw,
  LogOut,
  ChevronUp,
  ChevronDown,
  Terminal,
  FlaskConical,
  Clock,
  Undo2,
} from 'lucide-react';
import { getSocket, type ArenaPlayer } from '../lib/socket';

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

interface ArenaCodingWorkspaceProps {
  roomId?: string;
  initialQuestionSlug?: string;
  opponent?: ArenaPlayer;
  opponentProgress?: { passed: number; total: number } | null;
  elapsedSeconds?: number;
  onProgressChange?: (progress: { passed: number; total: number } | null) => void;
  onRematch?: () => void;
  onExit?: () => void;
  onMatchComplete?: (winnerId: string) => void;
}

export const ArenaCodingWorkspace: React.FC<ArenaCodingWorkspaceProps> = ({
  roomId,
  initialQuestionSlug,
  opponent,
  opponentProgress,
  elapsedSeconds = 0,
  onProgressChange,
  onRematch,
  onExit,
  onMatchComplete,
}) => {
  const isSolo = !roomId || roomId === 'SOLO';
  const [currentQuestion, setCurrentQuestion] = useState<ArrayQuestion | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [selectedLang, setSelectedLang] = useState<string>('cpp');
  const [code, setCode] = useState<string>('');
  const [starterCode, setStarterCode] = useState<string>('');
  const [isExecuting, setIsExecuting] = useState<boolean>(false);
  const [testResults, setTestResults] = useState<TestResultItem[]>([]);
  const [selectedCaseIdx, setSelectedCaseIdx] = useState<number>(0);
  const [consoleView, setConsoleView] = useState<'cases' | 'raw'>('cases');
  const [consoleOutput, setConsoleOutput] = useState<string>('');
  const [leftTab, setLeftTab] = useState<'description' | 'cases'>('description');
  const [leftWidthPercent, setLeftWidthPercent] = useState<number>(45);
  const [isResizing, setIsResizing] = useState<boolean>(false);
  const [myProgress, setMyProgress] = useState<{ passed: number; total: number } | null>(null);
  const [matchWinner, setMatchWinner] = useState<{ socketId: string; username: string } | null>(null);
  const [consoleOpen, setConsoleOpen] = useState<boolean>(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const socket = getSocket();

  const getDraftKey = useCallback(
    (slug: string, lang: string) => `dsapvp_draft:${roomId || 'SOLO'}:${slug}:${lang}`,
    [roomId]
  );

  // Listen for match-ended event
  useEffect(() => {
    const handleMatchEnded = (data: { winner: { socketId: string; username: string } }) => {
      setMatchWinner(data.winner);
      if (onMatchComplete) {
        onMatchComplete(data.winner.socketId);
      }
    };

    socket.on('match-ended', handleMatchEnded);
    return () => {
      socket.off('match-ended', handleMatchEnded);
    };
  }, [socket, onMatchComplete]);

  const handleMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizing(true);
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing || !containerRef.current) return;
      const containerRect = containerRef.current.getBoundingClientRect();
      const newWidthPx = e.clientX - containerRect.left;
      const newPercent = (newWidthPx / containerRect.width) * 100;
      setLeftWidthPercent(Math.min(Math.max(newPercent, 25), 75));
    };

    const handleMouseUp = () => {
      if (isResizing) {
        setIsResizing(false);
      }
    };

    if (isResizing) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizing]);

  // Load question: either synchronized questionSlug or random
  useEffect(() => {
    async function loadQuestion() {
      setLoading(true);
      try {
        if (initialQuestionSlug) {
          const detail = await fetchQuestionDetail(initialQuestionSlug);
          setCurrentQuestion(detail);
        } else {
          const questions = await fetchArrayQuestions(20, true);
          if (questions.length > 0) {
            const randomIndex = Math.floor(Math.random() * questions.length);
            const detail = await fetchQuestionDetail(questions[randomIndex].titleSlug);
            setCurrentQuestion(detail);
          }
        }
      } catch (err) {
        console.error('Error loading problem:', err);
      } finally {
        setLoading(false);
      }
    }
    loadQuestion();
  }, [initialQuestionSlug]);

  const handleShuffleQuestions = async () => {
    setLoading(true);
    setTestResults([]);
    setSelectedCaseIdx(0);
    setMyProgress(null);
    onProgressChange?.(null);
    setConsoleOutput('');
    const questions = await fetchArrayQuestions(20, true);
    if (questions.length > 0) {
      const randomIndex = Math.floor(Math.random() * questions.length);
      const detail = await fetchQuestionDetail(questions[randomIndex].titleSlug);
      setCurrentQuestion(detail);
    }
    setLoading(false);
  };

  // Update editor code when question or selectedLang changes (restore draft if saved)
  useEffect(() => {
    if (!currentQuestion) return;
    const snippets = currentQuestion.codeSnippets || [];
    const matched = snippets.find((s) => {
      const slug = s.langSlug.toLowerCase();
      if (selectedLang === 'cpp') return slug.includes('cpp') || slug.includes('c++');
      if (selectedLang === 'python3' || selectedLang === 'python') return slug.includes('python');
      if (selectedLang === 'javascript' || selectedLang === 'js') return slug.includes('javascript') || slug.includes('js');
      if (selectedLang === 'java') return slug.includes('java');
      return slug === selectedLang;
    });

    let defaultCode = '';
    if (matched) {
      defaultCode = matched.code;
    } else if (selectedLang === 'python3') {
      defaultCode = `class Solution:\n    def solution(self, nums: List[int]) -> List[int]:\n        return []`;
    } else if (selectedLang === 'javascript') {
      defaultCode = `/**\n * @param {number[]} nums\n * @return {number[]}\n */\nvar solution = function(nums) {\n    return [];\n};`;
    } else {
      defaultCode = `#include <iostream>\n#include <vector>\nusing namespace std;\n\nclass Solution {\npublic:\n    vector<int> solution(vector<int>& nums) {\n        return {};\n    }\n};`;
    }

    setStarterCode(defaultCode);
    try {
      const saved = localStorage.getItem(getDraftKey(currentQuestion.titleSlug, selectedLang));
      setCode(saved !== null ? saved : defaultCode);
    } catch {
      setCode(defaultCode);
    }
  }, [currentQuestion, selectedLang, getDraftKey]);

  const handleCodeChange = (value: string | undefined) => {
    const nextCode = value || '';
    setCode(nextCode);
    if (currentQuestion) {
      try {
        localStorage.setItem(getDraftKey(currentQuestion.titleSlug, selectedLang), nextCode);
      } catch {
        // ignore storage quota errors
      }
    }
  };

  const handleResetCode = () => {
    setCode(starterCode);
    if (currentQuestion) {
      try {
        localStorage.removeItem(getDraftKey(currentQuestion.titleSlug, selectedLang));
      } catch {
        // ignore storage errors
      }
    }
  };

  // Run Test Cases & Submit
  const handleRunTests = useCallback(async (isSubmit = false) => {
    if (!currentQuestion || isExecuting || loading) return;
    setIsExecuting(true);
    setConsoleOpen(true);
    setConsoleView('cases');
    setSelectedCaseIdx(0);
    setConsoleOutput(isSubmit ? 'Submitting code against all judge test cases...\n' : 'Compiling & running sample test cases on Judge0...\n');

    const testCasesToRun =
      currentQuestion.testCases && currentQuestion.testCases.length > 0
        ? currentQuestion.testCases
        : (currentQuestion.exampleTestcases || []).map((input) => ({ input, expectedOutput: '' }));

    try {
      const results = await runAllTestCases(code, selectedLang, testCasesToRun);
      setTestResults(results);

      const allPassed = results.every((r) => r.passed);
      const passedCount = results.filter((r) => r.passed).length;
      const nextProgress = { passed: passedCount, total: results.length };
      setMyProgress(nextProgress);
      onProgressChange?.(nextProgress);

      // Emit live test progress to opponent
      if (!isSolo && roomId && socket.connected) {
        socket.emit('test-progress', {
          roomId,
          passed: passedCount,
          total: results.length,
        });
      }

      // If submit and all passed -> emit winner solution
      if (isSubmit && allPassed && !isSolo && roomId && socket.connected) {
        socket.emit('submit-solution', {
          roomId,
          allPassed: true,
        });
      }

      let summaryLog = `--- Judge0 Execution Summary ---\n`;
      summaryLog += `Total Test Cases: ${results.length}\n`;
      summaryLog += `Passed: ${passedCount}/${results.length}\n`;
      summaryLog += `Status: ${allPassed ? 'ACCEPTED (ALL PASSED) ✓' : 'WRONG ANSWER ✗'}\n\n`;

      results.forEach((r, idx) => {
        summaryLog += `[Test ${idx + 1}] ${r.passed ? '✓ PASSED' : '✗ FAILED'}\n`;
        summaryLog += `Input:    ${r.input}\n`;
        summaryLog += `Expected: ${r.expectedOutput}\n`;
        summaryLog += `Actual:   ${r.actualOutput || '(No stdout)'}\n`;
        if (r.error) summaryLog += `Error:    ${r.error}\n`;
        if (r.time) summaryLog += `Time:     ${r.time}s | Memory: ${r.memory} KB\n`;
        summaryLog += `-------------------------\n`;
      });

      setConsoleOutput(summaryLog);
    } catch (err: any) {
      setConsoleOutput(`Judge0 Execution Error: ${err.message}`);
      setConsoleView('raw');
    } finally {
      setIsExecuting(false);
    }
  }, [currentQuestion, isExecuting, loading, code, selectedLang, isSolo, roomId, socket, onProgressChange]);

  // Keyboard shortcuts: Ctrl/Cmd+Enter = Run, Ctrl/Cmd+Shift+Enter = Submit
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleRunTests(e.shiftKey);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRunTests]);

  const isMeWinner = matchWinner && matchWinner.socketId === socket.id;
  const activeResult = testResults[selectedCaseIdx] || testResults[0];
  const sampleTestCases =
    currentQuestion?.testCases && currentQuestion.testCases.length > 0
      ? currentQuestion.testCases
      : (currentQuestion?.exampleTestcases || []).map((input) => ({ input, expectedOutput: '' }));

  return (
    <div
      className="w-full flex-grow flex flex-col min-h-0 bg-[#080c10] text-[#e8edf2] overflow-hidden relative"
      style={{ fontFamily: 'var(--font-body)' }}
    >
      {/* Victory / Defeat Modal */}
      {matchWinner && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#080c10]/90 backdrop-blur-md p-6">
          <div
            className={`w-full max-w-lg p-8 rounded-2xl border-2 text-center shadow-2xl flex flex-col items-center relative overflow-hidden ${
              isMeWinner
                ? 'bg-[#0d1420] border-[#00ff88] shadow-[0_0_50px_rgba(0,255,136,0.28)]'
                : 'bg-[#0d1420] border-[#ff4757] shadow-[0_0_50px_rgba(255,71,87,0.28)]'
            }`}
          >
            <div
              className={`absolute top-0 inset-x-0 h-1 ${
                isMeWinner ? 'bg-[#00ff88]' : 'bg-[#ff4757]'
              }`}
            />
            <div
              className={`w-20 h-20 rounded-full flex items-center justify-center mb-5 border ${
                isMeWinner
                  ? 'bg-[#00ff88]/15 border-[#00ff88]/40 text-[#00ff88]'
                  : 'bg-[#ff4757]/15 border-[#ff4757]/40 text-[#ff4757]'
              }`}
            >
              <Trophy size={40} />
            </div>

            <h2
              className={`text-4xl font-bold tracking-wider uppercase mb-2 ${
                isMeWinner ? 'text-[#00ff88] text-glow-green' : 'text-[#ff4757]'
              }`}
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {isMeWinner ? 'Victory!' : 'Defeat'}
            </h2>

            <p className="text-base text-[#e8edf2] mb-5">
              {isMeWinner
                ? 'You solved all test cases first!'
                : `${matchWinner.username} completed all test cases first.`}
            </p>

            <div
              className="w-full grid grid-cols-2 gap-3 mb-6"
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              <div className="p-3 rounded-xl bg-[#080c10] border border-[#1a2535]">
                <p className="text-[10px] text-[#6b8299] uppercase tracking-widest mb-1">Rating</p>
                <p className={`text-lg font-bold ${isMeWinner ? 'text-[#00ff88]' : 'text-[#ff4757]'}`}>
                  {isMeWinner ? '+25 ELO' : '-15 ELO'}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#080c10] border border-[#1a2535]">
                <p className="text-[10px] text-[#6b8299] uppercase tracking-widest mb-1">Duration</p>
                <p className="text-lg font-bold text-[#e8edf2] flex items-center justify-center gap-1.5">
                  <Clock size={14} className="text-[#00d4ff]" />
                  {formatDuration(elapsedSeconds)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 w-full justify-center">
              {onRematch && (
                <button
                  onClick={onRematch}
                  className="flex-1 flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-bold text-sm uppercase tracking-wider bg-[#00ff88] text-[#080c10] hover:bg-[#00cc6a] transition-all glow-green cursor-pointer"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  <RotateCcw size={16} /> Rematch
                </button>
              )}
              {onExit && (
                <button
                  onClick={onExit}
                  className="flex-1 flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-bold text-sm uppercase tracking-wider bg-[#1a2535] hover:bg-[#2a384c] text-[#e8edf2] transition-all border border-[#2a384c] cursor-pointer"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  <LogOut size={16} /> Exit Arena
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Workspace Subheader & Battle HUD */}
      <div className="flex flex-wrap items-center justify-between px-4 md:px-6 py-2.5 bg-[#0d1420] border-b border-[#1a2535] gap-3 z-10 shrink-0">
        {/* Left: Problem info */}
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-2 h-2 rounded-full bg-[#00ff88] shrink-0" />
          <h2
            className="font-bold text-sm sm:text-base text-[#e8edf2] tracking-tight truncate"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {currentQuestion
              ? `${currentQuestion.frontendId ? currentQuestion.frontendId + '. ' : ''}${currentQuestion.title}`
              : 'Loading Challenge...'}
          </h2>
          {currentQuestion && (
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full uppercase tracking-wider shrink-0 ${
                currentQuestion.difficulty === 'Easy'
                  ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                  : currentQuestion.difficulty === 'Medium'
                    ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                    : 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
              }`}
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              {currentQuestion.difficulty}
            </span>
          )}

          {isSolo && (
            <button
              onClick={handleShuffleQuestions}
              disabled={loading || isExecuting}
              title="Shuffle Random Problem"
              className="flex items-center gap-1.5 px-2.5 py-1 bg-[#1a2535] hover:bg-[#2a384c] text-[#00ff88] text-[11px] font-semibold rounded-lg border border-[#2a384c] transition-all disabled:opacity-50 cursor-pointer shrink-0"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              <Shuffle size={12} className={loading ? 'animate-spin' : ''} />
              {loading ? 'Fetching...' : 'Shuffle'}
            </button>
          )}
        </div>

        {/* Center: Live Score Pill */}
        {opponent && (
          <div
            className="hidden sm:flex items-center gap-3 bg-[#080c10] px-3.5 py-1 rounded-full border border-[#1a2535] text-xs"
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            <div className="flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[#00ff88]" />
              <span className="text-[#00ff88] font-semibold">You</span>
              <span className="text-[#e8edf2] tabular-nums">
                {myProgress ? `${myProgress.passed}/${myProgress.total}` : '—'}
              </span>
            </div>

            <span className="text-[#2a384c]">|</span>

            <div className="flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[#00d4ff]" />
              <span className="text-[#00d4ff] font-semibold max-w-[90px] truncate">{opponent.username}</span>
              <span className="text-[#e8edf2] tabular-nums">
                {opponentProgress ? `${opponentProgress.passed}/${opponentProgress.total}` : '—'}
              </span>
            </div>
          </div>
        )}

        {/* Right: Language Selector & Actions */}
        <div className="flex items-center gap-2">
          <div
            className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[#080c10] border border-[#1a2535] hover:border-[#00ff88]/40 rounded-lg text-xs text-[#00ff88] transition-colors"
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            <Cpu size={13} className="text-[#00ff88]" />
            <select
              value={selectedLang}
              onChange={(e) => setSelectedLang(e.target.value)}
              className="bg-transparent text-[#e8edf2] font-medium text-xs focus:outline-none cursor-pointer"
            >
              <option value="cpp" className="bg-[#0d1420] text-[#e8edf2]">
                C++ (GCC 11.2)
              </option>
              <option value="python3" className="bg-[#0d1420] text-[#e8edf2]">
                Python (3.11)
              </option>
              <option value="javascript" className="bg-[#0d1420] text-[#e8edf2]">
                JavaScript (Node 18)
              </option>
            </select>
          </div>

          <button
            onClick={() => handleRunTests(false)}
            disabled={isExecuting || loading}
            title="Run sample tests (Ctrl + Enter)"
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-semibold text-xs uppercase tracking-wider bg-transparent border border-[#00ff88]/50 text-[#00ff88] hover:bg-[#00ff88]/10 transition-all disabled:opacity-50 cursor-pointer"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            <Play size={12} />
            {isExecuting ? 'Running...' : 'Run'}
          </button>

          <button
            onClick={() => handleRunTests(true)}
            disabled={isExecuting || loading}
            title="Submit solution (Ctrl + Shift + Enter)"
            className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg font-bold text-xs uppercase tracking-wider bg-[#00ff88] text-[#080c10] shadow-[0_0_12px_rgba(0,255,136,0.28)] hover:bg-[#00cc6a] transition-all disabled:opacity-50 cursor-pointer"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            <Send size={12} />
            Submit
          </button>
        </div>
      </div>

      {/* Main Workspace Split */}
      <div
        ref={containerRef}
        className={`flex-grow flex flex-col md:flex-row min-h-0 overflow-hidden ${isResizing ? 'select-none' : ''}`}
      >
        {/* Left Pane: Problem Description & Sample Cases */}
        <div
          style={{ width: `${leftWidthPercent}%` }}
          className="flex flex-col h-1/2 md:h-full min-h-0 bg-[#080c10] border-b md:border-b-0 md:border-r border-[#1a2535] shrink-0 max-md:!w-full"
        >
          {/* Tab Header */}
          <div className="flex items-center justify-between px-4 border-b border-[#1a2535] bg-[#0d1420] shrink-0">
            <div className="flex items-center gap-1">
              <button
                onClick={() => setLeftTab('description')}
                className={`flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold uppercase tracking-wider border-b-2 transition-colors cursor-pointer ${
                  leftTab === 'description'
                    ? 'text-[#00ff88] border-[#00ff88]'
                    : 'text-[#6b8299] border-transparent hover:text-[#e8edf2]'
                }`}
                style={{ fontFamily: 'var(--font-display)' }}
              >
                <FileText size={13} /> Description
              </button>
              <button
                onClick={() => setLeftTab('cases')}
                className={`flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold uppercase tracking-wider border-b-2 transition-colors cursor-pointer ${
                  leftTab === 'cases'
                    ? 'text-[#00d4ff] border-[#00d4ff]'
                    : 'text-[#6b8299] border-transparent hover:text-[#e8edf2]'
                }`}
                style={{ fontFamily: 'var(--font-display)' }}
              >
                <FlaskConical size={13} /> Test Cases
                {sampleTestCases.length > 0 && (
                  <span
                    className="text-[10px] px-1.5 py-0.2 rounded bg-[#1a2535] text-[#6b8299]"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    {sampleTestCases.length}
                  </span>
                )}
              </button>
            </div>

            {currentQuestion?.topicTags && (
              <div className="hidden lg:flex gap-1.5 overflow-hidden">
                {currentQuestion.topicTags.slice(0, 2).map((tag) => (
                  <span
                    key={tag.slug}
                    className="text-[10px] bg-[#1a2535] text-[#6b8299] px-2 py-0.5 rounded-full"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    {tag.name}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Left Pane Body */}
          <div className="p-5 md:p-6 overflow-y-auto min-h-0 flex-grow text-sm leading-relaxed">
            {loading ? (
              <div className="flex flex-col items-center justify-center h-full text-[#6b8299] gap-3">
                <RefreshCw size={22} className="animate-spin text-[#00ff88]" />
                <p className="text-xs" style={{ fontFamily: 'var(--font-mono)' }}>
                  Loading problem statement...
                </p>
              </div>
            ) : !currentQuestion ? (
              <p className="text-[#6b8299]">Failed to load problem.</p>
            ) : leftTab === 'description' ? (
              <div className="space-y-4">
                <h1
                  className="text-xl sm:text-2xl font-bold text-[#e8edf2] tracking-tight"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {currentQuestion.frontendId}. {currentQuestion.title}
                </h1>

                {currentQuestion.content ? (
                  <div
                    className="prose prose-invert max-w-none text-[#c9d6e2] leading-relaxed text-sm [&>p]:mb-3 [&>ul]:list-disc [&>ul]:pl-5 [&>ul]:mb-3 [&>pre]:bg-[#0d1420] [&>pre]:p-4 [&>pre]:rounded-xl [&>pre]:border [&>pre]:border-[#1a2535] [&>pre]:text-xs [&>pre]:my-3 [&>pre]:font-[var(--font-mono)] [&>pre]:overflow-x-auto [&_code]:bg-[#1a2535] [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:rounded [&_code]:text-[#00ff88] [&_code]:text-[13px] [&_code]:font-mono [&>pre_code]:bg-transparent [&>pre_code]:p-0 [&>pre_code]:text-[#e8edf2] [&_strong]:text-[#e8edf2]"
                    style={{ fontFamily: 'var(--font-body)' }}
                    dangerouslySetInnerHTML={{ __html: currentQuestion.content }}
                  />
                ) : (
                  <p className="text-[#6b8299]">No description available.</p>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {sampleTestCases.length === 0 ? (
                  <p className="text-[#6b8299] text-xs">No sample test cases available.</p>
                ) : (
                  sampleTestCases.map((tc, i) => (
                    <div
                      key={i}
                      className="rounded-xl bg-[#0d1420] border border-[#1a2535] p-4 space-y-2.5"
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className="text-xs font-semibold text-[#00d4ff] uppercase tracking-wider"
                          style={{ fontFamily: 'var(--font-display)' }}
                        >
                          Case {i + 1}
                        </span>
                        {testResults[i] && (
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                              testResults[i].passed
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : 'bg-rose-500/15 text-rose-400'
                            }`}
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            {testResults[i].passed ? 'PASSED' : 'FAILED'}
                          </span>
                        )}
                      </div>
                      <div>
                        <p
                          className="text-[10px] text-[#6b8299] uppercase tracking-widest mb-1"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          Input
                        </p>
                        <pre
                          className="p-2.5 rounded-lg bg-[#080c10] border border-[#1a2535] text-xs text-[#e8edf2] overflow-x-auto whitespace-pre-wrap"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          {tc.input}
                        </pre>
                      </div>
                      {tc.expectedOutput && (
                        <div>
                          <p
                            className="text-[10px] text-[#6b8299] uppercase tracking-widest mb-1"
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            Expected Output
                          </p>
                          <pre
                            className="p-2.5 rounded-lg bg-[#080c10] border border-[#1a2535] text-xs text-[#00ff88] overflow-x-auto whitespace-pre-wrap"
                            style={{ fontFamily: 'var(--font-mono)' }}
                          >
                            {tc.expectedOutput}
                          </pre>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>

        {/* Draggable Resizer Handle (desktop) */}
        <div
          onMouseDown={handleMouseDown}
          className={`hidden md:flex w-1.5 bg-[#0d1420] hover:bg-[#00ff88]/50 cursor-col-resize items-center justify-center transition-colors shrink-0 select-none ${
            isResizing ? 'bg-[#00ff88] shadow-[0_0_10px_#00ff88]' : ''
          }`}
          title="Drag left/right to resize panels"
        >
          <div className={`w-0.5 h-8 rounded-full transition-colors ${isResizing ? 'bg-[#080c10]' : 'bg-[#2a384c]'}`} />
        </div>

        {/* Right Pane: Code Editor + Bottom Execution Drawer */}
        <div
          style={{ width: `${100 - leftWidthPercent}%` }}
          className="flex flex-col h-1/2 md:h-full min-h-0 bg-[#05080c] shrink-0 min-w-0 relative max-md:!w-full"
        >
          {/* Editor Header */}
          <div className="px-4 py-2 bg-[#0d1420] border-b border-[#1a2535] flex items-center justify-between text-xs shrink-0">
            <div className="flex items-center gap-2">
              <span
                className="text-[#e8edf2] font-semibold uppercase tracking-wider text-[11px]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Code Editor
              </span>
              <span
                className="text-[10px] text-[#6b8299] px-2 py-0.5 rounded bg-[#080c10] border border-[#1a2535] uppercase"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                {selectedLang}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span
                className="hidden xl:inline text-[10px] text-[#455a70]"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                Ctrl+Enter Run · Ctrl+Shift+Enter Submit
              </span>
              <button
                onClick={handleResetCode}
                title="Reset to starter code"
                className="flex items-center gap-1 px-2 py-1 rounded-md text-[#6b8299] hover:text-[#e8edf2] hover:bg-[#1a2535] transition-colors cursor-pointer"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                <Undo2 size={12} />
                <span className="hidden sm:inline text-[11px]">Reset</span>
              </button>
              <button
                onClick={() => setConsoleOpen(!consoleOpen)}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#1a2535] text-[#00ff88] hover:bg-[#2a384c] transition-all cursor-pointer"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                <Terminal size={12} />
                <span className="text-[11px] font-semibold uppercase tracking-wider">Console</span>
                {consoleOpen ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
              </button>
            </div>
          </div>

          {/* Monaco Editor */}
          <div className="flex-grow min-h-0">
            <Editor
              height="100%"
              language={LANGUAGE_MAP[selectedLang as keyof typeof LANGUAGE_MAP]?.monaco || 'javascript'}
              theme="vs-dark"
              value={code}
              onChange={handleCodeChange}
              options={{
                fontSize: 14,
                fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
                minimap: { enabled: false },
                scrollBeyondLastLine: false,
                automaticLayout: true,
                tabSize: 2,
                padding: { top: 14, bottom: 14 },
              }}
            />
          </div>

          {/* Bottom Execution Console Drawer */}
          {consoleOpen && (
            <div className="h-60 border-t border-[#1a2535] bg-[#0a0f16] flex flex-col shrink-0 text-xs">
              <div className="px-4 py-2 bg-[#0d1420] border-b border-[#1a2535] flex items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <span
                    className="text-[#00ff88] font-semibold uppercase tracking-wider flex items-center gap-1.5 text-[11px]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    <Terminal size={13} /> Results
                  </span>
                  {testResults.length > 0 && (
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                        testResults.every((t) => t.passed)
                          ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                          : 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                      }`}
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      {testResults.filter((t) => t.passed).length}/{testResults.length} Passed
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex items-center bg-[#080c10] rounded-md p-0.5 border border-[#1a2535]">
                    <button
                      onClick={() => setConsoleView('cases')}
                      className={`px-2 py-0.5 rounded text-[10px] uppercase tracking-wider cursor-pointer transition-colors ${
                        consoleView === 'cases' ? 'bg-[#1a2535] text-[#e8edf2]' : 'text-[#6b8299]'
                      }`}
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      Cases
                    </button>
                    <button
                      onClick={() => setConsoleView('raw')}
                      className={`px-2 py-0.5 rounded text-[10px] uppercase tracking-wider cursor-pointer transition-colors ${
                        consoleView === 'raw' ? 'bg-[#1a2535] text-[#e8edf2]' : 'text-[#6b8299]'
                      }`}
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      Raw Log
                    </button>
                  </div>
                  <button
                    onClick={() => setConsoleOpen(false)}
                    className="text-[#6b8299] hover:text-[#e8edf2] transition-colors cursor-pointer"
                  >
                    <ChevronDown size={15} />
                  </button>
                </div>
              </div>

              <div className="flex-grow p-4 overflow-y-auto space-y-3" style={{ fontFamily: 'var(--font-mono)' }}>
                {isExecuting ? (
                  <div className="flex items-center gap-2.5 text-[#00ff88] h-full justify-center">
                    <RefreshCw size={15} className="animate-spin" />
                    <span className="text-xs">Executing code on Judge0...</span>
                  </div>
                ) : consoleView === 'cases' && testResults.length > 0 && activeResult ? (
                  <>
                    {/* Case selector tabs */}
                    <div className="flex flex-wrap items-center gap-2">
                      {testResults.map((tr, idx) => (
                        <button
                          key={tr.testCaseIndex}
                          onClick={() => setSelectedCaseIdx(idx)}
                          className={`px-3 py-1.5 rounded-lg border flex items-center gap-1.5 text-[11px] font-semibold transition-all cursor-pointer ${
                            idx === selectedCaseIdx
                              ? tr.passed
                                ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300'
                                : 'bg-rose-500/20 border-rose-500/60 text-rose-300'
                              : tr.passed
                                ? 'bg-[#0d1420] border-[#1a2535] text-emerald-400/80 hover:border-emerald-500/40'
                                : 'bg-[#0d1420] border-[#1a2535] text-rose-400/80 hover:border-rose-500/40'
                          }`}
                        >
                          {tr.passed ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                          Case {tr.testCaseIndex}
                        </button>
                      ))}

                      {(activeResult.time || activeResult.memory) && (
                        <span className="ml-auto text-[10px] text-[#6b8299]">
                          {activeResult.time ? `${activeResult.time}s` : ''}
                          {activeResult.time && activeResult.memory ? ' · ' : ''}
                          {activeResult.memory ? `${activeResult.memory} KB` : ''}
                        </span>
                      )}
                    </div>

                    {/* Active case details */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="sm:col-span-2 p-2.5 rounded-lg bg-[#080c10] border border-[#1a2535]">
                        <p className="text-[10px] text-[#6b8299] uppercase mb-1">Input</p>
                        <pre className="text-[#e8edf2] whitespace-pre-wrap break-all">{activeResult.input}</pre>
                      </div>
                      <div className="p-2.5 rounded-lg bg-[#080c10] border border-[#1a2535]">
                        <p className="text-[10px] text-[#6b8299] uppercase mb-1">Expected</p>
                        <pre className="text-[#00ff88] whitespace-pre-wrap break-all">
                          {activeResult.expectedOutput || '(none)'}
                        </pre>
                      </div>
                      <div className="p-2.5 rounded-lg bg-[#080c10] border border-[#1a2535]">
                        <p className="text-[10px] text-[#6b8299] uppercase mb-1">Actual</p>
                        <pre
                          className={`whitespace-pre-wrap break-all ${
                            activeResult.passed ? 'text-[#00ff88]' : 'text-[#ff4757]'
                          }`}
                        >
                          {activeResult.actualOutput || '(no stdout)'}
                        </pre>
                      </div>
                      {activeResult.error && (
                        <div className="sm:col-span-2 p-2.5 rounded-lg bg-rose-950/25 border border-rose-500/30">
                          <p className="text-[10px] text-rose-400 uppercase mb-1">Error</p>
                          <pre className="text-rose-300 whitespace-pre-wrap break-all">{activeResult.error}</pre>
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <pre className="p-3 bg-[#080c10] border border-[#1a2535] rounded-lg text-gray-300 text-xs overflow-x-auto whitespace-pre-wrap">
                    {consoleOutput || 'Run code or Submit to view execution results...'}
                  </pre>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
