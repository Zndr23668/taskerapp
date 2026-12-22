import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity, ArrowDownUp, CalendarDays, Check, CheckCheck, CheckCircle2,
  ChevronDown, ChevronRight, Clock3, Copy, ExternalLink, File, FileImage,
  FileText, Grid2X2, Link2, List, LogOut, MessageCircle, MoreHorizontal,
  Paperclip, Plus, RefreshCw, Search, Send, Share2, ShieldCheck,
  SlidersHorizontal, Sparkles, Trash2, Upload, UserRound, X
} from "lucide-react";
import { supabase } from "./lib/supabase";
import { createB2FileUrl, removeB2Files, uploadB2File, normalizeTaskFile } from "./lib/rpTaskFiles";

const STATUSES = [
  { id: "todo", label: "To do", short: "To do", tone: "slate" },
  { id: "in_progress", label: "In progress", short: "In progress", tone: "blue" },
  { id: "done", label: "Completed", short: "Completed", tone: "green" },
];
const PRIORITIES = [
  { id: "low", label: "Low", tone: "low" },
  { id: "normal", label: "Normal", tone: "normal" },
  { id: "high", label: "High", tone: "high" },
  { id: "urgent", label: "Urgent", tone: "urgent" },
];

function todayString() {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}
function formatDate(value) {
  if (!value) return "No date";
  const d = new Date(value + "T00:00:00");
  if (Number.isNaN(d.getTime())) return value;
  if (value === todayString()) return "Today";
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowValue = [tomorrow.getFullYear(), String(tomorrow.getMonth() + 1).padStart(2, "0"), String(tomorrow.getDate()).padStart(2, "0")].join("-");
  if (value === tomorrowValue) return "Tomorrow";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}
function formatTimestamp(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) + " · " +
    d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}
function overdue(task) {
  return !!task.due_date && task.status !== "done" && task.due_date < todayString();
}
function statusFor(id) { return STATUSES.find((s) => s.id === id) || STATUSES[0]; }
function priorityFor(id) { return PRIORITIES.find((p) => p.id === id) || PRIORITIES[1]; }
function bytesLabel(value) {
  if (value < 1024) return value + " B";
  if (value < 1024 * 1024) return (value / 1024).toFixed(0) + " KB";
  return (value / (1024 * 1024)).toFixed(1) + " MB";
}
function initials(value) {
  return String(value || "RP").split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
}
function allUpdateFiles(updates) {
  return (updates || []).flatMap((entry) => Array.isArray(entry.attachments) ? entry.attachments : []);
}
function friendlyError(error) {
  return error?.message || "Something went wrong. Please try again.";
}
async function shareAction(body) {
  if (!supabase) throw new Error("Tasker is not connected to RPportal.");
  const result = await supabase.functions.invoke("rp-task-shares", { body });
  if (result.error) throw new Error(result.error.message || "The share request failed.");
  if (result.data?.error) throw new Error(result.data.error);
  return result.data || {};
}

function IconButton({ children, title, onClick, className = "", ...props }) {
  return <button type="button" className={"icon-button " + className} title={title} aria-label={title} onClick={onClick} {...props}>{children}</button>;
}

export default function App() {
  const match = window.location.pathname.match(/^\/share\/([A-Za-z0-9_-]{40,100})\/?$/);
  return match ? <PublicSharePage token={match[1]} /> : <WorkspaceApp />;
}

function WorkspaceApp() {
  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [profile, setProfile] = useState(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [tasks, setTasks] = useState([]);
  const [progressCounts, setProgressCounts] = useState({});
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [view, setView] = useState("board");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("due");
  const [showSort, setShowSort] = useState(false);
  const [showFilter, setShowFilter] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [showShares, setShowShares] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [updatesByTask, setUpdatesByTask] = useState({});
  const [updatesLoading, setUpdatesLoading] = useState(false);
  const [attachmentUrls, setAttachmentUrls] = useState({});
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState({});
  const [draggingId, setDraggingId] = useState(null);

  const user = session?.user || null;
  const selectedTask = tasks.find((task) => task.id === selectedId) || null;
  const isAdmin = ["admin", "superadmin"].includes(String(profile?.role || "").toLowerCase());
  const canEditTask = (task) => !!user && (isAdmin || task.created_by === user.id || task.assigned_to === user.id);
  const canDeleteTask = (task) => !!user && (isAdmin || task.created_by === user.id);

  const notify = useCallback((message) => setToast(message), []);

  useEffect(() => {
    if (!supabase) { setAuthLoading(false); setLoginError("Tasker is missing its RPportal connection settings."); return; }
    let alive = true;
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (alive) setSession(nextSession);
    });
    supabase.auth.getSession().then(({ data, error }) => {
      if (!alive) return;
      if (error) setLoginError(error.message);
      setSession(data.session || null);
      setAuthLoading(false);
    });
    return () => { alive = false; listener.subscription.unsubscribe(); };
  }, []);

  const loadWorkspace = useCallback(async (quiet = false) => {
    if (!supabase || !user) return;
    if (quiet) setRefreshing(true); else setLoading(true);
    setLoadError("");
    const profileResult = await supabase.from("profiles")
      .select("id,display_name,role,is_active,task_moderator_enabled")
      .eq("id", user.id).maybeSingle();
    if (profileResult.error || !profileResult.data || profileResult.data.is_active !== true) {
      setLoadError(profileResult.error?.message || "This RPportal account is inactive or has no active profile.");
      setProfile(null); setTasks([]); setProgressCounts({});
      if (profileResult.data?.is_active === false || !profileResult.data) await supabase.auth.signOut();
      setLoading(false); setRefreshing(false); return;
    }
    setProfile(profileResult.data);
    const taskResult = await supabase.from("rp_tasks").select("*")
      .order("due_date", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: false })
      .limit(1000);
    if (taskResult.error) {
      setLoadError("Could not load RPTask: " + taskResult.error.message);
      setTasks([]); setProgressCounts({});
    } else {
      const loaded = taskResult.data || [];
      setTasks(loaded);
      if (loaded.length) {
        const countsResult = await supabase.from("rp_task_progress_updates")
          .select("task_id").in("task_id", loaded.map((task) => task.id));
        if (!countsResult.error) {
          const counts = {};
          (countsResult.data || []).forEach((row) => { if (row.task_id) counts[row.task_id] = (counts[row.task_id] || 0) + 1; });
          setProgressCounts(counts);
        }
      } else setProgressCounts({});
    }
    setLoading(false); setRefreshing(false);
  }, [user?.id]);

  useEffect(() => {
    if (!session?.user?.id) {
      setProfile(null); setTasks([]); setProgressCounts({}); setLoading(false); return;
    }
    setProfileLoading(true);
    loadWorkspace(false).finally(() => setProfileLoading(false));
  }, [session?.user?.id, loadWorkspace]);

  useEffect(() => {
    if (!session?.user?.id || !supabase) return;
    const channel = supabase.channel("tasker-rptask-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "rp_tasks" }, () => { void loadWorkspace(true); })
      .on("postgres_changes", { event: "*", schema: "public", table: "rp_task_progress_updates" }, (payload) => {
        const changedTaskId = payload.new?.task_id || payload.old?.task_id;
        if (changedTaskId && changedTaskId === selectedId) void loadProgress(changedTaskId, true);
        void loadWorkspace(true);
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [session?.user?.id, loadWorkspace, selectedId]);

  useEffect(() => {
    if (!selectedId || !supabase) return;
    void loadProgress(selectedId);
  }, [selectedId]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape") {
        setSelectedId(null); setShowCreate(false); setShowShares(false);
        setShowFilter(false); setShowSort(false);
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault(); document.querySelector(".search-input")?.focus();
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "n" && user) {
        event.preventDefault(); setShowCreate(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [user?.id]);

  async function signIn(event) {
    event.preventDefault(); setLoginBusy(true); setLoginError(""); setResetSent(false);
    const result = await supabase.auth.signInWithPassword({ email: loginEmail.trim(), password: loginPassword });
    if (result.error) setLoginError(result.error.message === "Invalid login credentials" ? "Email or password is incorrect. Use the same credentials you use for RPportal." : result.error.message);
    setLoginBusy(false);
  }
  async function sendPasswordReset() {
    if (!loginEmail.trim()) { setLoginError("Enter your RPportal email first, then choose forgot password."); return; }
    setLoginBusy(true); setLoginError("");
    const { error } = await supabase.auth.resetPasswordForEmail(loginEmail.trim(), { redirectTo: "https://rpportal-ten.vercel.app" });
    if (error) setLoginError(error.message); else setResetSent(true);
    setLoginBusy(false);
  }
  async function signOut() {
    await supabase?.auth.signOut({ scope: "local" });
    setSelectedId(null); setTasks([]); setProfile(null); setSession(null);
  }

  const filteredTasks = useMemo(() => {
    const term = query.trim().toLowerCase();
    return [...tasks].filter((task) => {
      if (filter === "active" && task.status === "done") return false;
      if (filter === "completed" && task.status !== "done") return false;
      if (filter === "overdue" && !overdue(task)) return false;
      if (term && ![task.title, task.description, task.assigned_to_name, task.created_by_name, task.status, task.priority].join(" ").toLowerCase().includes(term)) return false;
      return true;
    }).sort((a, b) => {
      if (sort === "priority") {
        const rank = { urgent: 0, high: 1, normal: 2, low: 3 };
        return rank[a.priority] - rank[b.priority];
      }
      if (sort === "newest") return new Date(b.updated_at) - new Date(a.updated_at);
      if (sort === "title") return a.title.localeCompare(b.title);
      return (a.due_date || "9999-12-31").localeCompare(b.due_date || "9999-12-31");
    });
  }, [tasks, query, filter, sort]);

  const activeCount = tasks.filter((task) => task.status !== "done").length;
  const completedCount = tasks.filter((task) => task.status === "done").length;
  const overdueCount = tasks.filter(overdue).length;

  async function loadProgress(taskId, force = false) {
    if (!supabase || !taskId || (!force && updatesByTask[taskId])) return;
    setUpdatesLoading(true);
    const result = await supabase.from("rp_task_progress_updates")
      .select("id,task_id,task_title,author_user_id,author_name,update_date,comment,attachments,edited_at,created_at")
      .eq("task_id", taskId)
      .order("update_date", { ascending: false })
      .order("created_at", { ascending: false });
    if (result.error) notify("Could not load progress updates: " + result.error.message);
    else {
      const entries = result.data || [];
      setUpdatesByTask((current) => ({ ...current, [taskId]: entries }));
      const files = allUpdateFiles(entries);
      const resolved = await Promise.all(files.map(async (item) => {
        if (!item.path || attachmentUrls[item.path]) return null;
        try {
          const url = await createB2FileUrl(item.path, 600, { download: !String(item.content_type || "").startsWith("image/"), fileName: item.file_name });
          return [item.path, url];
        } catch { return null; }
      }));
      const next = Object.fromEntries(resolved.filter(Boolean));
      if (Object.keys(next).length) setAttachmentUrls((current) => ({ ...current, ...next }));
      setProgressCounts((current) => ({ ...current, [taskId]: entries.length }));
    }
    setUpdatesLoading(false);
  }

  async function refreshAfterWrite(taskId) {
    await loadWorkspace(true);
    if (taskId) await loadProgress(taskId, true);
  }
  async function createTask(values) {
    if (!supabase || !user) return;
    setBusy(true); setLoadError("");
    const result = await supabase.from("rp_tasks").insert({
      title: values.title.trim(),
      description: values.description.trim() || null,
      status: values.status,
      priority: values.priority,
      due_date: values.dueDate || null,
      assigned_to: user.id,
      assigned_to_name: profile?.display_name || user.email || "RPportal user",
      created_by: user.id,
      created_by_name: profile?.display_name || user.email || "RPportal user",
    }).select("*").single();
    if (result.error) notify("Could not create task: " + result.error.message);
    else {
      setTasks((current) => [result.data, ...current]);
      setProgressCounts((current) => ({ ...current, [result.data.id]: 0 }));
      setShowCreate(false); setSelectedId(result.data.id); notify("Task added to RPTask.");
    }
    setBusy(false);
  }
  async function patchTask(id, changes) {
    const task = tasks.find((item) => item.id === id);
    if (!task || !canEditTask(task)) return;
    const payload = {};
    if ("title" in changes) payload.title = changes.title;
    if ("description" in changes) payload.description = changes.description || null;
    if ("priority" in changes) payload.priority = changes.priority;
    if ("due_date" in changes) payload.due_date = changes.due_date || null;
    payload.updated_at = new Date().toISOString();
    setBusy(true);
    const result = await supabase.from("rp_tasks").update(payload).eq("id", id).select("*").single();
    if (result.error) notify("Could not update task: " + result.error.message);
    else setTasks((current) => current.map((item) => item.id === id ? result.data : item));
    setBusy(false);
  }
  async function moveTask(id, status) {
    const task = tasks.find((item) => item.id === id);
    if (!task || !canEditTask(task) || task.status === status) return;
    setBusy(true);
    const result = await supabase.from("rp_tasks").update({
      status,
      completed_at: status === "done" ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    }).eq("id", id).select("*").single();
    if (result.error) notify("Could not change task status: " + result.error.message);
    else {
      setTasks((current) => current.map((item) => item.id === id ? result.data : item));
      notify("Task moved to " + statusFor(status).label.toLowerCase());
    }
    setBusy(false);
  }
  async function deleteTask(task) {
    if (!canDeleteTask(task)) return;
    if (!window.confirm("Delete “" + task.title + "”? This cannot be undone.")) return;
    setBusy(true);
    const result = await supabase.from("rp_tasks").delete().eq("id", task.id);
    if (result.error) notify("Could not delete task: " + result.error.message);
    else {
      setTasks((current) => current.filter((item) => item.id !== task.id));
      setSelectedId(null); notify("Task deleted from RPTask.");
    }
    setBusy(false);
  }
  async function postProgress(task, comment, fileList) {
    if (!supabase || !user || !canEditTask(task)) return;
    const files = Array.from(fileList || []).map(normalizeTaskFile);
    if (files.length > 10) throw new Error("A progress update can contain up to 10 files.");
    const inserted = await supabase.from("rp_task_progress_updates").insert({
      task_id: task.id,
      author_user_id: user.id,
      update_date: todayString(),
      comment: (comment || "").trim() || (files.length ? "Attached files." : ""),
      attachments: [],
    }).select("id").single();
    if (inserted.error) throw new Error(inserted.error.message);
    const uploadedPaths = [];
    try {
      const attachments = [];
      for (const file of files) {
        const path = "rp-task-attachments/" + task.id + "/" + inserted.data.id + "/" +
          crypto.randomUUID() + "-" + file.name.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^\.+/, "").slice(0, 120);
        await uploadB2File(path, file);
        uploadedPaths.push(path);
        attachments.push({
          path,
          file_name: file.name,
          content_type: file.type || "application/octet-stream",
          size: file.size,
        });
      }
      if (attachments.length) {
        const updated = await supabase.from("rp_task_progress_updates").update({ attachments })
          .eq("id", inserted.data.id).select("id").single();
        if (updated.error) throw new Error(updated.error.message);
      }
    } catch (error) {
      if (uploadedPaths.length) { try { await removeB2Files(uploadedPaths); } catch { /* retryable B2 cleanup */ } }
      await supabase.from("rp_task_progress_updates").delete().eq("id", inserted.data.id);
      throw error;
    }
    await refreshAfterWrite(task.id);
    notify("Progress update saved to RPTask.");
  }
  async function downloadAttachment(item) {
    try {
      const url = await createB2FileUrl(item.path, 600, { download: !String(item.content_type || "").startsWith("image/"), fileName: item.file_name });
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (error) { notify("Could not open attachment: " + friendlyError(error)); }
  }

  if (authLoading || profileLoading) return <div className="full-loading"><div className="brand-mark"><CheckCheck size={20} /></div><span>Connecting to RPportal…</span></div>;
  if (!session || !user) return <LoginScreen email={loginEmail} setEmail={setLoginEmail} password={loginPassword}
    setPassword={setLoginPassword} showPassword={showPassword} setShowPassword={setShowPassword}
    busy={loginBusy} error={loginError} resetSent={resetSent} onSubmit={signIn} onReset={sendPasswordReset} />;

  const filterLabel = { all: "All RPTask tasks", active: "Active tasks", completed: "Completed tasks", overdue: "Overdue tasks" }[filter] || "All RPTask tasks";

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-lockup">
          <div className="brand-mark"><CheckCheck size={20} strokeWidth={2.4} /></div>
          <div className="brand-copy"><div className="brand-name">tasker<span>.</span></div><div className="brand-caption">RPportal task workspace</div></div>
        </div>
        <nav className="view-tabs" aria-label="Task views">
          <button className={view === "board" ? "view-tab active" : "view-tab"} onClick={() => setView("board")}><Grid2X2 size={16} /> Board</button>
          <button className={view === "list" ? "view-tab active" : "view-tab"} onClick={() => setView("list")}><List size={17} /> List</button>
        </nav>
        <div className="top-actions">
          <div className="search-wrap"><Search size={17} /><input className="search-input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search RPTask" aria-label="Search tasks" /><kbd>⌘ K</kbd></div>
          <div className="signed-in-user"><span className="user-avatar">{initials(profile?.display_name || user.email)}</span><span>{profile?.display_name || user.email}</span></div>
          <button className="secondary-button share-top-button" onClick={() => setShowShares(true)}><Share2 size={16} /><span>Share</span></button>
          <button className="primary-button new-task-button" onClick={() => setShowCreate(true)}><Plus size={17} /><span>New task</span></button>
          <IconButton title="Sign out" onClick={signOut}><LogOut size={17} /></IconButton>
        </div>
      </header>

      <main className="workspace">
        <section className="page-intro">
          <div><div className="eyebrow"><Sparkles size={13} /> CONNECTED TO RPPORTAL</div><h1>Tasks, in motion.</h1><p className="intro-copy">Live RPTask records. Your RPportal access rules stay in effect.</p></div>
          <div className="overview-stats">
            <div className="stat-card"><div className="stat-icon active-icon"><Activity size={17} /></div><div><strong>{activeCount}</strong><span>Open tasks</span></div></div>
            <div className="stat-card"><div className="stat-icon done-icon"><Check size={17} /></div><div><strong>{completedCount}</strong><span>Completed</span></div></div>
            <div className="stat-card"><div className="stat-icon overdue-icon"><Clock3 size={17} /></div><div><strong>{overdueCount}</strong><span>Overdue</span></div></div>
          </div>
        </section>

        <section className="toolbar">
          <div className="toolbar-left"><span className="toolbar-label">{filterLabel}</span><span className="task-total">{filteredTasks.length} tasks visible to your RPportal account</span></div>
          <div className="toolbar-right">
            <div className="popover-anchor">
              <button className={"tool-button " + (showFilter ? "tool-active" : "")} onClick={() => { setShowFilter(!showFilter); setShowSort(false); }}><SlidersHorizontal size={15} /> Filter <ChevronDown size={13} /></button>
              {showFilter && <div className="popover-menu">{[["all", "All tasks"], ["active", "Active tasks"], ["overdue", "Overdue"], ["completed", "Completed"]].map(([id, label]) => <button key={id} className={filter === id ? "menu-choice chosen" : "menu-choice"} onClick={() => { setFilter(id); setShowFilter(false); }}><span>{label}</span>{filter === id && <Check size={15} />}</button>)}</div>}
            </div>
            <div className="popover-anchor">
              <button className={"tool-button " + (showSort ? "tool-active" : "")} onClick={() => { setShowSort(!showSort); setShowFilter(false); }}><ArrowDownUp size={15} /> Sort</button>
              {showSort && <div className="popover-menu">{[["due", "Due date"], ["priority", "Priority"], ["newest", "Recently updated"], ["title", "Name"]].map(([id, label]) => <button key={id} className={sort === id ? "menu-choice chosen" : "menu-choice"} onClick={() => { setSort(id); setShowSort(false); }}><span>{label}</span>{sort === id && <Check size={15} />}</button>)}</div>}
            </div>
            <div className="toolbar-divider" />
            <button className="tool-button" onClick={() => void loadWorkspace(true)} disabled={refreshing}><RefreshCw size={15} className={refreshing ? "spin-icon" : ""} /> Refresh</button>
          </div>
        </section>

        {loadError && <div className="workspace-alert"><ShieldCheck size={16} /><span>{loadError}</span><button onClick={() => void loadWorkspace(true)}>Retry</button></div>}
        {loading ? <div className="empty-state"><RefreshCw className="spin-icon" size={24} /><h3>Loading RPTask records</h3><p>Applying your RPportal permissions and retrieving task progress.</p></div> :
        filteredTasks.length === 0 ? <div className="empty-state"><div className="empty-icon"><CheckCircle2 size={25} /></div><h3>{tasks.length ? "No matching tasks" : "No RPTask records are visible"}</h3><p>{tasks.length ? "Try another search or filter." : "There are no tasks available to this account under its RPportal access rules."}</p>{!tasks.length && canCreateTask(profile) && <button className="primary-button" onClick={() => setShowCreate(true)}><Plus size={16} /> Create a task</button>}</div> :
        view === "board" ? (
          <section className="board-grid rptask-board" aria-label="RPTask grouped by status">
            {STATUSES.map((status) => {
              const laneTasks = filteredTasks.filter((task) => task.status === status.id);
              return <div className={"board-lane lane-" + status.tone} key={status.id}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => { event.preventDefault(); if (draggingId) void moveTask(draggingId, status.id); setDraggingId(null); }}>
                <div className="lane-heading"><div className="lane-name"><span className={"status-dot " + status.tone} />{status.label}<span className="lane-count">{laneTasks.length}</span></div>{status.id === "todo" && <IconButton title="Add task" onClick={() => setShowCreate(true)}><Plus size={18} /></IconButton>}</div>
                <div className="lane-content">{laneTasks.map((task) => <TaskCard key={task.id} task={task} status={status} progressCount={progressCounts[task.id] || 0}
                  canEdit={canEditTask(task)} canDelete={canDeleteTask(task)} onOpen={() => setSelectedId(task.id)} onDragStart={() => setDraggingId(task.id)} onQuickComplete={() => void moveTask(task.id, task.status === "done" ? "todo" : "done")} />)}
                  <button className="lane-add" onClick={() => setShowCreate(true)}><Plus size={16} /> Add a task</button>
                </div>
              </div>;
            })}
          </section>
        ) : (
          <section className="list-board" aria-label="RPTask list grouped by status">
            {STATUSES.map((status) => {
              const laneTasks = filteredTasks.filter((task) => task.status === status.id);
              return <div className="list-group" key={status.id}>
                <button className="list-group-heading" onClick={() => setExpanded((value) => ({ ...value, [status.id]: value[status.id] === false ? true : false }))}>
                  <ChevronDown className={expanded[status.id] === false ? "collapsed-chevron" : ""} size={17} /><span className={"status-dot " + status.tone} /><strong>{status.label}</strong><span className="list-group-count">{laneTasks.length}</span><span className="group-line" /><span className="group-collapse">{expanded[status.id] === false ? "Show" : "Hide"}</span>
                </button>
                {expanded[status.id] !== false && <div className="list-rows">
                  {laneTasks.length === 0 ? <div className="list-empty">No tasks in this status.</div> : laneTasks.map((task) => <TaskRow key={task.id} task={task} progressCount={progressCounts[task.id] || 0} onOpen={() => setSelectedId(task.id)} onToggle={() => void moveTask(task.id, task.status === "done" ? "todo" : "done")} />)}
                  <button className="list-add" onClick={() => setShowCreate(true)}><Plus size={15} /> Add task</button>
                </div>}
              </div>;
            })}
          </section>
        )}

        <footer className="workspace-footer"><span><span className="footer-dot" /> Synced with RPportal</span><span>Signed in as {profile?.display_name || user.email}</span></footer>
      </main>

      {showCreate && <CreateTaskModal busy={busy} onClose={() => setShowCreate(false)} onCreate={createTask} />}
      {showShares && <ShareManager tasks={tasks} onClose={() => setShowShares(false)} onNotify={notify} />}
      {selectedTask && <TaskDrawer task={selectedTask} updates={updatesByTask[selectedTask.id] || []}
        loading={updatesLoading} urls={attachmentUrls} canEdit={canEditTask(selectedTask)} canDelete={canDeleteTask(selectedTask)}
        busy={busy} onClose={() => setSelectedId(null)} onPatch={(changes) => patchTask(selectedTask.id, changes)}
        onMove={moveTask} onPostUpdate={postProgress} onDownload={downloadAttachment}
        onDelete={() => void deleteTask(selectedTask)} onNotify={notify} onRefresh={() => void loadProgress(selectedTask.id, true)} />}
      {toast && <div className="toast"><CheckCircle2 size={17} />{toast}</div>}
    </div>
  );
}

function canCreateTask(profile) { return !!profile?.is_active; }

function LoginScreen({ email, setEmail, password, setPassword, showPassword, setShowPassword, busy, error, resetSent, onSubmit, onReset }) {
  return <main className="auth-page">
    <div className="auth-decoration auth-decoration-one" /><div className="auth-decoration auth-decoration-two" />
    <form className="auth-card" onSubmit={onSubmit}>
      <div className="brand-mark auth-brand-mark"><CheckCheck size={21} /></div>
      <div className="eyebrow"><ShieldCheck size={13} /> RPPORTAL ACCOUNT</div>
      <h1>Welcome back.</h1>
      <p className="auth-intro">Sign in with the same email and password you use for RPportal. Your existing task permissions will follow you here.</p>
      <label className="field-label">Email address</label><input className="form-input auth-input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" required />
      <label className="field-label">Password</label>
      <div className="password-field"><input className="form-input auth-input" type={showPassword ? "text" : "password"} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Your RPportal password" required /><button type="button" onClick={() => setShowPassword(!showPassword)}>{showPassword ? "Hide" : "Show"}</button></div>
      {error && <div className="auth-error">{error}</div>}
      {resetSent && <div className="auth-success">Password reset email sent. Follow the instructions from Supabase Auth.</div>}
      <button className="primary-button auth-submit" disabled={busy}>{busy ? <RefreshCw size={16} className="spin-icon" /> : <ShieldCheck size={16} />}{busy ? "Signing in…" : "Sign in to Tasker"}</button>
      <button type="button" className="auth-reset" disabled={busy} onClick={onReset}>Forgot password?</button>
      <div className="auth-divider" />
      <div className="auth-foot"><ShieldCheck size={14} /><span>Authentication and task permissions are managed by RPportal.</span></div>
    </form>
    <div className="auth-footer-brand">tasker<span>.</span> <small>RPportal task workspace</small></div>
  </main>;
}

function TaskCard({ task, status, progressCount, canEdit, canDelete, onOpen, onDragStart, onQuickComplete }) {
  const priority = priorityFor(task.priority);
  return <article className="task-card" draggable={canEdit} onDragStart={onDragStart} onClick={onOpen}>
    <div className="card-colorline"><span className={"priority-line " + priority.tone} /><span className="card-updated">{formatDate(task.due_date)}</span></div>
    <div className="card-title-row">
      {canEdit && <button className={"task-check " + (task.status === "done" ? "checked" : "")} title={task.status === "done" ? "Mark active" : "Mark complete"} onClick={(event) => { event.stopPropagation(); onQuickComplete(); }}>{task.status === "done" ? <Check size={13} /> : <span />}</button>}
      <h3>{task.title}</h3>
    </div>
    {task.description && <p className="card-description">{task.description}</p>}
    <div className="card-footer">
      <div className="card-meta-left"><span className={"priority-pill " + priority.tone}>{priority.label}</span>{overdue(task) && <span className="overdue-label">Overdue</span>}</div>
      <div className="card-meta">
        {progressCount > 0 && <span title="Progress updates"><MessageCircle size={14} />{progressCount}</span>}
        <span title="Assigned to"><UserRound size={13} />{task.assigned_to_name || "Unassigned"}</span>
        <span className={"card-status-pill " + status.tone}>{status.short}</span>
      </div>
    </div>
  </article>;
}

function TaskRow({ task, progressCount, onOpen, onToggle }) {
  const priority = priorityFor(task.priority);
  return <div className={"task-row " + (task.status === "done" ? "row-done" : "")} onClick={onOpen}>
    <span className={"row-status-mark " + statusFor(task.status).tone} />
    <div className="row-task-main"><strong>{task.title}</strong><div className="row-inline-meta">{task.description && <span className="row-description">{task.description}</span>}{progressCount > 0 && <span><MessageCircle size={13} /> {progressCount}</span>}</div></div>
    <div className={"row-due " + (overdue(task) ? "due-overdue" : "")}><CalendarDays size={14} />{formatDate(task.due_date)}</div>
    <div className="row-priority"><span className={"priority-pill " + priority.tone}>{priority.label}</span></div>
    <ChevronRight className="row-arrow" size={17} />
  </div>;
}

function CreateTaskModal({ busy, onClose, onCreate }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState("todo");
  const [priority, setPriority] = useState("normal");
  const [dueDate, setDueDate] = useState("");
  const ref = useRef(null);
  useEffect(() => ref.current?.focus(), []);
  function submit(event) { event.preventDefault(); if (title.trim()) onCreate({ title, description, status, priority, dueDate }); }
  return <div className="modal-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <form className="create-modal" onSubmit={submit}>
      <div className="modal-head"><div><span className="eyebrow">RP TASK</span><h2>Create a task</h2></div><IconButton title="Close" onClick={onClose}><X size={19} /></IconButton></div>
      <p className="modal-context">This task will be created in the RPportal RPTask database and assigned to you.</p>
      <label className="field-label">Task name <span>Required</span></label><input ref={ref} className="form-input title-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What needs to get done?" maxLength={180} required />
      <label className="field-label">Description <span>Optional</span></label><textarea className="form-textarea" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Add context or the expected outcome…" rows={3} />
      <div className="form-grid">
        <div><label className="field-label">Status</label><select className="form-input" value={status} onChange={(e) => setStatus(e.target.value)}>{STATUSES.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}</select></div>
        <div><label className="field-label">Priority</label><select className="form-input" value={priority} onChange={(e) => setPriority(e.target.value)}>{PRIORITIES.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}</select></div>
      </div>
      <div><label className="field-label">Due date</label><input className="form-input" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></div>
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button type="submit" className="primary-button" disabled={busy || !title.trim()}><Plus size={16} /> Create task</button></div>
    </form>
  </div>;
}

function TaskDrawer({ task, updates, loading, urls, canEdit, canDelete, busy, onClose, onPatch, onMove, onPostUpdate, onDownload, onDelete, onNotify, onRefresh }) {
  const [body, setBody] = useState("");
  const [pending, setPending] = useState([]);
  const [editing, setEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState(task.title);
  const [descriptionDraft, setDescriptionDraft] = useState(task.description || "");
  const [fileBusy, setFileBusy] = useState(false);
  const updateInput = useRef(null);
  const taskInput = useRef(null);
  const status = statusFor(task.status);
  const priority = priorityFor(task.priority);
  const files = allUpdateFiles(updates);

  useEffect(() => { setTitleDraft(task.title); setDescriptionDraft(task.description || ""); setEditing(false); setBody(""); setPending([]); }, [task.id]);
  async function submitUpdate(event) {
    event.preventDefault();
    if (!body.trim() && !pending.length) return;
    setFileBusy(true);
    try { await onPostUpdate(task, body, pending); setBody(""); setPending([]); }
    catch (error) { onNotify("Could not post progress update: " + friendlyError(error)); }
    setFileBusy(false);
  }
  function queueFiles(list) {
    const selected = Array.from(list || []);
    const valid = [];
    for (const file of selected) {
      try { valid.push(normalizeTaskFile(file)); }
      catch (error) { onNotify(friendlyError(error)); }
    }
    if (pending.length + valid.length > 10) return onNotify("A single progress update can contain up to 10 attachments.");
    setPending((current) => [...current, ...valid]);
  }
  async function attachToTask(list) {
    const selected = Array.from(list || []);
    if (!selected.length) return;
    setFileBusy(true);
    try {
      const normalized = selected.map(normalizeTaskFile);
      await onPostUpdate(task, "Files attached to this task.", normalized);
      onNotify("Files attached to RPTask.");
    } catch (error) {
      onNotify("Could not attach files: " + friendlyError(error));
    }
    setFileBusy(false);
    if (taskInput.current) taskInput.current.value = "";
  }
  function saveDetails() {
    if (!titleDraft.trim()) return onNotify("A task needs a title.");
    onPatch({ title: titleDraft.trim(), description: descriptionDraft.trim() }); setEditing(false); onNotify("Task details updated.");
  }
  return <div className="drawer-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <aside className="task-drawer">
      <div className="drawer-topbar"><div className="drawer-breadcrumb"><span>RPTask</span><ChevronRight size={14} /><span>Task details</span></div><div className="drawer-top-actions">{canDelete && <IconButton title="Delete task" disabled={busy} onClick={onDelete}><Trash2 size={17} /></IconButton>}<IconButton title="Close details" onClick={onClose}><X size={19} /></IconButton></div></div>
      <div className="drawer-scroll">
        <div className="drawer-status-line"><span className={"status-dot " + status.tone} />{status.label}<span className="drawer-separator">·</span><span className="drawer-updated">Updated {formatTimestamp(task.updated_at)}</span></div>
        {editing ? <div className="edit-task-fields"><input className="drawer-title-input" value={titleDraft} onChange={(e) => setTitleDraft(e.target.value)} maxLength={180} /><textarea className="form-textarea" value={descriptionDraft} onChange={(e) => setDescriptionDraft(e.target.value)} rows={4} placeholder="Add a description…" /><div className="edit-actions"><button className="secondary-button small-button" onClick={() => setEditing(false)}>Cancel</button><button className="primary-button small-button" onClick={saveDetails} disabled={busy}>Save details</button></div></div> :
          <div className="drawer-title-block"><div className="drawer-title-line"><h2>{task.title}</h2>{canEdit && <IconButton title="Edit task details" onClick={() => setEditing(true)}><MoreHorizontal size={19} /></IconButton>}</div><p>{task.description || <span className="muted-italic">No description yet.</span>}</p></div>}
        <div className="detail-properties">
          <div className="property-item"><span className="property-label">Status</span><select className={"property-select status-select " + status.tone} value={task.status} disabled={!canEdit || busy} onChange={(e) => onMove(task.id, e.target.value)}>{STATUSES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></div>
          <div className="property-item"><span className="property-label">Priority</span><select className={"property-select priority-select " + priority.tone} value={task.priority} disabled={!canEdit || busy} onChange={(e) => onPatch({ priority: e.target.value })}>{PRIORITIES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></div>
          <div className="property-item"><span className="property-label">Due date</span><input className="property-date" type="date" value={task.due_date || ""} disabled={!canEdit || busy} onChange={(e) => onPatch({ due_date: e.target.value })} /></div>
          <div className="property-item"><span className="property-label">Assigned to</span><span className="detail-value">{task.assigned_to_name || "Unassigned"}</span></div>
          <div className="property-item"><span className="property-label">Created by</span><span className="detail-value">{task.created_by_name || "Team member"}</span></div>
          <div className="property-item"><span className="property-label">Created</span><span className="detail-value">{formatTimestamp(task.created_at)}</span></div>
        </div>

        <section className="drawer-section">
          <div className="section-heading"><div><Paperclip size={16} /><h3>Files & photos</h3><span className="section-count">{files.length}</span></div>{canEdit && <button className="text-button" disabled={fileBusy} onClick={() => taskInput.current?.click()}><Plus size={15} /> Add files</button>}</div>
          <input ref={taskInput} type="file" multiple hidden onChange={(e) => void attachToTask(e.target.files)} />
          {files.length ? <div className="attachment-grid">{files.map((item) => <AttachmentTile key={item.path} item={item} url={urls[item.path]} onClick={() => onDownload(item)} />)}{canEdit && <button className="add-attachment-tile" onClick={() => taskInput.current?.click()}><Plus size={19} /><span>Add another</span></button>}</div> :
          canEdit ? <button className="attachment-dropzone" onClick={() => taskInput.current?.click()}><Upload size={18} /><span>Drop files here or <b>browse</b></span><small>Images and documents · up to 50 MB each</small></button> :
          <div className="updates-empty"><File size={17} /><span>No attachments on this task.</span></div>}
        </section>

        <section className="drawer-section updates-section">
          <div className="section-heading"><div><Activity size={16} /><h3>Progress & updates</h3><span className="section-count">{updates.length}</span></div><button className="text-button" onClick={onRefresh}><RefreshCw size={13} /> Refresh</button></div>
          {canEdit && <form className="update-composer" onSubmit={submitUpdate}>
            <div className="composer-avatar">{initials("You")}</div>
            <div className="composer-body"><textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Share a progress update…" rows={3} />
              {pending.length > 0 && <div className="pending-files">{pending.map((file, i) => <span key={i}><Paperclip size={12} />{file.name}<button type="button" onClick={() => setPending((current) => current.filter((_, index) => index !== i))}><X size={12} /></button></span>)}</div>}
              <div className="composer-footer"><button type="button" className="composer-attach" onClick={() => updateInput.current?.click()}><Paperclip size={15} /> Attach</button><input ref={updateInput} type="file" multiple hidden onChange={(e) => { queueFiles(e.target.files); e.target.value = ""; }} /><button type="submit" className="send-update" disabled={fileBusy || (!body.trim() && !pending.length)}>{fileBusy ? "Saving…" : "Post update"} <Send size={14} /></button></div>
            </div>
          </form>}
          {loading ? <div className="updates-empty"><RefreshCw size={16} className="spin-icon" /><span>Loading progress history…</span></div> :
          updates.length === 0 ? <div className="updates-empty"><MessageCircle size={17} /><span>No progress updates yet.</span></div> :
          <div className="updates-timeline">{updates.map((entry, index) => <div className="timeline-entry" key={entry.id}>
            <div className="timeline-marker"><span>{initials(entry.author_name)}</span>{index < updates.length - 1 && <i />}</div>
            <div className="timeline-content"><div className="timeline-meta"><strong>{entry.author_name || "Team member"}</strong><span>{formatDate(entry.update_date)} · {formatTimestamp(entry.created_at).split(" · ")[1]}</span>{entry.edited_at && <em>Edited</em>}</div>
              <p>{entry.comment}</p>
              {(entry.attachments || []).length > 0 && <div className="update-files">{entry.attachments.map((item) => <AttachmentTile key={item.path} item={item} url={urls[item.path]} onClick={() => onDownload(item)} compact />)}</div>}
            </div>
          </div>)}</div>}
        </section>
        <div className="drawer-bottom-meta"><span>Task created {formatTimestamp(task.created_at)}</span><span>RPTask ID · {task.id.slice(0, 8).toUpperCase()}</span></div>
      </div>
    </aside>
  </div>;
}

function AttachmentTile({ item, url, onClick, compact = false }) {
  const image = String(item.content_type || "").startsWith("image/");
  return <button type="button" className={"attachment-tile " + (compact ? "compact-attachment" : "")} onClick={onClick} title={"Open " + item.file_name}>
    <span className="attachment-thumb">{image && url ? <img src={url} alt="" /> : image ? <FileImage size={20} /> : item.content_type?.includes("pdf") ? <FileText size={20} /> : <File size={20} />}</span>
    <span className="attachment-name">{item.file_name}</span><small>{bytesLabel(item.size || 0)}</small>
  </button>;
}

function ShareManager({ tasks, onClose, onNotify }) {
  const [title, setTitle] = useState("Shared RPTask board");
  const [selected, setSelected] = useState([]);
  const [expiresDays, setExpiresDays] = useState("30");
  const [shares, setShares] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [createdLink, setCreatedLink] = useState("");
  const [copied, setCopied] = useState(false);
  const [loadingShares, setLoadingShares] = useState(true);

  const loadShares = useCallback(async () => {
    setLoadingShares(true);
    try {
      const data = await shareAction({ action: "list" });
      setShares(data.shares || []); setError("");
    } catch (e) { setError(friendlyError(e)); }
    setLoadingShares(false);
  }, []);
  useEffect(() => { void loadShares(); }, [loadShares]);

  async function createLink(event) {
    event.preventDefault();
    if (!selected.length) return setError("Select at least one task to share.");
    setBusy(true); setError(""); setCreatedLink(""); setCopied(false);
    try {
      const data = await shareAction({
        action: "create",
        title,
        taskIds: selected,
        expiresDays: expiresDays === "never" ? null : Number(expiresDays),
      });
      const link = window.location.origin + "/share/" + data.token;
      setCreatedLink(link); setSelected([]); await loadShares();
      onNotify("Read-only share page created.");
    } catch (e) { setError(friendlyError(e)); }
    setBusy(false);
  }
  async function copyLink() {
    try { await navigator.clipboard.writeText(createdLink); setCopied(true); }
    catch { setError("Clipboard access is blocked. Copy the link from the field."); }
  }
  async function revoke(shareId) {
    if (!window.confirm("Revoke this share link? Anyone using it will lose access immediately.")) return;
    setBusy(true);
    try { await shareAction({ action: "revoke", shareId }); await loadShares(); onNotify("Share link revoked."); }
    catch (e) { setError(friendlyError(e)); }
    setBusy(false);
  }
  function isShareActive(share) {
    return !share.revoked_at && (!share.expires_at || new Date(share.expires_at).getTime() > Date.now());
  }

  return <div className="modal-scrim share-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="share-modal">
      <div className="modal-head"><div><span className="eyebrow"><Share2 size={13} /> EXTERNAL VIEW</span><h2>Share RPTask</h2><p className="share-modal-intro">Create a read-only page for selected tasks. Outsiders can view the shared tasks and progress, but cannot edit anything.</p></div><IconButton title="Close" onClick={onClose}><X size={19} /></IconButton></div>
      <form onSubmit={createLink} className="share-create-form">
        <label className="field-label">Page title</label><input className="form-input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required />
        <div className="share-select-head"><label className="field-label">Tasks to include</label><button type="button" className="text-button" onClick={() => setSelected(selected.length === tasks.length ? [] : tasks.map((task) => task.id))}>{selected.length === tasks.length ? "Clear selection" : "Select all visible"}</button></div>
        <div className="share-task-picker">{tasks.map((task) => <label key={task.id} className="share-task-option"><input type="checkbox" checked={selected.includes(task.id)} onChange={(e) => setSelected((current) => e.target.checked ? [...current, task.id] : current.filter((id) => id !== task.id))} /><span className={"status-dot " + statusFor(task.status).tone} /><span className="share-task-title">{task.title}</span><small>{statusFor(task.status).label}</small></label>)}</div>
        <div className="share-create-bottom"><div><label className="field-label">Link expires</label><select className="form-input" value={expiresDays} onChange={(e) => setExpiresDays(e.target.value)}><option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option><option value="365">1 year</option><option value="never">Never (until revoked)</option></select></div><button className="primary-button" disabled={busy || !selected.length}><Link2 size={16} /> Create share page</button></div>
      </form>
      {createdLink && <div className="share-created"><div><CheckCircle2 size={17} /><strong>Share page ready</strong><span>Anyone with this link can view the selected tasks.</span></div><div className="share-link-copy"><input readOnly value={createdLink} onFocus={(e) => e.target.select()} /><button className="primary-button" onClick={copyLink}><Copy size={15} /> {copied ? "Copied" : "Copy link"}</button><a className="icon-button" href={createdLink} target="_blank" rel="noreferrer" title="Open share page"><ExternalLink size={16} /></a></div></div>}
      {error && <div className="auth-error share-error">{error}</div>}
      <div className="existing-shares"><div className="existing-shares-head"><h3>Existing share links</h3><button className="text-button" onClick={() => void loadShares()}><RefreshCw size={13} /> Refresh</button></div>
        {loadingShares ? <div className="share-list-empty">Loading share links…</div> : shares.length === 0 ? <div className="share-list-empty">No share links created yet.</div> : shares.map((share) => <div className="share-row" key={share.id}>
          <div><strong>{share.title}</strong><span>{(share.task_ids || []).length} tasks · Created {formatTimestamp(share.created_at)}</span></div>
          <div className="share-row-right"><span className={"share-state " + (isShareActive(share) ? "active" : "inactive")}>{share.revoked_at ? "Revoked" : isShareActive(share) ? "Active" : "Expired"}</span>{isShareActive(share) && <button className="text-button revoke-button" disabled={busy} onClick={() => void revoke(share.id)}><X size={13} /> Revoke</button>}</div>
          <small>{share.expires_at ? "Expires " + formatTimestamp(share.expires_at) : "No expiry · Until revoked"}</small>
        </div>)}
      </div>
      <div className="share-security-note"><ShieldCheck size={15} /><span>Share links are unguessable, read-only, and can be revoked at any time. RPportal's task access rules are checked before a link is created.</span></div>
    </section>
  </div>;
}

function PublicSharePage({ token }) {
  const [payload, setPayload] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [view, setView] = useState("board");
  const [selectedId, setSelectedId] = useState(null);
  const [fileBusy, setFileBusy] = useState("");
  const selectedTask = payload?.tasks?.find((task) => task.id === selectedId) || null;
  const updatesByTask = useMemo(() => {
    const map = {};
    (payload?.updates || []).forEach((entry) => { if (entry.task_id) (map[entry.task_id] ||= []).push(entry); });
    return map;
  }, [payload]);
  const completed = (payload?.tasks || []).filter((task) => task.status === "done").length;
  const active = (payload?.tasks || []).length - completed;

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const data = await shareAction({ action: "view", token });
      setPayload(data);
    } catch (e) { setError(friendlyError(e)); }
    setLoading(false);
  }, [token]);
  useEffect(() => { void load(); }, [load]);

  async function openSharedFile(item) {
    setFileBusy(item.path);
    try {
      const data = await shareAction({ action: "file", token, path: item.path });
      if (!data.signedUrl) throw new Error("The shared file could not be opened.");
      window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    } catch (e) { setError(friendlyError(e)); }
    setFileBusy("");
  }

  return <div className="app-shell public-share-shell">
    <header className="topbar public-topbar"><div className="brand-lockup"><div className="brand-mark"><CheckCheck size={20} /></div><div className="brand-copy"><div className="brand-name">tasker<span>.</span></div><div className="brand-caption">Shared task view</div></div></div><div className="public-readonly"><ShieldCheck size={15} /> Read-only page</div></header>
    <main className="workspace public-workspace">
      {loading ? <div className="empty-state"><RefreshCw className="spin-icon" size={24} /><h3>Opening shared tasks</h3><p>Checking the share link and loading the latest RPTask records.</p></div> :
      error && !payload ? <div className="share-invalid"><div className="empty-icon"><ShieldCheck size={25} /></div><h2>This share page is unavailable</h2><p>{error}</p><span>The owner may have revoked the link or its expiry date may have passed.</span></div> :
      payload && <>
        <section className="page-intro"><div><div className="eyebrow"><Share2 size={13} /> SHARED FROM RPPORTAL RPTASK</div><h1>{payload.title}</h1><p className="intro-copy">A live, read-only view of selected tasks and their progress.</p></div><div className="overview-stats"><div className="stat-card"><div className="stat-icon active-icon"><Activity size={17} /></div><div><strong>{active}</strong><span>Open tasks</span></div></div><div className="stat-card"><div className="stat-icon done-icon"><Check size={17} /></div><div><strong>{completed}</strong><span>Completed</span></div></div><div className="stat-card"><div className="stat-icon overdue-icon"><Clock3 size={17} /></div><div><strong>{payload.tasks.filter(overdue).length}</strong><span>Overdue</span></div></div></div></section>
        <section className="toolbar"><div className="toolbar-left"><span className="toolbar-label">Shared tasks</span><span className="task-total">{payload.tasks.length} tasks</span></div><div className="toolbar-right"><button className={"tool-button " + (view === "board" ? "tool-active" : "")} onClick={() => setView("board")}><Grid2X2 size={15} /> Board</button><button className={"tool-button " + (view === "list" ? "tool-active" : "")} onClick={() => setView("list")}><List size={15} /> List</button><button className="tool-button" onClick={() => void load()}><RefreshCw size={14} /> Refresh</button></div></section>
        {error && <div className="workspace-alert"><ShieldCheck size={16} /><span>{error}</span></div>}
        {!payload.tasks.length ? <div className="empty-state"><h3>No tasks in this share</h3><p>The owner may have deleted the selected tasks.</p></div> :
        view === "board" ? <section className="board-grid public-board">{STATUSES.map((status) => {
          const lane = payload.tasks.filter((task) => task.status === status.id);
          return <div className={"board-lane lane-" + status.tone} key={status.id}><div className="lane-heading"><div className="lane-name"><span className={"status-dot " + status.tone} />{status.label}<span className="lane-count">{lane.length}</span></div></div><div className="lane-content">{lane.map((task) => <article className="task-card public-task-card" key={task.id} onClick={() => setSelectedId(task.id)}><div className="card-colorline"><span className={"priority-line " + priorityFor(task.priority).tone} /><span className="card-updated">{formatDate(task.due_date)}</span></div><div className="card-title-row"><h3>{task.title}</h3></div>{task.description && <p className="card-description public-card-description">{task.description}</p>}<div className="card-footer"><span className={"priority-pill " + priorityFor(task.priority).tone}>{priorityFor(task.priority).label}</span><div className="card-meta"><span><MessageCircle size={14} />{(updatesByTask[task.id] || []).length}</span><span className={"card-status-pill " + status.tone}>{status.short}</span></div></div></article>)}</div></div>;
        })}</section> :
        <section className="list-board public-list">{STATUSES.map((status) => {
          const lane = payload.tasks.filter((task) => task.status === status.id);
          return <div className="list-group" key={status.id}><div className="list-group-heading public-list-heading"><span className={"status-dot " + status.tone} /><strong>{status.label}</strong><span className="list-group-count">{lane.length}</span><span className="group-line" /></div>{lane.map((task) => <div className="task-row public-task-row" key={task.id} onClick={() => setSelectedId(task.id)}><span className={"row-status-mark " + status.tone} /><div className="row-task-main"><strong>{task.title}</strong><div className="row-inline-meta">{task.description && <span className="row-description">{task.description}</span>}<span><MessageCircle size={13} /> {(updatesByTask[task.id] || []).length}</span></div></div><div className={"row-due " + (overdue(task) ? "due-overdue" : "")}><CalendarDays size={14} />{formatDate(task.due_date)}</div><div className="row-priority"><span className={"priority-pill " + priorityFor(task.priority).tone}>{priorityFor(task.priority).label}</span></div><ChevronRight size={17} className="row-arrow" /></div>)}</div>;
        })}</section>}
        <footer className="workspace-footer"><span><ShieldCheck size={14} /> View only · Changes are disabled</span><span>Shared via Tasker</span></footer>
      </>}
    </main>
    {selectedTask && <div className="drawer-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedId(null); }}><aside className="task-drawer">
      <div className="drawer-topbar"><div className="drawer-breadcrumb"><span>Shared tasks</span><ChevronRight size={14} /><span>Read-only details</span></div><IconButton title="Close" onClick={() => setSelectedId(null)}><X size={19} /></IconButton></div>
      <div className="drawer-scroll"><div className="drawer-status-line"><span className={"status-dot " + statusFor(selectedTask.status).tone} />{statusFor(selectedTask.status).label}<span className="drawer-separator">·</span><span className="drawer-updated">{priorityFor(selectedTask.priority).label} priority</span></div>
        <div className="drawer-title-block"><h2>{selectedTask.title}</h2><p>{selectedTask.description || "No task description."}</p></div>
        <div className="detail-properties"><div className="property-item"><span className="property-label">Due date</span><span className="detail-value">{formatDate(selectedTask.due_date)}</span></div><div className="property-item"><span className="property-label">Assigned to</span><span className="detail-value">{selectedTask.assigned_to_name || "Unassigned"}</span></div><div className="property-item"><span className="property-label">Created by</span><span className="detail-value">{selectedTask.created_by_name || "Team member"}</span></div><div className="property-item"><span className="property-label">Last updated</span><span className="detail-value">{formatTimestamp(selectedTask.updated_at)}</span></div></div>
        <section className="drawer-section"><div className="section-heading"><div><Paperclip size={16} /><h3>Files & photos</h3><span className="section-count">{allUpdateFiles(updatesByTask[selectedTask.id]).length}</span></div></div>{allUpdateFiles(updatesByTask[selectedTask.id]).length ? <div className="attachment-grid">{allUpdateFiles(updatesByTask[selectedTask.id]).map((item) => <AttachmentTile key={item.path} item={item} onClick={() => void openSharedFile(item)} />)}</div> : <div className="updates-empty">No attachments shared.</div>}</section>
        <section className="drawer-section"><div className="section-heading"><div><Activity size={16} /><h3>Progress & updates</h3><span className="section-count">{(updatesByTask[selectedTask.id] || []).length}</span></div></div>{(updatesByTask[selectedTask.id] || []).length ? <div className="updates-timeline">{(updatesByTask[selectedTask.id] || []).map((entry, index) => <div className="timeline-entry" key={entry.id}><div className="timeline-marker"><span>{initials(entry.author_name)}</span>{index < updatesByTask[selectedTask.id].length - 1 && <i />}</div><div className="timeline-content"><div className="timeline-meta"><strong>{entry.author_name || "Team member"}</strong><span>{formatDate(entry.update_date)} · {formatTimestamp(entry.created_at).split(" · ")[1]}</span></div><p>{entry.comment}</p>{(entry.attachments || []).length > 0 && <div className="update-files">{entry.attachments.map((item) => <AttachmentTile key={item.path} item={item} compact onClick={() => void openSharedFile(item)} />)}</div>}</div></div>)}</div> : <div className="updates-empty"><MessageCircle size={17} /><span>No progress updates have been shared.</span></div>}</section>
        <div className="share-security-note drawer-readonly-note"><ShieldCheck size={15} /><span>This is a read-only page. Sign in to RPportal to make changes, subject to your access rights.</span></div>
      </div></aside></div>}
    {fileBusy && <div className="toast"><RefreshCw size={15} className="spin-icon" /> Preparing secure file link…</div>}
  </div>;
}
