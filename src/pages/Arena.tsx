import { useState, useEffect, useMemo, useRef } from "react";
import { useAuth } from "../context/AuthContext";
import { useParams, useNavigate } from "react-router-dom";
import { ArenaCodingWorkspace } from "../components/ArenaCodingWorkspace";
import {
  Swords,
  Copy,
  Check,
  Users,
  AlertTriangle,
  Link2,
  Clock,
  Shield,
  Zap,
  LogOut,
  X,
} from "lucide-react";
import { getSocket, connectSocket, disconnectSocket, type ArenaPlayer, type ArenaState } from "../lib/socket";

const ARENA_CODE_REGEX = /^ARENA-[A-Z0-9]{4,6}$/;

function formatElapsed(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function Arena() {
  const { user, userData, loading } = useAuth();
  const { code } = useParams();
  const navigate = useNavigate();

  const roomCode = useMemo(() => (code || "SOLO").trim().toUpperCase(), [code]);
  const isSolo = roomCode === "SOLO";
  const isValidRoomCode = isSolo || ARENA_CODE_REGEX.test(roomCode);
  const isAuthenticated = Boolean(user);

  const [connected, setConnected] = useState(false);
  const [arenaState, setArenaState] = useState<ArenaState | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [matchStarted, setMatchStarted] = useState(false);
  const [matchStartTime, setMatchStartTime] = useState<number | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [activeQuestionSlug, setActiveQuestionSlug] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [myProgress, setMyProgress] = useState<{ passed: number; total: number } | null>(null);
  const [opponentProgress, setOpponentProgress] = useState<{ passed: number; total: number } | null>(null);
  const [confirmExit, setConfirmExit] = useState(false);

  const socket = getSocket();

  // Keep latest user metadata without triggering socket rejoin on profile updates
  const userInfoRef = useRef({ user, userData });
  useEffect(() => {
    userInfoRef.current = { user, userData };
  }, [user, userData]);

  // Guard: require sign-in and valid arena code before entering arena
  useEffect(() => {
    if (loading) return;
    if (!user) {
      navigate("/", { replace: true, state: { notification: "Sign in to go to arena page" } });
      return;
    }
    if (!isValidRoomCode) {
      navigate("/", { replace: true, state: { notification: "Please enter a valid arena code (e.g. ARENA-7X4K)" } });
    }
  }, [loading, user, isValidRoomCode, navigate]);

  // Live match timer
  useEffect(() => {
    if (!matchStarted) {
      setElapsedSeconds(0);
      return;
    }
    const start = matchStartTime || Date.now();
    const update = () => setElapsedSeconds(Math.max(0, Math.floor((Date.now() - start) / 1000)));
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [matchStarted, matchStartTime]);

  // Socket setup & room lifecycle
  useEffect(() => {
    if (loading || !isAuthenticated || !isValidRoomCode) return;

    if (isSolo) {
      setConnected(true);
      return;
    }

    const s = connectSocket();

    const onConnect = () => {
      setConnected(true);
      setErrorMessage(null);
      const { user: currentUser, userData: currentUserData } = userInfoRef.current;
      s.emit("join-arena", {
        roomId: roomCode,
        user: {
          uid: currentUser?.uid || null,
          username: currentUserData?.username || currentUser?.displayName || `Player_${s.id?.slice(0, 4) || "Guest"}`,
          photoURL: currentUserData?.photoURL || currentUser?.photoURL || "/src/images/robot.png",
          rating: currentUserData?.rating || 1200,
        },
      });
    };

    const onDisconnect = () => {
      setConnected(false);
    };

    const onArenaState = (state: ArenaState) => {
      setArenaState(state);
      if (state.status === "in-progress" && state.questionSlug) {
        setActiveQuestionSlug(state.questionSlug);
        setMatchStartTime(state.startTime || Date.now());
        setMatchStarted(true);
      }
    };

    const onCountdownStart = ({ countdown: count, questionSlug }: { countdown: number; questionSlug: string }) => {
      setActiveQuestionSlug(questionSlug);
      setCountdown(count);
    };

    const onCountdownTick = ({ countdown: count }: { countdown: number }) => {
      setCountdown(count);
      if (count === 0) {
        setTimeout(() => {
          setCountdown(null);
          setMatchStartTime(Date.now());
          setMatchStarted(true);
        }, 500);
      }
    };

    const onMatchStarted = ({ questionSlug, startTime }: { questionSlug: string; startTime?: number }) => {
      setActiveQuestionSlug(questionSlug);
      setCountdown(null);
      setMatchStartTime(startTime || Date.now());
      setMatchStarted(true);
    };

    const onOpponentProgress = (data: { passed: number; total: number }) => {
      setOpponentProgress(data);
    };

    const onArenaError = (err: { message: string }) => {
      setErrorMessage(err.message);
    };

    const onOpponentLeft = ({ username }: { username: string }) => {
      setErrorMessage(`${username} has left the arena room.`);
      setOpponentProgress(null);
    };

    const onRematchStarted = () => {
      setMatchStarted(false);
      setMatchStartTime(null);
      setCountdown(null);
      setMyProgress(null);
      setOpponentProgress(null);
      setConfirmExit(false);
    };

    if (s.connected) {
      onConnect();
    } else {
      s.on("connect", onConnect);
    }

    s.on("disconnect", onDisconnect);
    s.on("arena-state", onArenaState);
    s.on("countdown-start", onCountdownStart);
    s.on("countdown-tick", onCountdownTick);
    s.on("match-started", onMatchStarted);
    s.on("opponent-progress", onOpponentProgress);
    s.on("arena-error", onArenaError);
    s.on("opponent-left", onOpponentLeft);
    s.on("rematch-started", onRematchStarted);

    return () => {
      s.off("connect", onConnect);
      s.off("disconnect", onDisconnect);
      s.off("arena-state", onArenaState);
      s.off("countdown-start", onCountdownStart);
      s.off("countdown-tick", onCountdownTick);
      s.off("match-started", onMatchStarted);
      s.off("opponent-progress", onOpponentProgress);
      s.off("arena-error", onArenaError);
      s.off("opponent-left", onOpponentLeft);
      s.off("rematch-started", onRematchStarted);

      s.emit("leave-arena", { roomId: roomCode });
    };
  }, [roomCode, isSolo, isValidRoomCode, loading, isAuthenticated]);

  // Identify players from room state
  const myPlayer: ArenaPlayer | undefined = arenaState?.players.find(
    (p) => p.socketId === socket.id || (user?.uid && p.uid === user.uid)
  );

  const opponentPlayer: ArenaPlayer | undefined = arenaState?.players.find(
    (p) => p.socketId !== socket.id && (!user?.uid || p.uid !== user.uid)
  );

  const readyCount = (myPlayer?.isReady ? 1 : 0) + (opponentPlayer?.isReady ? 1 : 0);

  const handleToggleReady = () => {
    if (isSolo) {
      setMatchStartTime(Date.now());
      setMatchStarted(true);
      return;
    }
    socket.emit("toggle-ready", { roomId: roomCode });
  };

  const handleCopyCode = () => {
    navigator.clipboard.writeText(roomCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleCopyInviteLink = () => {
    navigator.clipboard.writeText(window.location.href);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleLeaveArena = () => {
    disconnectSocket();
    navigate("/");
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#080c10] grid-bg flex flex-col items-center justify-center gap-3">
        <div className="w-8 h-8 rounded-full border-2 border-[#00ff88]/20 border-t-[#00ff88] animate-spin" />
        <p className="text-[#6b8299] text-sm" style={{ fontFamily: "var(--font-body)" }}>
          Entering arena...
        </p>
      </div>
    );
  }

  if (!user || !isValidRoomCode) {
    return null;
  }

  const myDisplayName = myPlayer?.username || userData?.username || user?.displayName || "You";
  const myRating = myPlayer?.rating || userData?.rating || 1200;
  const myAvatar = myPlayer?.photoURL || userData?.photoURL || user?.photoURL || "/src/images/robot.png";
  const myPct = myProgress && myProgress.total > 0 ? Math.round((myProgress.passed / myProgress.total) * 100) : 0;
  const oppPct =
    opponentProgress && opponentProgress.total > 0
      ? Math.round((opponentProgress.passed / opponentProgress.total) * 100)
      : 0;

  // Shared Lobby Status Copy
  const lobbyStatusText = isSolo
    ? "Solo practice session — click Ready when you want to launch the problem."
    : !opponentPlayer
      ? "Share your arena code or invite link. Match starts once both players ready up."
      : readyCount === 2
        ? "Both duelists locked in — launching countdown!"
        : myPlayer?.isReady
          ? `Waiting for ${opponentPlayer.username} to ready up...`
          : opponentPlayer.isReady
            ? `${opponentPlayer.username} is ready! Lock in to start the duel.`
            : "Both duelists are in the room. Ready up when set!";

  if (matchStarted) {
    return (
      <div
        className="h-screen w-screen bg-[#080c10] text-[#e8edf2] flex flex-col overflow-hidden"
        style={{ fontFamily: "var(--font-body)" }}
      >
        {/* Competitive Match Header */}
        <header className="h-14 px-4 md:px-6 border-b border-[#1a2535] flex items-center justify-between bg-[#080c10]/95 backdrop-blur-md z-30 shrink-0 gap-3">
          {/* Left: Brand + Live Pill + Room */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex items-center gap-2 shrink-0">
              <div className="w-8 h-8 rounded bg-[#00ff88] flex items-center justify-center">
                <span className="text-[#080c10] font-bold text-xs" style={{ fontFamily: "var(--font-mono)" }}>
                  {"{}"}
                </span>
              </div>
              <span
                className="text-base font-bold tracking-widest uppercase text-[#e8edf2] hidden sm:inline"
                style={{ fontFamily: "var(--font-display)" }}
              >
                DSA<span className="text-[#00ff88] text-glow-green">PvP</span>
              </span>
            </div>

            <div
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#ff4757]/10 border border-[#ff4757]/30 text-[#ff4757] text-[10px] font-semibold tracking-widest uppercase shrink-0"
              style={{ fontFamily: "var(--font-mono)" }}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#ff4757] animate-ping" />
              {isSolo ? "Solo" : "Live 1v1"}
            </div>

            <div
              className="hidden xl:flex items-center gap-1.5 bg-[#0d1420] border border-[#1a2535] rounded-md px-2.5 py-1 text-[11px]"
              style={{ fontFamily: "var(--font-mono)" }}
            >
              <span className="text-[#6b8299]">ROOM</span>
              <span className="text-[#e8edf2] font-semibold">{roomCode}</span>
              <button
                onClick={handleCopyCode}
                title="Copy Room Code"
                className="text-[#6b8299] hover:text-[#00ff88] transition-colors ml-0.5 cursor-pointer"
              >
                {copiedCode ? <Check size={12} className="text-[#00ff88]" /> : <Copy size={12} />}
              </button>
            </div>
          </div>

          {/* Center: Head-to-head Tug-of-War HUD + Match Timer */}
          <div className="flex items-center gap-3 md:gap-4 min-w-0">
            {!isSolo && (
              <div className="hidden lg:flex items-center gap-2.5 w-44">
                <span
                  className="text-xs font-semibold text-[#00ff88] truncate max-w-[76px]"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  {myDisplayName}
                </span>
                <div className="flex-1 h-1.5 rounded-full bg-[#1a2535] overflow-hidden flex justify-end">
                  <div
                    className="h-full bg-[#00ff88] transition-all duration-500 rounded-full shadow-[0_0_8px_#00ff88]"
                    style={{ width: `${myPct}%` }}
                  />
                </div>
              </div>
            )}

            <div
              className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0d1420] border border-[#1a2535] text-xs font-semibold text-[#e8edf2] tabular-nums shrink-0"
              style={{ fontFamily: "var(--font-mono)" }}
              title="Match elapsed time"
            >
              <Clock size={12} className="text-[#00ff88]" />
              {formatElapsed(elapsedSeconds)}
            </div>

            {!isSolo && (
              <div className="hidden lg:flex items-center gap-2.5 w-44">
                <div className="flex-1 h-1.5 rounded-full bg-[#1a2535] overflow-hidden">
                  <div
                    className="h-full bg-[#00d4ff] transition-all duration-500 rounded-full shadow-[0_0_8px_#00d4ff]"
                    style={{ width: `${oppPct}%` }}
                  />
                </div>
                <span
                  className="text-xs font-semibold text-[#00d4ff] truncate max-w-[76px]"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  {opponentPlayer ? opponentPlayer.username : "Waiting..."}
                </span>
              </div>
            )}
          </div>

          {/* Right: Exit Arena (with inline confirmation in PvP) */}
          <div className="flex items-center gap-2 shrink-0">
            {confirmExit ? (
              <div className="flex items-center gap-1.5 bg-[#1a0d10] border border-[#ff4757]/50 rounded-lg px-2 py-1">
                <span className="text-[11px] text-[#ff4757] hidden sm:inline px-1">Forfeit & leave?</span>
                <button
                  onClick={handleLeaveArena}
                  className="px-2.5 py-1 bg-[#ff4757] text-white rounded text-[11px] font-bold hover:brightness-110 transition-all cursor-pointer"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  Leave
                </button>
                <button
                  onClick={() => setConfirmExit(false)}
                  aria-label="Cancel exit"
                  className="p-1 text-[#6b8299] hover:text-[#e8edf2] cursor-pointer"
                >
                  <X size={13} />
                </button>
              </div>
            ) : (
              <button
                onClick={() => (isSolo ? handleLeaveArena() : setConfirmExit(true))}
                className="flex items-center gap-1.5 px-3 py-1.5 border border-[#ff475744] bg-[#ff47570d] text-[#ff4757] rounded-lg text-xs font-semibold tracking-wider uppercase hover:bg-[#ff475722] hover:border-[#ff4757] transition-all cursor-pointer"
                style={{ fontFamily: "var(--font-display)" }}
              >
                <LogOut size={13} />
                <span className="hidden sm:inline">Exit</span>
              </button>
            )}
          </div>
        </header>

        {/* Live Match Alert Banner (visible if opponent disconnects mid-match) */}
        {errorMessage && (
          <div className="px-4 md:px-6 py-2 bg-amber-500/10 border-b border-amber-500/30 text-amber-300 flex items-center justify-between text-xs shrink-0">
            <div className="flex items-center gap-2">
              <AlertTriangle size={14} className="shrink-0" />
              <span>{errorMessage}</span>
            </div>
            <button
              onClick={() => setErrorMessage(null)}
              className="text-xs hover:text-white underline cursor-pointer"
              style={{ fontFamily: "var(--font-mono)" }}
            >
              Dismiss
            </button>
          </div>
        )}

        <ArenaCodingWorkspace
          roomId={roomCode}
          initialQuestionSlug={activeQuestionSlug || undefined}
          opponent={opponentPlayer}
          opponentProgress={opponentProgress}
          elapsedSeconds={elapsedSeconds}
          onProgressChange={setMyProgress}
          onRematch={() => socket.emit("rematch-request", { roomId: roomCode })}
          onExit={handleLeaveArena}
        />
      </div>
    );
  }

  return (
    <div
      className="min-h-screen bg-[#080c10] grid-bg text-[#e8edf2] flex flex-col relative overflow-hidden"
      style={{ fontFamily: "var(--font-body)" }}
    >
      {/* Ambient glow orbs matching Landing */}
      <div className="absolute top-1/4 -left-24 w-96 h-96 bg-[#00ff88]/6 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-1/4 -right-24 w-96 h-96 bg-[#00d4ff]/6 rounded-full blur-3xl pointer-events-none" />

      {/* Subtle scan-line effect matching Landing */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden opacity-15" aria-hidden="true">
        <div
          className="w-full h-px bg-gradient-to-r from-transparent via-[#00ff88] to-transparent"
          style={{ animation: "scan-line 8s linear infinite" }}
        />
      </div>

      {/* Matching Glassmorphic Navbar */}
      <header className="sticky top-0 z-30 border-b border-[#1a2535] bg-[#080c10]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded bg-[#00ff88] flex items-center justify-center">
              <span className="text-[#080c10] font-bold text-xs" style={{ fontFamily: "var(--font-mono)" }}>
                {"{}"}
              </span>
            </div>
            <span
              className="text-lg sm:text-xl font-bold tracking-widest uppercase text-[#e8edf2] flicker"
              style={{ fontFamily: "var(--font-display)" }}
            >
              DSA<span className="text-[#00ff88] text-glow-green">PvP</span>
            </span>
          </div>

          <div
            className="flex items-center gap-2.5 bg-[#0d1420] border border-[#1a2535] rounded-full px-3.5 py-1.5 text-xs"
            style={{ fontFamily: "var(--font-mono)" }}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                connected ? "bg-[#00ff88] shadow-[0_0_8px_#00ff88]" : "bg-amber-400 animate-pulse"
              }`}
            />
            <span className="text-[#6b8299] hidden sm:inline">ROOM</span>
            <span className="text-[#e8edf2] font-semibold tracking-wider">{roomCode}</span>
            <button
              onClick={handleCopyCode}
              title="Copy Room Code"
              className="text-[#6b8299] hover:text-[#00ff88] transition-colors ml-0.5 cursor-pointer"
            >
              {copiedCode ? <Check size={13} className="text-[#00ff88]" /> : <Copy size={13} />}
            </button>
          </div>

          <button
            onClick={handleLeaveArena}
            className="flex items-center gap-2 px-4 py-2 border border-[#1a2535] rounded-lg text-[#6b8299] hover:text-[#ff4757] hover:border-[#ff475744] transition-all text-xs font-semibold uppercase tracking-wider cursor-pointer"
            style={{ fontFamily: "var(--font-display)" }}
          >
            <LogOut size={14} />
            <span className="hidden sm:inline">Leave</span>
          </button>
        </div>
      </header>

      {/* Error / Notification Banner */}
      {errorMessage && (
        <div className="max-w-5xl w-full mx-auto px-6 mt-5 z-20">
          <div className="p-3.5 bg-amber-500/10 border border-amber-500/30 text-amber-300 rounded-xl flex items-center justify-between text-sm backdrop-blur-sm">
            <div className="flex items-center gap-2.5">
              <AlertTriangle size={16} className="shrink-0" />
              <span>{errorMessage}</span>
            </div>
            <button
              onClick={() => setErrorMessage(null)}
              className="text-xs hover:text-white underline cursor-pointer shrink-0 ml-4"
              style={{ fontFamily: "var(--font-mono)" }}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Lobby Content */}
      <main className="flex-grow flex flex-col items-center justify-center px-6 py-10 relative z-10">
        {/* Dramatic Countdown Overlay */}
        {countdown !== null && (
          <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#080c10]/95 backdrop-blur-lg p-6">
            <div className="flex items-center gap-4 mb-6 text-sm sm:text-base" style={{ fontFamily: "var(--font-display)" }}>
              <span className="text-[#00ff88] font-bold">{myDisplayName}</span>
              <span className="text-[#6b8299] font-bold italic">VS</span>
              <span className="text-[#00d4ff] font-bold">{opponentPlayer?.username || "Opponent"}</span>
            </div>

            <p
              className="text-xs text-[#6b8299] mb-4 uppercase tracking-[0.25em]"
              style={{ fontFamily: "var(--font-mono)" }}
            >
              Match Starting In
            </p>

            <div className="relative flex items-center justify-center w-48 h-48 mb-6">
              <div className="absolute inset-0 rounded-full border-2 border-[#00ff88]/25 animate-ping" />
              <div className="absolute inset-3 rounded-full border border-[#00ff88]/40 bg-[#00ff88]/5" />
              <div
                className="relative font-bold leading-none transition-transform duration-300 scale-110"
                style={{
                  fontFamily: "var(--font-display)",
                  fontSize: countdown > 0 ? "6rem" : "3.5rem",
                  color: "#00ff88",
                  textShadow: "0 0 36px rgba(0,255,136,0.7)",
                }}
              >
                {countdown > 0 ? countdown : "FIGHT!"}
              </div>
            </div>

            <p className="text-[#6b8299] text-sm" style={{ fontFamily: "var(--font-body)" }}>
              Synchronizing algorithm challenge...
            </p>
          </div>
        )}

        {/* Lobby Heading & Match Mode Badge */}
        <div className="text-center mb-10">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full border border-[#00ff8830] bg-[#00ff8808] mb-5">
            <Swords size={13} className="text-[#00ff88]" />
            <span
              className="text-[11px] text-[#00ff88] tracking-widest uppercase"
              style={{ fontFamily: "var(--font-mono)" }}
            >
              {isSolo ? "Solo Practice Lobby" : "1v1 Battle Lobby"}
            </span>
          </div>

          <h1
            className="text-3xl sm:text-5xl font-bold tracking-tight text-[#e8edf2] mb-2"
            style={{ fontFamily: "var(--font-display)" }}
          >
            {isSolo ? "Warm Up Your " : "Prepare for "}
            <span className="text-[#00ff88] text-glow-green">{isSolo ? "Skills" : "Battle"}</span>
          </h1>

          <p className="text-[#6b8299] text-sm sm:text-base max-w-lg mx-auto">
            {lobbyStatusText}
          </p>
        </div>

        {/* Duel Arena Cards */}
        <div className="w-full max-w-5xl grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-14 relative items-stretch">
          {/* Player 1 (You) */}
          <div
            className={`card-arena rounded-2xl p-8 flex flex-col items-center relative overflow-hidden transition-all duration-300 ${
              myPlayer?.isReady
                ? "!border-[#00ff88] shadow-[0_0_32px_rgba(0,255,136,0.16)]"
                : ""
            }`}
          >
            {/* Top accent bar */}
            <div
              className={`absolute top-0 inset-x-0 h-1 transition-all duration-300 ${
                myPlayer?.isReady ? "bg-[#00ff88] shadow-[0_0_12px_#00ff88]" : "bg-[#00ff88]/25"
              }`}
            />

            {/* Status row */}
            <div className="w-full flex items-center justify-between mb-6">
              <span
                className="text-[10px] bg-[#00ff88]/15 text-[#00ff88] border border-[#00ff88]/30 px-2.5 py-1 rounded-full font-semibold tracking-widest uppercase"
                style={{ fontFamily: "var(--font-mono)" }}
              >
                You
              </span>
              <span
                className={`text-[10px] px-2.5 py-1 rounded-full font-semibold tracking-widest uppercase border ${
                  myPlayer?.isReady
                    ? "bg-[#00ff88]/20 text-[#00ff88] border-[#00ff88]/50"
                    : "bg-[#1a2535]/60 text-[#6b8299] border-[#1a2535]"
                }`}
                style={{ fontFamily: "var(--font-mono)" }}
              >
                {myPlayer?.isReady ? "● Ready" : "○ Not Ready"}
              </span>
            </div>

            {/* Avatar */}
            <div className="relative mb-5">
              <div
                className={`w-28 h-28 rounded-full overflow-hidden border-2 p-1 transition-all duration-300 ${
                  myPlayer?.isReady
                    ? "border-[#00ff88] shadow-[0_0_24px_rgba(0,255,136,0.3)]"
                    : "border-[#1a2535]"
                }`}
              >
                <img
                  src={myAvatar}
                  alt={myDisplayName}
                  className="w-full h-full object-cover rounded-full bg-[#1a2535]"
                />
              </div>
              {myPlayer?.isReady && (
                <div className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-[#00ff88] text-[#080c10] flex items-center justify-center shadow-lg border-2 border-[#0d1420]">
                  <Check size={16} strokeWidth={3} />
                </div>
              )}
            </div>

            <h2
              className="text-2xl font-bold text-[#e8edf2] mb-2 truncate max-w-full"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {myDisplayName}
            </h2>

            <div
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#080c10] border border-[#1a2535] text-xs text-[#6b8299] mb-8"
              style={{ fontFamily: "var(--font-mono)" }}
            >
              <Zap size={12} className="text-[#00ff88]" />
              <span className="text-[#e8edf2] font-semibold">{myRating}</span>
              <span>ELO</span>
            </div>

            <button
              onClick={handleToggleReady}
              className={`mt-auto w-full py-3.5 px-6 rounded-xl font-bold text-sm tracking-widest uppercase transition-all duration-200 flex items-center justify-center gap-2 cursor-pointer ${
                myPlayer?.isReady
                  ? "bg-[#00ff88] text-[#080c10] glow-green hover:bg-[#00cc6a]"
                  : "bg-[#00ff88]/10 border-2 border-[#00ff88]/70 text-[#00ff88] hover:bg-[#00ff88] hover:text-[#080c10]"
              }`}
              style={{ fontFamily: "var(--font-display)" }}
            >
              {myPlayer?.isReady ? (
                <>
                  <Check size={16} strokeWidth={3} /> Ready — Click to Unready
                </>
              ) : isSolo ? (
                <>
                  <Swords size={16} /> Start Solo Practice →
                </>
              ) : (
                <>
                  <Shield size={16} /> Lock In Ready
                </>
              )}
            </button>
          </div>

          {/* Center VS Emblem */}
          <div className="hidden md:flex flex-col items-center justify-center absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-20 pointer-events-none gap-2">
            <div
              className={`w-16 h-16 rounded-full bg-[#080c10] border-2 flex items-center justify-center font-bold text-xl italic transition-all duration-300 ${
                readyCount === 2
                  ? "border-[#00ff88] text-[#00ff88] shadow-[0_0_24px_rgba(0,255,136,0.45)]"
                  : opponentPlayer
                    ? "border-[#00d4ff]/50 text-[#e8edf2] shadow-[0_0_20px_rgba(0,212,255,0.15)]"
                    : "border-[#1a2535] text-[#6b8299]"
              }`}
              style={{ fontFamily: "var(--font-display)" }}
            >
              VS
            </div>
            {!isSolo && (
              <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#080c10] border border-[#1a2535]">
                <span
                  className={`w-2 h-2 rounded-full transition-colors ${
                    myPlayer?.isReady ? "bg-[#00ff88] shadow-[0_0_6px_#00ff88]" : "bg-[#2a384c]"
                  }`}
                />
                <span
                  className={`w-2 h-2 rounded-full transition-colors ${
                    opponentPlayer?.isReady ? "bg-[#00d4ff] shadow-[0_0_6px_#00d4ff]" : "bg-[#2a384c]"
                  }`}
                />
              </div>
            )}
          </div>

          {/* Player 2 (Opponent or Waiting State) */}
          {opponentPlayer ? (
            <div
              className={`card-arena rounded-2xl p-8 flex flex-col items-center relative overflow-hidden transition-all duration-300 ${
                opponentPlayer.isReady
                  ? "!border-[#00d4ff] shadow-[0_0_32px_rgba(0,212,255,0.18)]"
                  : ""
              }`}
            >
              {/* Top accent bar */}
              <div
                className={`absolute top-0 inset-x-0 h-1 transition-all duration-300 ${
                  opponentPlayer.isReady ? "bg-[#00d4ff] shadow-[0_0_12px_#00d4ff]" : "bg-[#00d4ff]/25"
                }`}
              />

              {/* Status row */}
              <div className="w-full flex items-center justify-between mb-6">
                <span
                  className="text-[10px] bg-[#00d4ff]/15 text-[#00d4ff] border border-[#00d4ff]/30 px-2.5 py-1 rounded-full font-semibold tracking-widest uppercase"
                  style={{ fontFamily: "var(--font-mono)" }}
                >
                  Opponent
                </span>
                <span
                  className={`text-[10px] px-2.5 py-1 rounded-full font-semibold tracking-widest uppercase border ${
                    opponentPlayer.isReady
                      ? "bg-[#00d4ff]/20 text-[#00d4ff] border-[#00d4ff]/50"
                      : "bg-[#1a2535]/60 text-[#6b8299] border-[#1a2535]"
                  }`}
                  style={{ fontFamily: "var(--font-mono)" }}
                >
                  {opponentPlayer.isReady ? "● Ready" : "○ Preparing"}
                </span>
              </div>

              {/* Avatar */}
              <div className="relative mb-5">
                <div
                  className={`w-28 h-28 rounded-full overflow-hidden border-2 p-1 transition-all duration-300 ${
                    opponentPlayer.isReady
                      ? "border-[#00d4ff] shadow-[0_0_24px_rgba(0,212,255,0.3)]"
                      : "border-[#1a2535]"
                  }`}
                >
                  <img
                    src={opponentPlayer.photoURL || "/src/images/robot.png"}
                    alt={opponentPlayer.username}
                    className="w-full h-full object-cover rounded-full bg-[#1a2535]"
                  />
                </div>
                {opponentPlayer.isReady && (
                  <div className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-[#00d4ff] text-[#080c10] flex items-center justify-center shadow-lg border-2 border-[#0d1420]">
                    <Check size={16} strokeWidth={3} />
                  </div>
                )}
              </div>

              <h2
                className="text-2xl font-bold text-[#e8edf2] mb-2 truncate max-w-full"
                style={{ fontFamily: "var(--font-display)" }}
              >
                {opponentPlayer.username}
              </h2>

              <div
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#080c10] border border-[#1a2535] text-xs text-[#6b8299] mb-8"
                style={{ fontFamily: "var(--font-mono)" }}
              >
                <Zap size={12} className="text-[#00d4ff]" />
                <span className="text-[#e8edf2] font-semibold">{opponentPlayer.rating}</span>
                <span>ELO</span>
              </div>

              <div
                className={`mt-auto w-full py-3.5 px-6 rounded-xl font-bold text-xs tracking-widest uppercase text-center border transition-all ${
                  opponentPlayer.isReady
                    ? "bg-[#00d4ff]/15 border-[#00d4ff]/60 text-[#00d4ff]"
                    : "bg-[#080c10] border-[#1a2535] text-[#6b8299]"
                }`}
                style={{ fontFamily: "var(--font-mono)" }}
              >
                {opponentPlayer.isReady ? "✓ Challenger Locked In" : "Waiting for Challenger..."}
              </div>
            </div>
          ) : (
            /* Awaiting Challenger Card */
            <div className="rounded-2xl border-2 border-dashed border-[#1a2535] bg-[#0d1420]/60 backdrop-blur-sm p-8 flex flex-col items-center justify-center text-center relative overflow-hidden">
              <div className="relative flex items-center justify-center w-24 h-24 mb-6">
                <div className="absolute inset-0 rounded-full border border-[#00d4ff]/20 animate-ping" />
                <div className="w-20 h-20 rounded-full border border-dashed border-[#00d4ff]/40 bg-[#00d4ff]/5 flex items-center justify-center text-[#00d4ff]">
                  <Users size={30} />
                </div>
              </div>

              <h2
                className="text-2xl font-bold text-[#e8edf2] mb-2"
                style={{ fontFamily: "var(--font-display)" }}
              >
                {isSolo ? "Solo Arena" : "Awaiting Challenger"}
              </h2>
              <p className="text-[#6b8299] text-sm max-w-xs mb-6 leading-relaxed">
                {isSolo
                  ? "No opponent needed in practice mode. Solve at your own pace and test your speed."
                  : "Send this room code or invite link to a friend to start a live head-to-head DSA duel."}
              </p>

              {!isSolo && (
                <>
                  <div className="w-full max-w-sm p-3.5 rounded-xl bg-[#080c10] border border-[#1a2535] mb-4">
                    <p
                      className="text-[10px] text-[#6b8299] uppercase tracking-widest mb-1"
                      style={{ fontFamily: "var(--font-mono)" }}
                    >
                      Shareable Room Code
                    </p>
                    <p
                      className="text-2xl font-bold text-[#00d4ff] text-glow-blue tracking-[0.15em]"
                      style={{ fontFamily: "var(--font-mono)" }}
                    >
                      {roomCode}
                    </p>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2.5 w-full max-w-sm">
                    <button
                      onClick={handleCopyCode}
                      className="flex-1 py-2.5 px-4 bg-[#1a2535]/80 hover:bg-[#1e2d40] border border-[#2a384c] hover:border-[#00ff88]/50 text-xs font-semibold text-[#00ff88] rounded-lg transition-all flex items-center justify-center gap-2 cursor-pointer"
                      style={{ fontFamily: "var(--font-display)" }}
                    >
                      {copiedCode ? <Check size={14} /> : <Copy size={14} />}
                      {copiedCode ? "Code Copied!" : "Copy Code"}
                    </button>
                    <button
                      onClick={handleCopyInviteLink}
                      className="flex-1 py-2.5 px-4 bg-[#00d4ff]/10 hover:bg-[#00d4ff]/20 border border-[#00d4ff]/40 text-xs font-semibold text-[#00d4ff] rounded-lg transition-all flex items-center justify-center gap-2 cursor-pointer"
                      style={{ fontFamily: "var(--font-display)" }}
                    >
                      {copiedLink ? <Check size={14} /> : <Link2 size={14} />}
                      {copiedLink ? "Link Copied!" : "Copy Invite Link"}
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* Bottom Match Info Strip */}
        <div
          className="mt-10 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[11px] text-[#6b8299]"
          style={{ fontFamily: "var(--font-mono)" }}
        >
          <span className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-[#00ff88]" />
            Same problem, same clock
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-[#00d4ff]" />
            First all-passed wins
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
            +25 / -15 ELO ranked
          </span>
        </div>
      </main>
    </div>
  );
}

export default Arena;