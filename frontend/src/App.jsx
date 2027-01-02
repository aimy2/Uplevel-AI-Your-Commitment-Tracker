import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Award,
  ArrowUpRight,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Crown,
  Clock3,
  Coins,
  Dumbbell,
  Flame,
  LogOut,
  MessageCircle,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Swords,
  Trash2,
  TrendingUp,
  UserRound,
  Users,
  WandSparkles,
  X,
} from "lucide-react";
import { apiBaseUrl, configurationMissing, supabase } from "./supabase";
import { getDailySchedule } from "./dailySchedule";
import { createChatSession, loadChatSessions, saveChatSessions } from "./chatStorage";

const CATEGORIES = ["Mental", "Physical", "Side Skill", "Religion", "Money"];
const DAILY_RESET_TIME = "18:00";
const CATEGORY_ICONS = {
  Mental: Brain,
  Physical: Dumbbell,
  "Side Skill": Sparkles,
  Religion: Flame,
  Money: Coins,
};
const CATEGORY_COLORS = {
  Mental: "violet",
  Physical: "green",
  "Side Skill": "blue",
  Religion: "gold",
  Money: "rose",
};

function localDateString(value) {
  const date = new Date(value);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function displayDate(value, options = { weekday: "short", month: "short", day: "numeric" }) {
  return new Date(`${value}T12:00:00`).toLocaleDateString(undefined, options);
}

function timeAgo(value) {
  if (!value) return "Just now";
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} hr ago` : displayDate(localDateString(value));
}

async function apiRequest(session, route, options = {}) {
  const response = await fetch(`${apiBaseUrl}${route}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.access_token}`,
      ...options.headers,
    },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.detail || `Request failed (${response.status}).`);
  }
  if (response.status === 204) return null;
  return response.json();
}

function App() {
  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(!configurationMissing);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data, error }) => {
      if (error) console.error("Could not restore sign-in session:", error.message);
      setSession(data.session);
      setAuthLoading(false);
    }).catch((error) => {
      console.error("Could not restore sign-in session:", error.message);
      setAuthLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession));
    return () => data.subscription.unsubscribe();
  }, []);

  if (configurationMissing) {
    return (
      <SetupScreen
        title="Connect your Supabase project"
        text="Copy frontend/.env.example to frontend/.env.local and add your Supabase project URL and public anon key. App data stays behind the authenticated backend."
      />
    );
  }
  if (authLoading) return <LoadingScreen />;
  if (!session) return <AuthScreen />;
  return <Workspace key={session.user.id} session={session} />;
}

function SetupScreen({ title, text }) {
  return (
    <main className="setup-shell">
      <div className="setup-mark"><Activity size={24} /></div>
      <p className="eyebrow">UPLEVEL AI · SETUP</p>
      <h1>{title}</h1>
      <p>{text}</p>
    </main>
  );
}

function LoadingScreen() {
  return (
    <main className="setup-shell">
      <div className="setup-mark pulse"><Activity size={24} /></div>
      <p className="eyebrow">UPLEVEL AI</p>
      <h1>Opening your portal…</h1>
    </main>
  );
}

function AuthScreen() {
  const [mode, setMode] = useState("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [shareWeeklyScore, setShareWeeklyScore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [confirmationEmail, setConfirmationEmail] = useState("");
  const [confirmationSends, setConfirmationSends] = useState({});
  const confirmationSendCount = confirmationEmail
    ? confirmationSends[confirmationEmail.toLowerCase()] || 0
    : 0;

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result =
        mode === "signin"
          ? await supabase.auth.signInWithPassword({ email, password })
          : await supabase.auth.signUp({
              email,
              password,
              options: { data: { display_name: name.trim(), share_weekly_score: shareWeeklyScore } },
            });
      if (result.error) {
        setError(result.error.message);
        if (mode === "signin" && result.error.code === "email_not_confirmed") {
          const pendingEmail = email.trim();
          setConfirmationEmail(pendingEmail);
          setNotice("Confirm your email before signing in. You can request up to two confirmation emails in this session.");
        }
        return;
      }
      if (mode === "signup" && !result.data.session) {
        const pendingEmail = email.trim();
        const emailKey = pendingEmail.toLowerCase();
        setConfirmationEmail(pendingEmail);
        setConfirmationSends((current) => ({
          ...current,
          [emailKey]: Math.max(current[emailKey] || 0, 1),
        }));
        setNotice("Check your email to confirm your account. You can request one more confirmation email in this session.");
      }
    } catch (requestError) {
      setError("Could not reach the authentication service. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function resendConfirmation() {
    if (!confirmationEmail || confirmationSendCount >= 2) return;
    const emailKey = confirmationEmail.toLowerCase();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await supabase.auth.resend({ type: "signup", email: confirmationEmail });
      if (result.error) {
        setError(result.error.message);
        return;
      }
      setConfirmationSends((current) => ({
        ...current,
        [emailKey]: (current[emailKey] || 0) + 1,
      }));
      setNotice("Confirmation email requested. Check your inbox and spam folder.");
    } catch (requestError) {
      setError("Could not reach the authentication service. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-shell">
      <div className="auth-art">
        <div className="auth-orb orb-one" />
        <div className="auth-orb orb-two" />
        <div className="auth-art-grid" />
        <div className="auth-art-copy">
          <span className="brand-symbol"><Activity size={23} /></span>
          <p className="eyebrow">YOUR DAILY SYSTEM</p>
          <h1>Become the<br /><span>proof.</span></h1>
          <p>Make a promise. Meet yourself there.</p>
          <div className="auth-art-stat"><span>01</span><span>Small promises. Real momentum.</span></div>
        </div>
      </div>
      <section className="auth-panel">
        <div className="auth-panel-inner">
          <div className="mobile-brand"><span className="brand-symbol"><Activity size={20} /></span> UPLEVEL AI</div>
          <p className="eyebrow">{mode === "signin" ? "WELCOME BACK" : "START YOUR RUN"}</p>
          <h2>{mode === "signin" ? "Enter your portal" : "Create your account"}</h2>
          <p className="muted">{mode === "signin" ? "Your next level is built one day at a time." : "Set your intention. Build momentum one promise at a time."}</p>
          <form className="auth-form" onSubmit={submit}>
            {mode === "signup" && (
              <label>
                <span className="auth-field-title">Anonymous leaderboard alias <span className="optional-label">OPTIONAL</span></span>
                <input value={name} onChange={(event) => setName(event.target.value)} maxLength={60} autoComplete="nickname" placeholder="Leave blank for Upleveler 1" />
              </label>
            )}
            <label>
              Email
              <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={254} autoComplete="email" placeholder="you@example.com" />
            </label>
            <label>
              Password
              <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={8} maxLength={128} autoComplete={mode === "signin" ? "current-password" : "new-password"} placeholder="At least 8 characters" />
            </label>
            {mode === "signup" && <label className="auth-checkbox"><input type="checkbox" checked={shareWeeklyScore} onChange={(event) => setShareWeeklyScore(event.target.checked)} /><span>Share my anonymous weekly score on the leaderboard</span></label>}
            {error && <p className="form-error" role="alert">{error}</p>}
            {notice && <p className="form-notice" role="status">{notice}</p>}
            <button className="button button-primary button-wide" disabled={busy}>
              {busy ? "One moment…" : mode === "signin" ? "Sign in" : "Create account"}
              <ChevronRight size={17} />
            </button>
            {confirmationEmail && (
              <button
                type="button"
                className="button button-secondary button-wide"
                onClick={resendConfirmation}
                disabled={busy || confirmationSendCount >= 2}
              >
                {confirmationSendCount >= 2 ? "No confirmation emails remaining" : "Resend confirmation email"}
              </button>
            )}
          </form>
          <p className="auth-switch">
            {mode === "signin" ? "New to Uplevel AI?" : "Already have an account?"}
            <button onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setError(""); setNotice(""); }}>
              {mode === "signin" ? "Create account" : "Sign in"}
            </button>
          </p>
          <p className="auth-privacy"><ShieldCheck size={14} /> Your tasks and conversations are private to your account.</p>
        </div>
      </section>
    </main>
  );
}

function Workspace({ session }) {
  const [activePage, setActivePage] = useState("today");
  const [tasks, setTasks] = useState([]);
  const [stats, setStats] = useState(null);
  const [history, setHistory] = useState([]);
  const [chatSessions, setChatSessions] = useState([]);
  const chatSessionsRef = useRef([]);
  const [activeChatId, setActiveChatId] = useState(null);
  const [chatStorageReady, setChatStorageReady] = useState(false);
  const [chatStorageError, setChatStorageError] = useState("");
  const [chatEnabled, setChatEnabled] = useState(false);
  const [reflections, setReflections] = useState([]);
  const [profile, setProfile] = useState({
    display_name: session.user.user_metadata?.display_name || "Upleveler",
    share_weekly_score: session.user.user_metadata?.share_weekly_score === true,
  });
  const [leaderboard, setLeaderboard] = useState({ entries: [], week_start: "", week_end: "", reset_time: "18:00" });
  const [leaderboardArchive, setLeaderboardArchive] = useState([]);
  const [weeklyHistory, setWeeklyHistory] = useState([]);
  const [scheduleNow, setScheduleNow] = useState(() => new Date());
  const dailySchedule = useMemo(
    () => getDailySchedule(scheduleNow, leaderboard.timezone || "Asia/Karachi", DAILY_RESET_TIME),
    [scheduleNow, leaderboard.timezone],
  );
  const [selectedDate, setSelectedDate] = useState(
    () => getDailySchedule(new Date(), "Asia/Karachi", DAILY_RESET_TIME).planningDate,
  );
  const [loading, setLoading] = useState(true);
  const [globalError, setGlobalError] = useState("");
  const [toast, setToast] = useState("");
  const [reflectionIndex, setReflectionIndex] = useState(0);

  const loadDashboard = useCallback(async () => {
    const userProfile = await apiRequest(session, "/profile");
    const chatStatus = await apiRequest(session, "/chat/status");
    const [taskRows, score, days, reflectionRows, weeklyBoard, pastWeeks, publicArchive] = await Promise.all([
      apiRequest(session, "/predictions"),
      apiRequest(session, "/stats"),
      apiRequest(session, "/history"),
      apiRequest(session, "/reflections"),
      apiRequest(session, "/leaderboard"),
      apiRequest(session, "/leaderboard/history"),
      apiRequest(session, "/leaderboard/archive"),
    ]);
    setTasks(taskRows);
    setStats(score);
    setHistory(days);
    setProfile(userProfile);
    setChatEnabled(chatStatus.enabled);
    setReflections(reflectionRows);
    setLeaderboard(weeklyBoard);
    setWeeklyHistory(pastWeeks);
    setLeaderboardArchive(publicArchive);
    if (!chatStatus.enabled) setActivePage((page) => page === "partner" ? "today" : page);
  }, [session]);

  useEffect(() => {
    try {
      let sessions = loadChatSessions(session.user.id);
      if (sessions.length === 0) {
        sessions = [createChatSession()];
        saveChatSessions(session.user.id, sessions);
      }
      chatSessionsRef.current = sessions;
      setChatSessions(sessions);
      setActiveChatId(sessions[0].id);
    } catch (error) {
      setChatStorageError(error.message);
    } finally {
      setChatStorageReady(true);
    }
  }, [session.user.id]);

  const commitChatSessions = useCallback((update) => {
    const current = chatSessionsRef.current;
    const next = (typeof update === "function" ? update(current) : update)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
    try {
      saveChatSessions(session.user.id, next);
    } catch (error) {
      setChatStorageError(error.message);
      return false;
    }
    chatSessionsRef.current = next;
    setChatSessions(next);
    setChatStorageError("");
    return true;
  }, [session.user.id]);

  function updateChatSession(chatId, update) {
    return commitChatSessions((current) =>
      current.map((chat) => chat.id === chatId ? update(chat) : chat),
    );
  }

  function createNewChat() {
    const chat = createChatSession();
    if (commitChatSessions([...chatSessionsRef.current, chat])) setActiveChatId(chat.id);
  }

  function deleteChat(chatId) {
    const remaining = chatSessionsRef.current.filter((chat) => chat.id !== chatId);
    const next = remaining.length ? remaining : [createChatSession()];
    if (commitChatSessions(next)) {
      setActiveChatId((current) => current === chatId ? next[0].id : current);
    }
  }

  useEffect(() => {
    const timer = window.setInterval(() => setScheduleNow(new Date()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setSelectedDate(dailySchedule.planningDate);
  }, [dailySchedule.planningDate]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    loadDashboard()
      .catch((error) => {
        if (alive) setGlobalError(error.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => { alive = false; };
  }, [loadDashboard]);

  useEffect(() => {
    if (reflections.length < 2) return undefined;
    const timer = window.setInterval(() => setReflectionIndex((index) => (index + 1) % reflections.length), 5 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [reflections.length]);

  useEffect(() => {
    if (activePage !== "leaderboard") return undefined;
    const refreshBoard = async () => {
      try {
        const [current, ownWeeks, archive] = await Promise.all([
          apiRequest(session, "/leaderboard"),
          apiRequest(session, "/leaderboard/history"),
          apiRequest(session, "/leaderboard/archive"),
        ]);
        setLeaderboard(current);
        setWeeklyHistory(ownWeeks);
        setLeaderboardArchive(archive);
      } catch (error) {
        setGlobalError(error.message);
      }
    };
    const timer = window.setInterval(refreshBoard, 60 * 1000);
    return () => window.clearInterval(timer);
  }, [activePage, session]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(""), 3600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  async function refresh() {
    setGlobalError("");
    try {
      await loadDashboard();
    } catch (error) {
      setGlobalError(error.message);
    }
  }

  async function markTask(task, outcome) {
    try {
      await apiRequest(session, `/predictions/${task.id}`, { method: "PATCH", body: JSON.stringify({ outcome }) });
      setToast(outcome === "right" ? "Commitment kept. Take the win." : "Logged honestly. Reset and run it back.");
      await refresh();
    } catch (error) {
      setGlobalError(error.message);
    }
  }

  async function removeTask(task) {
    if (!window.confirm("Delete this task permanently?")) return;
    try {
      await apiRequest(session, `/predictions/${task.id}`, { method: "DELETE" });
      setToast("Task removed.");
      await refresh();
    } catch (error) {
      setGlobalError(error.message);
    }
  }

  async function saveProfile(nextProfile) {
    try {
      const saved = await apiRequest(session, "/profile", { method: "PUT", body: JSON.stringify(nextProfile) });
      setProfile(saved);
      const [current, ownWeeks, archive] = await Promise.all([
        apiRequest(session, "/leaderboard"),
        apiRequest(session, "/leaderboard/history"),
        apiRequest(session, "/leaderboard/archive"),
      ]);
      setLeaderboard(current);
      setWeeklyHistory(ownWeeks);
      setLeaderboardArchive(archive);
      setToast("Profile updated.");
    } catch (error) {
      setGlobalError(error.message);
    }
  }

  async function saveName(nextName) {
    await saveProfile({
      display_name: nextName,
      share_weekly_score: profile.share_weekly_score,
    });
  }

  const planningTasks = useMemo(() => tasks.filter((task) => task.check_date === selectedDate), [tasks, selectedDate]);
  const reviewDate = selectedDate === dailySchedule.planningDate ? dailySchedule.reviewDate : "";
  const reviewTasks = useMemo(
    () => reviewDate ? tasks.filter((task) => task.check_date === reviewDate) : [],
    [tasks, reviewDate],
  );
  const planningDone = planningTasks.filter((task) => task.outcome === "right").length;
  const greeting = profile.display_name?.trim().split(/\s+/)[0] || "Hunter";
  const currentReflection = reflections.length ? reflections[reflectionIndex % reflections.length] : null;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <button className="brand-lockup" onClick={() => setActivePage("today")} aria-label="Uplevel AI home">
          <span className="brand-symbol"><Activity size={20} /></span><span>UPLEVEL<span className="brand-ai">AI</span><small>{chatEnabled ? "YOUR AI PARTNER" : "DAILY COMMITMENT TRACKER"}</small></span>
        </button>
        <div className="sidebar-profile">
          <div className="avatar">{greeting.charAt(0).toUpperCase()}</div>
          <div className="sidebar-profile-text"><strong>{profile.display_name || greeting}</strong><span>Hunter · Level {Math.max(1, Math.floor((stats?.right || 0) / 5) + 1)}</span></div>
          <span className="status-dot" />
        </div>
        <p className="nav-label">WORKSPACE</p>
        <nav className="main-nav" aria-label="Main navigation">
          <NavButton active={activePage === "today"} onClick={() => setActivePage("today")} icon={Activity} label="Daily quests" />
          <NavButton active={activePage === "history"} onClick={() => setActivePage("history")} icon={TrendingUp} label="Progress" />
          <NavButton active={activePage === "leaderboard"} onClick={() => setActivePage("leaderboard")} icon={Users} label="Leaderboard" />
          {chatEnabled && <NavButton active={activePage === "partner"} onClick={() => setActivePage("partner")} icon={MessageCircle} label="AI partner" />}
          <NavButton active={activePage === "profile"} onClick={() => setActivePage("profile")} icon={UserRound} label="Profile" />
        </nav>
        <div className="sidebar-bottom">
          <div className="streak-card"><div className="streak-icon"><Flame size={17} /></div><div><strong>{stats?.right || 0} promises kept</strong><span>Every rep counts.</span></div></div>
          <button className="signout-button" onClick={() => supabase.auth.signOut()}><LogOut size={16} /> Sign out</button>
          <span className="sidebar-version">UPLEVEL AI <span>·</span> BUILD 001</span>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb"><span>YOUR SPACE</span><ChevronRight size={13} /><strong>{activePage === "today" ? "DAILY QUESTS" : activePage === "history" ? "PROGRESS" : activePage === "leaderboard" ? "LEADERBOARD" : activePage === "profile" ? "PROFILE" : "AI PARTNER"}</strong></div>
          <div className="topbar-right"><span className="secure-label"><ShieldCheck size={14} /> PRIVATE SESSION</span><div className="topbar-avatar">{greeting.charAt(0).toUpperCase()}</div><button className="icon-button top-signout" onClick={() => supabase.auth.signOut()} aria-label="Sign out"><LogOut size={15} /></button></div>
        </header>

        <div className="page-content">
          {currentReflection && <ReflectionBanner reflection={currentReflection} index={reflectionIndex} total={reflections.length} />}
          {globalError && <div className="alert alert-error" role="alert"><CircleHelp size={17} /><span>{globalError}</span><button onClick={() => setGlobalError("")} aria-label="Dismiss"><X size={16} /></button></div>}
          {loading ? <div className="loading-panel"><span className="loader" /> Syncing your space…</div> : (
            <>
              {activePage === "today" && (
                <TodayPage
                  session={session}
                  greeting={greeting}
                  tasks={planningTasks}
                  stats={stats}
                  selectedDate={selectedDate}
                  setSelectedDate={setSelectedDate}
                  done={planningDone}
                  afterReset={reviewDate ? dailySchedule.afterReset : null}
                  reviewDate={reviewDate}
                  reviewTasks={reviewTasks}
                  onMark={markTask}
                  onDelete={removeTask}
                  onCreated={async (created) => {
                    await refresh();
                    if (created?.challenge_unavailable) {
                      setTasks((current) => current.map((task) =>
                        task.id === created.id ? { ...task, challenge_unavailable: true } : task,
                      ));
                    }
                    setToast(created?.challenge_unavailable ? "Quest saved. Your challenger is offline for now." : "Quest saved. Your challenger has weighed in.");
                  }}
                  onNameSave={saveName}
                  displayName={profile.display_name || ""}
                />
              )}
              {activePage === "history" && <HistoryPage history={history} tasks={tasks} />}
              {activePage === "leaderboard" && <LeaderboardPage leaderboard={leaderboard} leaderboardArchive={leaderboardArchive} weeklyHistory={weeklyHistory} onProfile={() => setActivePage("profile")} />}
              {activePage === "profile" && <ProfilePage profile={profile} onSave={saveProfile} />}
              {activePage === "partner" && chatEnabled && (
                <PartnerPage
                  session={session}
                  chatSessions={chatSessions}
                  activeChat={chatSessions.find((chat) => chat.id === activeChatId) || null}
                  activeChatId={activeChatId}
                  chatStorageReady={chatStorageReady}
                  chatStorageError={chatStorageError}
                  onSelectChat={setActiveChatId}
                  onNewChat={createNewChat}
                  onDeleteChat={deleteChat}
                  onUpdateChat={updateChatSession}
                  displayName={profile.display_name}
                />
              )}
            </>
          )}
        </div>
      </main>
      {toast && <div className="toast"><Check size={16} />{toast}</div>}
    </div>
  );
}

function NavButton({ active, onClick, icon: Icon, label }) {
  return <button className={`nav-button${active ? " active" : ""}`} onClick={onClick}><Icon size={17} /><span>{label}</span>{active && <span className="nav-indicator" />}</button>;
}

function ReflectionBanner({ reflection, index, total }) {
  return (
    <section className="reflection-banner" aria-label="Daily reflection">
      <span className="reflection-icon"><WandSparkles size={17} /></span>
      <div className="reflection-content"><span className="eyebrow">THE DAILY SIGNAL <span className="signal-live" /></span><p key={reflection.id || index}>{reflection.text}</p><span className="reflection-source">{reflection.source || "Original reflection"}</span></div>
      <div className="reflection-count">{String(index + 1).padStart(2, "0")} <span>/</span> {String(total).padStart(2, "0")}</div>
    </section>
  );
}

function TodayPage({ session, greeting, tasks, stats, selectedDate, setSelectedDate, done, afterReset, reviewDate, reviewTasks, onMark, onDelete, onCreated, displayName, onNameSave }) {
  const [showForm, setShowForm] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(displayName);
  const completion = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
  const categories = CATEGORIES.map((category) => ({
    category,
    count: tasks.filter((task) => task.task_category === category).length,
  }));

  return (
    <>
      <section className="welcome-row">
        <div>
          <p className="eyebrow"><span className="eyebrow-line" /> YOUR NEXT LEVEL STARTS HERE</p>
          {editingName ? (
            <form className="name-edit" onSubmit={(event) => { event.preventDefault(); onNameSave(nameDraft.trim()); setEditingName(false); }}>
              <input value={nameDraft} onChange={(event) => setNameDraft(event.target.value)} maxLength={60} aria-label="Your display name" autoFocus />
              <button className="icon-button compact" type="submit" aria-label="Save name"><Check size={16} /></button>
              <button className="icon-button compact" type="button" onClick={() => setEditingName(false)} aria-label="Cancel"><X size={16} /></button>
            </form>
          ) : (
            <h1>Ready, <button className="name-button" onClick={() => { setNameDraft(displayName); setEditingName(true); }}>{greeting}<ChevronDown size={17} /></button>?</h1>
          )}
          <p className="welcome-subtitle">No perfect days. Just promises you keep.</p>
        </div>
        <div className="date-select-wrap"><span className="date-caption">PLANNING FOR</span><label className="date-select"><Clock3 size={16} /><input type="date" value={selectedDate} onChange={(event) => setSelectedDate(event.target.value)} aria-label="Planning date" /></label></div>
      </section>

      <section className="stats-grid" aria-label="Your stats">
        <StatCard icon={Swords} label="TOTAL QUESTS" value={stats?.total || 0} detail="all time" tone="violet" />
        <StatCard icon={Check} label="PROMISES KEPT" value={stats?.right || 0} detail={`${stats?.wrong || 0} missed · ${stats?.pending || 0} pending`} tone="green" />
        <StatCard icon={TrendingUp} label="COMMITMENT" value={`${stats?.accuracy ?? 0}%`} detail="of completed quests" tone="blue" />
        <StatCard icon={Sparkles} label="CONFIDENCE" value={`${stats?.average_confidence ?? 0}%`} detail="when you make a promise" tone="gold" />
      </section>

      <div className="content-grid">
        <section className="panel quests-panel">
          <div className="panel-heading">
            <div><p className="eyebrow">YOUR FIELD NOTES</p><h2>{displayDate(selectedDate, { weekday: "long", month: "long", day: "numeric" })}</h2><p className="task-planning-hint">{afterReset === null ? "Browsing quests for this selected date." : afterReset ? "Plan tomorrow's quests and check in on today's promises." : "Today's list stays active until 6:00 pm."}</p></div>
            <button className="button button-primary" onClick={() => setShowForm((value) => !value)}><Plus size={16} /> Add a quest</button>
          </div>
          {showForm && <TaskForm session={session} selectedDate={selectedDate} onCancel={() => setShowForm(false)} onCreated={async (created) => { setShowForm(false); await onCreated(created); }} />}
          <div className="completion-strip"><div><span>{done} OF {tasks.length} COMPLETE</span><strong>{completion}%</strong></div><div className="progress-track"><span style={{ width: `${completion}%` }} /></div></div>
          <div className="task-list">
            {tasks.length ? tasks.map((task) => <TaskCard key={task.id} task={task} onMark={onMark} onDelete={onDelete} />) : (
              <div className="empty-state"><span className="empty-icon"><Swords size={21} /></span><h3>No quests on this date.</h3><p>Choose a small promise for this planning date. Your future self is already rooting for you.</p><button className="button button-secondary" onClick={() => setShowForm(true)}><Plus size={15} /> Build your list</button></div>
            )}
          </div>
          <p className="panel-footnote"><ShieldCheck size={13} /> Your progress is saved securely to your account.</p>
        </section>

        <aside className="side-column">
          <section className="panel category-panel">
            <div className="panel-heading compact-heading"><div><p className="eyebrow">BALANCED BUILD</p><h2>Quest mix</h2></div><span className="heading-chip">{tasks.length} planned</span></div>
            <div className="category-list">
              {categories.map(({ category, count }) => {
                const Icon = CATEGORY_ICONS[category];
                return <div className="category-row" key={category}><span className={`category-icon ${CATEGORY_COLORS[category]}`}><Icon size={16} /></span><span className="category-name">{category}</span><span className="category-count">{count}</span></div>;
              })}
            </div>
            <div className="category-note"><span className="note-dot" />Progress, not perfection. Balance comes with reps.</div>
          </section>
          <section className="partner-teaser">
            <div className="teaser-top"><span className="partner-orb"><Sparkles size={18} /></span><span className="online-label"><i /> PARTNER ONLINE</span></div>
            <p className="eyebrow">YOUR AI PARTNER</p>
            <h3>Need a reset<br />or a little push?</h3>
            <p>Talk it out. Your partner remembers what matters to you.</p>
            <span className="teaser-decoration">U</span>
          </section>
        </aside>
      </div>
      {reviewDate && (
        <section className="panel quests-panel review-panel">
          <div className="panel-heading">
            <div><p className="eyebrow">PREVIOUS DAY CHECK-IN</p><h2>{displayDate(reviewDate, { weekday: "long", month: "long", day: "numeric" })}</h2><p className="task-planning-hint">Mark each promise honestly before your next run.</p></div>
            <span className="heading-chip">{reviewTasks.filter((task) => task.outcome !== "pending").length} / {reviewTasks.length} resolved</span>
          </div>
          <div className="task-list">
            {reviewTasks.length ? reviewTasks.map((task) => <TaskCard key={task.id} task={task} onMark={onMark} onDelete={onDelete} />) : (
              <div className="review-empty">No quests to check in for this date.</div>
            )}
          </div>
        </section>
      )}
    </>
  );
}

function StatCard({ icon: Icon, label, value, detail, tone }) {
  return <div className="stat-card"><div className="stat-top"><span className={`stat-icon ${tone}`}><Icon size={16} /></span><span className="stat-label">{label}</span></div><strong className="stat-value">{value}</strong><span className="stat-detail">{detail}</span></div>;
}

function TaskForm({ session, selectedDate, onCancel, onCreated }) {
  const [prediction, setPrediction] = useState("");
  const [confidence, setConfidence] = useState(75);
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const created = await apiRequest(session, "/predictions", {
        method: "POST",
        body: JSON.stringify({ prediction, confidence: Number(confidence), check_date: selectedDate, task_category: category }),
      });
      await onCreated(created);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="task-form" onSubmit={submit}>
      <div className="form-heading"><div><span className="form-step">NEW PROMISE</span><h3>What are you showing up for?</h3></div><button className="icon-button" type="button" onClick={onCancel} aria-label="Close form"><X size={17} /></button></div>
      <label className="field-label">Task<input value={prediction} onChange={(event) => setPrediction(event.target.value)} maxLength={500} required autoFocus placeholder="e.g. Review my notes for 20 minutes" /></label>
      <div className="form-fields-row">
        <label className="field-label">Category<select value={category} onChange={(event) => setCategory(event.target.value)}>{CATEGORIES.map((value) => <option key={value}>{value}</option>)}</select></label>
        <label className="field-label confidence-field">Confidence <span>{confidence}%</span><input type="range" min="50" max="100" value={confidence} onChange={(event) => setConfidence(event.target.value)} /></label>
      </div>
      <p className="form-hint"><Sparkles size={14} />Your challenger will give this promise one playful reality check.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions"><button className="button button-quiet" type="button" onClick={onCancel}>Cancel</button><button className="button button-primary" disabled={busy || !prediction.trim()}><Plus size={16} />{busy ? "Saving…" : "Lock in promise"}</button></div>
    </form>
  );
}

function TaskCard({ task, onMark, onDelete }) {
  const Icon = CATEGORY_ICONS[task.task_category] || CircleHelp;
  const isDone = task.outcome === "right";
  const isMissed = task.outcome === "wrong";
  return (
    <article className={`task-card${isDone ? " task-done" : ""}${isMissed ? " task-missed" : ""}`}>
      <div className="task-main">
        <span className={`category-icon task-category-icon ${CATEGORY_COLORS[task.task_category] || "violet"}`}><Icon size={16} /></span>
        <div className="task-copy"><div className="task-meta"><span className={`task-category-label ${CATEGORY_COLORS[task.task_category]}`}>{task.task_category}</span><span className="task-dot">·</span><span>{task.confidence}% sure</span>{task.outcome === "pending" && <span className="task-pending-label">· PENDING</span>}</div><h3>{task.prediction}</h3>
          {task.ai_challenge ? <p className="challenge-line"><Sparkles size={13} /><span>{task.ai_challenge}</span></p> : task.challenge_unavailable ? <p className="challenge-line challenge-offline"><CircleHelp size={13} /><span>Challenger is offline for this one. Your task was still saved.</span></p> : null}
        </div>
      </div>
      <div className="task-actions">
        {task.outcome === "pending" ? <>
          <button className="task-action done-action" onClick={() => onMark(task, "right")} title="Mark done"><Check size={15} /><span>Done</span></button>
          <button className="task-action miss-action" onClick={() => onMark(task, "wrong")} title="Mark not done"><X size={15} /><span>Not done</span></button>
        </> : <span className={`outcome-pill ${isDone ? "outcome-done" : "outcome-missed"}`}>{isDone ? <><Check size={13} /> DONE</> : <><X size={13} /> NOT DONE</>}</span>}
        <button className="icon-button delete-task" onClick={() => onDelete(task)} aria-label="Delete task"><Trash2 size={15} /></button>
      </div>
    </article>
  );
}

function LeaderboardPage({ leaderboard, leaderboardArchive, weeklyHistory, onProfile }) {
  const archiveWeeks = Object.values(leaderboardArchive.reduce((weeks, entry) => {
    if (!weeks[entry.week_start]) weeks[entry.week_start] = [];
    weeks[entry.week_start].push(entry);
    return weeks;
  }, {}));

  return (
    <>
      <section className="welcome-row history-welcome">
        <div>
          <p className="eyebrow"><span className="eyebrow-line" /> ANONYMOUS WEEKLY RUN</p>
          <h1>Show up together.</h1>
          <p className="welcome-subtitle">A little friendly proof that everyone is doing the work.</p>
        </div>
        <div className="history-mark"><Award size={18} /><span>WEEKLY RESET · FRI {leaderboard.reset_time} {leaderboard.timezone}</span></div>
      </section>
      <section className="panel leaderboard-panel">
        <div className="panel-heading">
          <div><p className="eyebrow">FRIDAY EVENING TO FRIDAY EVENING</p><h2>{leaderboard.week_start ? `${displayDate(leaderboard.week_start)} — ${displayDate(leaderboard.week_end)}` : "Current week"}</h2></div>
          <span className="heading-chip">{leaderboard.entries.length} {leaderboard.entries.length === 1 ? "hunter" : "hunters"}</span>
        </div>
        <p className="leaderboard-explainer"><ShieldCheck size={14} /> Only opted-in aliases and weekly scores are shared. Tasks, categories, chat, and real names stay private.</p>
        {leaderboard.entries.length ? (
          <div className="leaderboard-list">
            {leaderboard.entries.map((entry) => (
              <article className={`leaderboard-row${entry.rank <= 3 ? ` rank-${entry.rank}` : ""}`} key={`${entry.week_start}-${entry.rank}-${entry.alias}`}>
                <div className="leaderboard-rank">{entry.rank === 1 ? <Crown size={17} /> : entry.rank <= 3 ? <Award size={16} /> : String(entry.rank).padStart(2, "0")}</div>
                <div className="leaderboard-player"><div className="leaderboard-avatar">{entry.alias.charAt(0).toUpperCase()}</div><div><strong>{entry.alias}</strong><span>{entry.completed_tasks} of {entry.total_tasks} tasks done</span></div></div>
                <div className="leaderboard-score"><strong>{entry.commitment_score}%</strong><div className="progress-track"><span style={{ width: `${entry.commitment_score}%` }} /></div></div>
                <div className="leaderboard-count"><Check size={13} />{entry.completed_tasks}<span>kept</span></div>
              </article>
            ))}
          </div>
        ) : (
          <div className="empty-state leaderboard-empty"><span className="empty-icon"><Users size={20} /></span><h3>No shared scores yet.</h3><p>Scores appear here after participants opt in and check off at least one task this week.</p><button className="button button-secondary" onClick={onProfile}>Choose your sharing settings</button></div>
        )}
        <p className="panel-footnote"><Clock3 size={13} /> Each weekly run lasts Friday evening to the following Friday evening at {leaderboard.reset_time} in {leaderboard.timezone}.</p>
      </section>
      {archiveWeeks.length > 0 && <section className="panel public-archive-panel"><div className="panel-heading"><div><p className="eyebrow">THE LAST TWELVE WEEKS</p><h2>Past leaderboards</h2></div><span className="heading-chip">Top 10 each week</span></div><div className="public-archive-grid">{archiveWeeks.map((week) => { const nextFriday = new Date(`${week[0].week_start}T12:00:00`); nextFriday.setDate(nextFriday.getDate() + 7); return <article className="public-archive-week" key={week[0].week_start}><h3>{displayDate(week[0].week_start)} — {displayDate(localDateString(nextFriday))}</h3>{week.slice(0, 3).map((entry) => <div className="public-archive-entry" key={`${entry.week_start}-${entry.weekly_rank}`}><span>{String(entry.weekly_rank).padStart(2, "0")}</span><strong>{entry.anonymous_alias}</strong><b>{entry.commitment_score}%</b></div>)}</article>; })}</div></section>}
      <section className="panel weekly-history-panel">
        <div className="panel-heading"><div><p className="eyebrow">YOUR PRIVATE ARCHIVE</p><h2>Past weekly totals</h2></div><span className="heading-chip">Only you can see this</span></div>
        {weeklyHistory.length ? <div className="weekly-history-list">{weeklyHistory.slice(0, 12).map((week) => {
          const endDate = new Date(`${week.week_start}T12:00:00`);
          endDate.setDate(endDate.getDate() + 7);
          const end = localDateString(endDate);
          return <div className="weekly-history-row" key={week.week_start}><div><strong>{displayDate(week.week_start)} — {displayDate(end)}</strong><span>{week.total_tasks} tasks planned</span></div><div className="weekly-history-bar"><div className="progress-track"><span style={{ width: `${week.commitment_score}%` }} /></div><strong>{week.commitment_score}%</strong></div><span className="weekly-history-kept"><Check size={13} />{week.completed_tasks}</span></div>;
        })}</div> : <div className="weekly-history-empty">Your weekly totals will be saved here once you start checking in.</div>}
      </section>
    </>
  );
}

function ProfilePage({ profile, onSave }) {
  const [alias, setAlias] = useState(profile.display_name || "");
  const [share, setShare] = useState(profile.share_weekly_score === true);
  const [saving, setSaving] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (!alias.trim()) return;
    setSaving(true);
    try {
      await onSave({ display_name: alias.trim(), share_weekly_score: share });
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <section className="welcome-row profile-welcome"><div><p className="eyebrow"><span className="eyebrow-line" /> YOUR ACCOUNT, YOUR CALL</p><h1>Profile settings.</h1><p className="welcome-subtitle">Choose how you show up in your own space and on the board.</p></div><div className="history-mark"><ShieldCheck size={18} /><span>{share ? "WEEKLY SCORE SHARED" : "PRIVATE BY DEFAULT"}</span></div></section>
      <div className="profile-layout">
        <section className="panel profile-panel">
          <div className="panel-heading"><div><p className="eyebrow">YOUR PUBLIC ALIAS</p><h2>Pick a name for the board</h2></div><div className="profile-avatar"><UserRound size={18} /></div></div>
          <form className="profile-form" onSubmit={submit}>
            <label className="field-label">Anonymous alias<input value={alias} onChange={(event) => setAlias(event.target.value)} minLength={1} maxLength={60} required /><span>Other participants see only this alias when you opt in. Avoid your real name or identifying details.</span></label>
            <div className="profile-share-setting"><div className="share-setting-icon"><Users size={17} /></div><div className="share-setting-copy"><strong>Share my weekly commitment score</strong><span>Allow this alias, weekly completion percentage, and number of checked tasks on the leaderboard. Your individual tasks and chat are never shared.</span></div><label className="toggle-control"><input type="checkbox" checked={share} onChange={(event) => setShare(event.target.checked)} aria-label="Share my anonymous weekly score" /><span /></label></div>
            <p className="profile-privacy-note"><ShieldCheck size={14} />Turn sharing off any time. Your private task records and personal weekly archive remain yours.</p>
            <div className="form-actions"><button className="button button-primary" type="submit" disabled={saving || !alias.trim()}>{saving ? "Saving…" : "Save profile"}</button></div>
          </form>
        </section>
        <aside className="panel profile-default-card"><div className="default-card-symbol"><ShieldCheck size={19} /></div><p className="eyebrow">ANONYMOUS BY DESIGN</p><h3>Keep your real life<br />off the leaderboard.</h3><p>New accounts start with sharing turned off. If you leave the alias blank at signup, we assign a name like <strong>Upleveler 1</strong>.</p><div className="memory-divider" /><span><Check size={13} />No task descriptions shared</span><span><Check size={13} />No categories or chat shared</span><span><Check size={13} />Only weekly totals when opted in</span></aside>
      </div>
    </>
  );
}

function HistoryPage({ history, tasks }) {
  const chartDays = useMemo(() => {
    const lookup = new Map(history.map((day) => [day.date, day]));
    return Array.from({ length: 14 }, (_, index) => {
      const date = new Date();
      date.setDate(date.getDate() - (13 - index));
      const key = localDateString(date);
      return lookup.get(key) || { date: key, commitment: null, total: 0, done: 0, not_done: 0, pending: 0, tasks: [] };
    });
  }, [history]);
  const finished = tasks.filter((task) => task.outcome !== "pending").length;
  const mostReliable = CATEGORIES.map((category) => {
    const rows = tasks.filter((task) => task.task_category === category && task.outcome !== "pending");
    return { category, total: rows.length, score: rows.length ? Math.round((rows.filter((task) => task.outcome === "right").length / rows.length) * 100) : null };
  });
  const points = chartDays.map((day, index) => day.commitment === null ? null : `${(index / 13) * 600},${148 - (day.commitment / 100) * 120}`).filter(Boolean).join(" ");
  const chartPoints = chartDays.map((day, index) => day.commitment === null ? null : { x: (index / 13) * 600, y: 148 - (day.commitment / 100) * 120, score: day.commitment, date: day.date }).filter(Boolean);

  return (
    <>
      <section className="welcome-row history-welcome"><div><p className="eyebrow"><span className="eyebrow-line" /> THE LONG GAME</p><h1>Your progress.</h1><p className="welcome-subtitle">Proof of the promises you kept—and the days you reset.</p></div><div className="history-mark"><TrendingUp size={20} /><span>LAST 14 DAYS</span></div></section>
      <div className="history-summary-grid"><StatCard icon={Check} label="COMPLETED QUESTS" value={finished} detail="honest check-ins" tone="green" /><StatCard icon={ArrowUpRight} label="BEST DAY" value={`${Math.max(0, ...history.map((day) => day.commitment || 0))}%`} detail="daily commitment" tone="blue" /><StatCard icon={Activity} label="DAYS TRACKED" value={history.length} detail="days with quests" tone="violet" /></div>
      <section className="panel chart-panel"><div className="panel-heading"><div><p className="eyebrow">CONSISTENCY, OVER TIME</p><h2>Daily commitment</h2></div><span className="chart-legend"><i /> commitment</span></div>
        <div className="chart-wrap"><div className="chart-y-labels"><span>100%</span><span>50%</span><span>0%</span></div><svg className="commitment-chart" viewBox="0 0 600 160" role="img" aria-label="Daily commitment over the last 14 days"><line x1="0" y1="28" x2="600" y2="28" className="chart-gridline" /><line x1="0" y1="88" x2="600" y2="88" className="chart-gridline" /><line x1="0" y1="148" x2="600" y2="148" className="chart-gridline" />{chartPoints.length > 1 && <polyline points={points} className="chart-line" />}{chartPoints.map((point) => <circle key={point.date} cx={point.x} cy={point.y} r="4" className="chart-dot"><title>{displayDate(point.date)}: {point.score}%</title></circle>)}</svg></div>
        <div className="chart-x-labels">{chartDays.filter((_, index) => index % 2 === 0).map((day) => <span key={day.date}>{new Date(`${day.date}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>)}</div>
        {!chartPoints.length && <p className="chart-empty">Complete a few quests to see your commitment trend.</p>}
      </section>
      <section className="panel history-days-panel"><div className="panel-heading"><div><p className="eyebrow">THE RECEIPTS</p><h2>Recent days</h2></div><span className="heading-chip">{history.length} days</span></div>
        {history.length ? <div className="history-days">{[...history].reverse().map((day) => <div className="history-day" key={day.date}><div className="history-date"><strong>{displayDate(day.date, { weekday: "short", month: "short", day: "numeric" })}</strong><span>{day.total} {day.total === 1 ? "quest" : "quests"}</span></div><div className="history-progress"><div className="progress-track"><span style={{ width: `${day.commitment ?? 0}%` }} /></div><span>{day.commitment === null ? "In progress" : `${day.commitment}%`}</span></div><div className="history-results"><span className="result-kept"><Check size={13} /> {day.done}</span><span className="result-missed"><X size={13} /> {day.not_done}</span><span className="result-pending"><Clock3 size={13} /> {day.pending}</span></div></div>)}</div> : <div className="empty-state"><h3>Your story starts with a promise.</h3><p>Tasks you check in on will show up here.</p></div>}
      </section>
      <section className="panel category-progress-panel"><div className="panel-heading"><div><p className="eyebrow">WHERE YOU'RE GROWING</p><h2>By category</h2></div></div><div className="category-progress-grid">{mostReliable.map(({ category, total, score }) => { const Icon = CATEGORY_ICONS[category]; return <div className="category-progress" key={category}><span className={`category-icon ${CATEGORY_COLORS[category]}`}><Icon size={16} /></span><span>{category}</span><strong>{score === null ? "—" : `${score}%`}</strong><small>{total} resolved</small></div>; })}</div></section>
    </>
  );
}

function PartnerPage({
  session,
  chatSessions,
  activeChat,
  activeChatId,
  chatStorageReady,
  chatStorageError,
  onSelectChat,
  onNewChat,
  onDeleteChat,
  onUpdateChat,
  displayName,
}) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const messages = activeChat?.messages || [];
  const memory = activeChat?.memorySummary || "";

  useEffect(() => {
    setDraft("");
    setError("");
  }, [activeChatId]);

  async function send(event) {
    event.preventDefault();
    if (!draft.trim() || busy || !activeChat) return;
    const text = draft.trim();
    const currentChat = activeChat;
    setDraft("");
    setBusy(true);
    setError("");
    const now = new Date().toISOString();
    const userMessage = { id: `local-${Date.now()}`, role: "user", content: text, createdAt: now };
    const savedLocally = onUpdateChat(currentChat.id, (chat) => ({
      ...chat,
      title: chat.messages.length === 0 ? text.replace(/\s+/g, " ").slice(0, 42) : chat.title,
      messages: [...chat.messages, userMessage],
      updatedAt: now,
    }));
    if (!savedLocally) {
      setError(chatStorageError || "Could not save your message on this device.");
      setBusy(false);
      return;
    }

    try {
      const result = await apiRequest(session, "/chat", {
        method: "POST",
        body: JSON.stringify({
          message: text,
          history: currentChat.messages.slice(-12).map(({ role, content }) => ({ role, content })),
          memory_summary: currentChat.memorySummary,
          messages_since_summary: currentChat.messagesSinceSummary,
        }),
      });
      const assistantMessage = {
        id: `local-${Date.now()}-reply`,
        role: "assistant",
        content: result.reply,
        createdAt: new Date().toISOString(),
      };
      const savedReply = onUpdateChat(currentChat.id, (chat) => ({
        ...chat,
        messages: [...chat.messages, assistantMessage],
        memorySummary: result.memory_summary,
        messagesSinceSummary: result.messages_since_summary,
        updatedAt: assistantMessage.createdAt,
      }));
      if (!savedReply) setError(chatStorageError || "The reply could not be saved on this device.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className="welcome-row partner-welcome"><div><p className="eyebrow"><span className="eyebrow-line" /> ALWAYS IN YOUR CORNER</p><h1>Your AI partner.</h1><p className="welcome-subtitle">A space to reset, celebrate, and figure out the next move. Chats stay on this device.</p></div><div className="partner-status"><i /> LOCAL CHATS</div></section>
      <div className="chat-layout">
        <aside className="panel chat-sessions-panel" aria-label="Your chats">
          <div className="chat-sessions-heading"><span className="eyebrow">YOUR CHATS</span><button className="button button-secondary" onClick={onNewChat} aria-label="Start a new chat"><Plus size={14} /> New chat</button></div>
          {chatStorageError && <p className="chat-storage-error" role="alert">{chatStorageError}</p>}
          {!chatStorageReady ? <p className="chat-sessions-empty">Loading chats saved on this device…</p> : chatSessions.length ? (
            <div className="chat-session-list">
              {chatSessions.map((chat) => (
                <div className={`chat-session-row${chat.id === activeChatId ? " active" : ""}`} key={chat.id}>
                  <button className="chat-session-select" onClick={() => onSelectChat(chat.id)} aria-label={`Open chat: ${chat.title}`} aria-current={chat.id === activeChatId ? "page" : undefined}>
                    <strong>{chat.title}</strong><span>{chat.messages.length ? `${chat.messages.length} messages` : "New conversation"}</span>
                  </button>
                  <button className="icon-button chat-session-delete" onClick={() => {
                    if (window.confirm(`Delete "${chat.title}" from this device?`)) onDeleteChat(chat.id);
                  }} aria-label={`Delete chat: ${chat.title}`} title="Delete this chat"><Trash2 size={14} /></button>
                </div>
              ))}
            </div>
          ) : <p className="chat-sessions-empty">No chats are saved on this device.</p>}
        </aside>
        <section className="panel chat-panel"><div className="chat-header"><div className="partner-avatar"><Sparkles size={18} /></div><div><strong>{activeChat?.title || "Your partner"}</strong><span><i /> saved on this device</span></div><button className="icon-button chat-help" title="Chat history and summaries stay in this browser. Messages are sent to your local Ollama server for replies." aria-label="About local chat"><CircleHelp size={16} /></button></div>
          <div className="chat-thread">
            {!chatStorageReady ? <div className="chat-welcome">Opening chats saved on this device…</div> : !activeChat ? <div className="chat-welcome">Local chat storage is unavailable. Resolve the storage error to continue.</div> : !messages.length && <div className="chat-welcome"><div className="chat-welcome-icon"><MessageCircle size={21} /></div><span className="eyebrow">A PRIVATE SPACE</span><h2>What's on your mind, {displayName?.trim().split(/\s+/)[0] || "friend"}?</h2><p>Tell me what felt good today, what got in the way, or what you're aiming for tomorrow. No judgment—just a partner in your corner.</p><div className="prompt-chips"><button onClick={() => setDraft("I kept a promise today and I want to celebrate it.")}>Celebrate a win</button><button onClick={() => setDraft("I feel stuck. Help me find one small next step.")}>Find a next step</button><button onClick={() => setDraft("Help me reset after a difficult day.")}>Reset my day</button></div></div>}
            {messages.map((message) => <div className={`chat-message ${message.role === "user" ? "from-user" : "from-partner"}`} key={message.id}><div className="message-avatar">{message.role === "user" ? (session.user.user_metadata?.display_name?.charAt(0) || "Y").toUpperCase() : <Sparkles size={14} />}</div><div className="message-content"><span>{message.role === "user" ? "YOU" : "YOUR PARTNER"} · {timeAgo(message.createdAt)}</span><p>{message.content}</p></div></div>)}
            {busy && <div className="chat-message from-partner"><div className="message-avatar"><Sparkles size={14} /></div><div className="typing-indicator"><i /><i /><i /></div></div>}
          </div>
          {error && <p className="chat-error" role="alert">{error}</p>}
          <form className="chat-composer" onSubmit={send}><textarea value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={2000} rows={1} placeholder="Share what's on your mind…" aria-label="Message your AI partner" disabled={!activeChat || !chatStorageReady || Boolean(chatStorageError)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.form.requestSubmit(); } }} /><button className="send-button" type="submit" disabled={busy || !draft.trim() || !activeChat || !chatStorageReady || Boolean(chatStorageError)} aria-label="Send message"><Send size={17} /></button><span className="composer-note">ENTER TO SEND <span>·</span> SHIFT + ENTER FOR A NEW LINE</span></form>
        </section>
        <aside className="chat-side-column"><section className="panel memory-card"><div className="memory-heading"><span className="memory-icon"><Sparkles size={15} /></span><span className="eyebrow">PARTNER MEMORY</span></div><h3>A little context,<br />a lot more personal.</h3><p>Each chat keeps its own compact summary on this device to help your partner stay personal without sending the full transcript every time.</p><div className="memory-divider" /><span className="memory-status"><i />{memory ? "LOCAL SUMMARY ACTIVE" : "MEMORY STARTS AS YOU CHAT"}</span>{memory && <details className="memory-details"><summary>View local summary</summary><p>{memory}</p></details>}<span className="memory-lock"><ShieldCheck size={13} />Saved in this browser only</span></section>
          <section className="separation-note"><div><Swords size={17} /></div><p><strong>Two AIs, different jobs.</strong><br />Your task challenger only sees the task. This chat's history and memory stay on this device.</p></section>
        </aside>
      </div>
    </>
  );
}

export default App;
